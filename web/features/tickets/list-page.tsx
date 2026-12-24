import { PRIORITIES, PRIORITY_LABELS, SORT_LABELS, SORTS, STATUS_LABELS, STATUSES, type Sort } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import type { SavedView, TicketListItem } from '#shared/types.ts'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import {
  ArrowDownWideNarrow,
  Bookmark,
  CircleCheck,
  CircleUser,
  Clock3,
  Download,
  Ellipsis,
  ExternalLink,
  Mail,
  MailOpen,
  Merge,
  RefreshCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserRoundPlus,
} from 'lucide-react'
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { toast } from 'sonner'
import { TicketOutline } from '@/components/logo.tsx'
import { TopBar } from '@/components/shell/page.tsx'
import { PriorityIcon, StatusIcon } from '@/components/status.tsx'
import { Button, ButtonLink, Spinner } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input, SearchInput } from '@/components/ui/field.tsx'
import { ContextMenu, Menu, type MenuEntry } from '@/components/ui/menu.tsx'
import { Avatar, Empty, LoadError } from '@/components/ui/misc.tsx'
import { WhenDialog } from '@/components/when.tsx'
import { api, download, errorText, queryString } from '@/lib/api.ts'
import { byName, number } from '@/lib/format.ts'
import { useDebounced, useShortcuts } from '@/lib/hooks.ts'
import { bootstrapQuery, ticketsQuery, useBootstrap, useIsAdmin, useMe } from '@/lib/queries.ts'
import { FILTER_KEYS, fromFilter, hasFilters, resolveSearch, toFilter, type TicketSearch } from '@/lib/ticket-search.ts'
import { openNewTicket, usePageCommands, usePageTitle } from '@/lib/ui.ts'
import { useTicketActions } from './actions.ts'
import { BulkBar, type BulkPicker } from './bulk-bar.tsx'
import { FilterBar, FilterButton, type FilterKey } from './filters.tsx'
import { MergeDialog } from './merge-dialog.tsx'
import { RowSkeletons, TicketRow } from './row.tsx'

const memory = { key: '', top: 0, ticket: 0 }

const emptyTexts: Record<string, { title: string; body: string }> = {
  mine: { title: t('Dir ist nichts zugewiesen'), body: t('Schau bei den Tickets ohne Zuweisung, ob du etwas übernehmen kannst.') },
  unassigned: { title: t('Alles verteilt'), body: t('Jedes offene Ticket hat jemanden, der sich kümmert.') },
  open: { title: t('Nichts offen'), body: t('Neue Mails erscheinen hier, sobald sie eintreffen.') },
  pending: { title: t('Keine offenen Rückfragen'), body: t('Hier stehen Tickets, bei denen ihr auf eine Antwort wartet.') },
  hold: { title: t('Nichts angehalten'), body: t('Hier stehen Tickets, die auf Dritte warten.') },
  snoozed: { title: t('Nichts zurückgestellt'), body: t('Zurückgestellte Tickets kommen zur gewählten Zeit von selbst wieder.') },
  solved: { title: t('Noch nichts gelöst'), body: t('Gelöste Tickets sammeln sich hier.') },
  all: { title: t('Noch keine Tickets'), body: t('Das erste Ticket entsteht mit der ersten Mail.') },
  spam: { title: t('Kein Spam'), body: t('Als Spam markierte Tickets landen hier.') },
  trash: { title: t('Der Papierkorb ist leer'), body: t('Gelöschte Tickets bleiben 30 Tage hier.') },
}

export function TicketListPage() {
  const search = useSearch({ from: '/app/tickets' })
  const navigate = useNavigate()
  const client = useQueryClient()
  const isAdmin = useIsAdmin()
  const me = useMe()
  const { views, users, mailboxes } = useBootstrap()
  const actions = useTicketActions()
  const { saved, params, sort, title, modified } = useMemo(() => resolveSearch(search, views), [search, views])
  const query = useInfiniteQuery(ticketsQuery({ ...params, sort }))
  const tickets = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data])
  const total = query.data?.pages[0]?.total ?? 0
  const view = params.view ?? 'open'
  const key = JSON.stringify([params, sort])

  const [selection, setSelection] = useState<ReadonlySet<number>>(new Set())
  const [picker, setPicker] = useState<BulkPicker>(null)
  const [opened, setOpened] = useState<FilterKey | null>(null)
  const [snoozing, setSnoozing] = useState<number[]>([])
  const [merging, setMerging] = useState<TicketListItem[]>([])
  const [context, setContext] = useState<number | null>(null)
  const [naming, setNaming] = useState<'create' | 'rename' | null>(null)
  const [text, setText] = useState(params.q ?? '')
  const scroller = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)

  usePageTitle(title)

  const chosen = useMemo(() => tickets.filter((ticket) => selection.has(ticket.id)), [tickets, selection])
  const clear = useCallback(() => {
    setSelection(new Set())
    setPicker(null)
  }, [])

  const go = useCallback((next: TicketSearch) => void navigate({ to: '/tickets', search: next, replace: true }), [navigate])

  const change = (name: keyof TicketSearch, value: string | undefined) => {
    const next: TicketSearch = { ...params, [name]: value }
    go({ ...next, ...(search.saved ? { saved: search.saved } : {}), ...(sort === 'recent' && !saved ? {} : { sort }) })
  }

  const typed = useDebounced(text, 250)
  useEffect(() => {
    if (typed.trim() !== (params.q ?? '')) change('q', typed.trim() || undefined)
  }, [typed])
  useEffect(() => setText(params.q ?? ''), [search.saved, params.view])
  useEffect(clear, [key, clear])

  const ready = !query.isPending
  useLayoutEffect(() => {
    if (!ready || !scroller.current) return
    if (memory.key !== key) {
      memory.key = key
      memory.top = 0
      memory.ticket = 0
      scroller.current.scrollTop = 0
      return
    }
    scroller.current.scrollTop = memory.top
    if (memory.ticket) list.current?.querySelector<HTMLElement>(`[data-ticket="${memory.ticket}"] a`)?.focus({ preventScroll: true })
  }, [key, ready])

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query
  useEffect(() => {
    if (!sentinel.current || !hasNextPage) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage()
      },
      { root: scroller.current, rootMargin: '600px' },
    )
    observer.observe(sentinel.current)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const select = useCallback(
    (id: number, checked: boolean, range: boolean) => {
      setSelection((current) => {
        const next = new Set(current)
        const from = tickets.findIndex((ticket) => ticket.id === anchor.current)
        const to = tickets.findIndex((ticket) => ticket.id === id)
        const span = range && from >= 0 ? tickets.slice(Math.min(from, to), Math.max(from, to) + 1).map((ticket) => ticket.id) : [id]
        for (const entry of span) {
          if (checked) next.add(entry)
          else next.delete(entry)
        }
        return next
      })
      anchor.current = id
    },
    [tickets],
  )

  const focused = () => Number(document.activeElement?.closest<HTMLElement>('[data-ticket]')?.dataset.ticket ?? 0) || null
  const focusRow = (id: number | undefined) => {
    const row = list.current?.querySelector<HTMLElement>(`[data-ticket="${id}"]`)
    row?.querySelector('a')?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'nearest' })
  }
  const move = (step: number) => {
    const index = tickets.findIndex((ticket) => ticket.id === focused())
    const next = index < 0 ? (step > 0 ? 0 : tickets.length - 1) : Math.min(tickets.length - 1, Math.max(0, index + step))
    focusRow(tickets[next]?.id)
  }
  const targets = () => {
    if (selection.size) return chosen.map((ticket) => ticket.id)
    const id = focused()
    return id ? [id] : []
  }
  const nextAfter = (ids: number[]) => {
    const last = tickets.findIndex((ticket) => ticket.id === ids.at(-1))
    return (
      tickets.slice(last + 1).find((ticket) => !ids.includes(ticket.id))?.id ??
      tickets.slice(0, Math.max(last, 0)).findLast((ticket) => !ids.includes(ticket.id))?.id
    )
  }
  const act =
    (work: (ids: number[]) => unknown, leaves = false) =>
    () => {
      const ids = targets()
      if (!ids.length) return
      if (leaves) {
        focusRow(nextAfter(ids))
        clear()
      }
      void work(ids)
    }
  const openPicker = (name: Exclude<BulkPicker, null>) => () => {
    const ids = targets()
    if (!ids.length) return
    if (!selection.size) setSelection(new Set(ids))
    setTimeout(() => setPicker(name), 0)
  }

  useShortcuts({
    j: () => move(1),
    k: () => move(-1),
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1),
    '/': () => field.current?.querySelector('input')?.focus(),
    x: () => {
      const id = focused()
      if (id) select(id, !selection.has(id), false)
    },
    'mod+a': () => setSelection(new Set(tickets.map((ticket) => ticket.id))),
    Escape: clear,
    e: act((ids) => actions.status(ids, 'solved'), view !== 'solved' && view !== 'all'),
    i: act((ids) => actions.assign(ids, me.id), view === 'unassigned'),
    a: openPicker('assign'),
    s: openPicker('status'),
    p: openPicker('priority'),
    t: openPicker('tags'),
    z: act((ids) => setSnoozing(ids)),
    u: act((ids) => actions.read(ids, false)),
    '!': act((ids) => actions.spam(ids, view !== 'spam'), true),
    '#': act((ids) => actions.trash(ids, view !== 'trash'), true),
  })

  const linkSearch = useDeferredValue(
    useMemo<TicketSearch>(() => ({ ...search, ...(search.view || search.saved ? {} : { view }) }), [search, view]),
  )

  const remember = (event: MouseEvent) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-ticket]')
    if (row) memory.ticket = Number(row.dataset.ticket)
  }

  const saveView = async (name: string, shared: boolean) => {
    const body = { name, shared, filter: toFilter(params), sort }
    if (naming === 'rename' && saved) await api.patch(`/views/${saved.id}`, { name, shared })
    else {
      const created = await api.post<SavedView>('/views', body)
      await client.invalidateQueries({ queryKey: bootstrapQuery.queryKey })
      go({ saved: String(created.id) })
    }
    await Promise.all([client.invalidateQueries({ queryKey: bootstrapQuery.queryKey }), client.invalidateQueries({ queryKey: ['counts'] })])
    toast(naming === 'rename' ? t('Ansicht gespeichert') : t('Ansicht „{name}“ angelegt', { name }))
  }

  const updateView = async () => {
    if (!saved) return
    try {
      await api.patch(`/views/${saved.id}`, { filter: toFilter(params), sort })
      await client.invalidateQueries({ queryKey: bootstrapQuery.queryKey })
      await client.invalidateQueries({ queryKey: ['counts'] })
      go({ saved: String(saved.id) })
      toast(t('Ansicht gespeichert'))
    } catch (error) {
      toast.error(errorText(error))
    }
  }

  const removeView = async () => {
    if (!saved) return
    const ok = await confirm({
      title: t('Ansicht „{name}“ löschen?', { name: saved.name }),
      body: saved.shared ? t('Sie verschwindet bei allen im Team. Die Tickets bleiben.') : t('Die Tickets bleiben unverändert.'),
      action: t('Löschen'),
      danger: true,
    })
    if (!ok) return
    await api.delete(`/views/${saved.id}`)
    await client.invalidateQueries({ queryKey: bootstrapQuery.queryKey })
    go({ view: 'open' })
    toast(t('Ansicht gelöscht'))
  }

  const contextIds = context === null ? [] : selection.has(context) ? chosen.map((ticket) => ticket.id) : [context]
  const contextTicket = tickets.find((ticket) => ticket.id === context)
  const contextItems: MenuEntry[] =
    view === 'trash'
      ? [
          { label: t('Wiederherstellen'), icon: <RefreshCcw />, onSelect: () => void actions.trash(contextIds, false) },
          isAdmin && { label: t('Endgültig löschen'), icon: <Trash2 />, danger: true, onSelect: () => void actions.purge(contextIds) },
        ]
      : [
          {
            label: t('In neuem Tab öffnen'),
            icon: <ExternalLink />,
            disabled: contextIds.length !== 1,
            onSelect: () => window.open(`/tickets/${context}`, '_blank', 'noopener'),
          },
          'separator',
          {
            label: t('Status'),
            icon: <StatusIcon status={contextTicket?.status ?? 'open'} />,
            items: STATUSES.map((status) => ({
              label: STATUS_LABELS[status],
              icon: <StatusIcon status={status} />,
              checked: contextIds.length === 1 && contextTicket?.status === status,
              onSelect: () => void actions.status(contextIds, status),
            })),
          },
          {
            label: t('Priorität'),
            icon: <PriorityIcon priority={contextTicket?.priority ?? 'normal'} />,
            items: PRIORITIES.map((priority) => ({
              label: PRIORITY_LABELS[priority],
              icon: <PriorityIcon priority={priority} />,
              checked: contextIds.length === 1 && contextTicket?.priority === priority,
              onSelect: () => void actions.priority(contextIds, priority),
            })),
          },
          {
            label: t('Zuweisen an'),
            icon: <UserRoundPlus />,
            items: [
              { label: t('Mir'), icon: <CircleUser />, keys: 'i', onSelect: () => void actions.assign(contextIds, me.id) },
              ...users
                .filter((user) => user.id !== me.id && !user.disabled && !user.pending)
                .toSorted(byName)
                .map((user) => ({
                  label: user.name,
                  icon: <Avatar name={user.name} size="xs" />,
                  onSelect: () => void actions.assign(contextIds, user.id),
                })),
              { label: t('Niemand'), onSelect: () => void actions.assign(contextIds, null) },
            ],
          },
          { label: t('Zurückstellen'), icon: <Clock3 />, keys: 'z', onSelect: () => setSnoozing(contextIds) },
          {
            label: t('Zusammenführen'),
            icon: <Merge />,
            onSelect: () => setMerging(tickets.filter((ticket) => contextIds.includes(ticket.id))),
          },
          contextTicket?.unread
            ? { label: t('Als gelesen markieren'), icon: <MailOpen />, onSelect: () => void actions.read(contextIds, true) }
            : { label: t('Als ungelesen markieren'), icon: <Mail />, keys: 'u', onSelect: () => void actions.read(contextIds, false) },
          'separator',
          { label: t('Lösen'), icon: <CircleCheck />, keys: 'e', onSelect: () => void actions.status(contextIds, 'solved') },
          view === 'spam'
            ? { label: t('Kein Spam'), icon: <ShieldCheck />, onSelect: () => void actions.spam(contextIds, false) }
            : { label: t('Als Spam markieren'), icon: <ShieldAlert />, keys: '!', onSelect: () => void actions.spam(contextIds, true) },
          {
            label: t('In den Papierkorb'),
            icon: <Trash2 />,
            keys: '#',
            danger: true,
            onSelect: () => void actions.trash(contextIds, true),
          },
        ]

  usePageCommands(title, [
    { id: 'export', label: t('Als CSV exportieren'), icon: <Download />, run: () => void exportCsv() },
    { id: 'save', label: t('Als Ansicht speichern'), icon: <Bookmark />, run: () => setNaming('create') },
  ])

  const exportCsv = async () => {
    try {
      await download(`/tickets/export${queryString({ ...params, sort })}`, 'tickets.csv')
    } catch (error) {
      toast.error(errorText(error))
    }
  }

  const filtered = hasFilters(params)
  const mayEditView = Boolean(saved && (saved.mine || isAdmin))

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <TopBar>
        <h1 className="min-w-0 truncate text-base font-semibold tracking-tight">{title}</h1>
        {ready && <span className="text-sm text-faint tabular-nums">{number(total)}</span>}
        {query.isFetching && !query.isPending && !isFetchingNextPage && <Spinner className="size-3.5 text-faint" />}
        <div className="ml-auto flex items-center gap-2">
          <div ref={field} className="hidden w-60 sm:block">
            <SearchInput
              value={text}
              onChange={setText}
              placeholder={t('In dieser Ansicht suchen')}
              aria-label={t('Tickets durchsuchen')}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setText('')
                  event.currentTarget.blur()
                }
                if (event.key === 'Enter' || event.key === 'ArrowDown') {
                  event.preventDefault()
                  focusRow(tickets[0]?.id)
                }
              }}
            />
          </div>
          <FilterButton params={params} onChange={change} onOpen={setOpened} />
          <Menu
            align="end"
            trigger={
              <Button square aria-label={t('Sortierung: {sort}', { sort: SORT_LABELS[sort] })}>
                <ArrowDownWideNarrow />
              </Button>
            }
            items={[
              { heading: t('Sortieren nach') },
              ...SORTS.map((entry: Sort) => ({
                label: SORT_LABELS[entry],
                checked: entry === sort,
                onSelect: () => change('sort', entry),
              })),
            ]}
          />
          <Menu
            align="end"
            trigger={
              <Button square variant="ghost" aria-label={t('Weitere Optionen')}>
                <Ellipsis />
              </Button>
            }
            items={[
              {
                label: saved ? t('Als neue Ansicht speichern') : t('Als Ansicht speichern'),
                icon: <Bookmark />,
                onSelect: () => setNaming('create'),
              },
              mayEditView && { label: t('Ansicht umbenennen'), onSelect: () => setNaming('rename') },
              mayEditView && modified && { label: t('Änderungen übernehmen'), onSelect: () => void updateView() },
              mayEditView && { label: t('Ansicht löschen'), danger: true, onSelect: () => void removeView() },
              'separator',
              { label: t('Als CSV exportieren'), icon: <Download />, onSelect: () => void exportCsv() },
            ]}
          />
        </div>
      </TopBar>

      <FilterBar
        params={params}
        opened={opened}
        onOpen={setOpened}
        onClose={() => setOpened(null)}
        onChange={change}
        onReset={() => go(saved ? { saved: String(saved.id) } : { view })}
      >
        {modified && mayEditView ? (
          <Button size="sm" onClick={() => void updateView()}>
            {t('Änderungen übernehmen')}
          </Button>
        ) : (
          !saved && (
            <Button size="sm" onClick={() => setNaming('create')}>
              {t('Als Ansicht speichern')}
            </Button>
          )
        )}
      </FilterBar>

      <div
        ref={scroller}
        className="scroll-area relative min-h-0 flex-1"
        onScroll={(event) => {
          memory.top = event.currentTarget.scrollTop
        }}
      >
        {query.isPending ? (
          <ul>
            <RowSkeletons />
          </ul>
        ) : query.isError && !tickets.length ? (
          <LoadError error={query.error} retry={() => void query.refetch()} />
        ) : tickets.length ? (
          <>
            <ContextMenu
              items={contextItems}
              onOpenChange={(open) => !open && setContext(null)}
              trigger={
                <ul
                  ref={list}
                  aria-label={title}
                  onClickCapture={remember}
                  onKeyDownCapture={(event) => event.key === 'Enter' && remember(event as unknown as MouseEvent)}
                  onContextMenuCapture={(event) => {
                    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-ticket]')
                    setContext(row ? Number(row.dataset.ticket) : null)
                  }}
                >
                  {tickets.map((ticket) => (
                    <TicketRow
                      key={ticket.id}
                      ticket={ticket}
                      search={linkSearch}
                      selected={selection.has(ticket.id)}
                      selecting={selection.size > 0}
                      marked={context === ticket.id}
                      onSelect={select}
                    />
                  ))}
                </ul>
              }
            />
            <div ref={sentinel} className="flex h-24 items-start justify-center pt-6 text-faint">
              {isFetchingNextPage && <Spinner />}
            </div>
          </>
        ) : mailboxes.length === 0 && !filtered ? (
          <Empty
            className="min-h-full"
            icon={<TicketOutline />}
            title={t('Verbinde dein erstes Postfach')}
            body={
              isAdmin
                ? t('Mit deinem IMAP- und SMTP-Konto wird jede eingehende Mail zum Ticket.')
                : t('Ein Administrator muss zuerst ein Postfach verbinden.')
            }
            action={
              <>
                {isAdmin && (
                  <ButtonLink to="/einstellungen/postfaecher/neu" variant="primary">
                    {t('Postfach verbinden')}
                  </ButtonLink>
                )}
                <Button onClick={() => openNewTicket()}>{t('Ticket anlegen')}</Button>
              </>
            }
          />
        ) : filtered ? (
          <Empty
            className="min-h-full"
            icon={<TicketOutline />}
            title={t('Keine Treffer')}
            body={
              params.q
                ? t('In „{title}“ gibt es nichts zu „{q}“.', { title, q: params.q })
                : t('Zu diesen Filtern passt gerade kein Ticket.')
            }
            action={
              <>
                {params.q && view !== 'all' && (
                  <Button onClick={() => go({ view: 'all', q: params.q ?? '' })}>{t('In allen Tickets suchen')}</Button>
                )}
                <Button
                  onClick={() => {
                    setText('')
                    go(saved ? { saved: String(saved.id) } : { view })
                  }}
                >
                  {t('Filter zurücksetzen')}
                </Button>
              </>
            }
          />
        ) : (
          <Empty
            className="min-h-full"
            icon={<TicketOutline />}
            title={emptyTexts[view]?.title ?? t('Keine Tickets')}
            body={emptyTexts[view]?.body}
            action={
              view === 'mine' ? (
                <ButtonLink to="/tickets" search={{ view: 'unassigned' }}>
                  {t('Nicht zugewiesene ansehen')}
                </ButtonLink>
              ) : view === 'all' || view === 'open' ? (
                <Button onClick={() => openNewTicket()}>{t('Neues Ticket')}</Button>
              ) : undefined
            }
          />
        )}
      </div>

      {chosen.length > 0 && (
        <BulkBar
          tickets={chosen}
          view={view}
          picker={picker}
          onPicker={setPicker}
          actions={actions}
          onSnooze={() => setSnoozing(chosen.map((ticket) => ticket.id))}
          onMerge={() => setMerging(chosen)}
          onClear={clear}
        />
      )}
      <WhenDialog
        open={snoozing.length > 0}
        onOpenChange={(open) => !open && setSnoozing([])}
        title={t('Zurückstellen bis')}
        description={t(
          'Das Ticket verschwindet aus deinen Listen und kommt zur gewählten Zeit wieder. Eine Antwort des Kunden weckt es sofort.',
        )}
        action={t('Zurückstellen')}
        onPick={(until) => {
          void actions.snooze(snoozing, until)
          clear()
        }}
      />
      <MergeDialog
        sources={merging}
        open={merging.length > 0}
        onOpenChange={(open) => !open && setMerging([])}
        onMerged={(into) => {
          clear()
          void navigate({ to: '/tickets/$id', params: { id: String(into) }, search: linkSearch })
        }}
      />
      <ViewDialog
        key={`${naming}-${saved?.id}`}
        open={naming !== null}
        onOpenChange={(open) => !open && setNaming(null)}
        initial={naming === 'rename' && saved ? saved : { name: '', shared: false }}
        rename={naming === 'rename'}
        summary={FILTER_KEYS.filter((name) => fromFilter(toFilter(params))[name]).length}
        onSave={saveView}
      />
    </main>
  )
}

interface ViewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: { name: string; shared: boolean }
  rename: boolean
  summary: number
  onSave: (name: string, shared: boolean) => Promise<void>
}

function ViewDialog({ open, onOpenChange, initial, rename, summary, onSave }: ViewDialogProps) {
  const [name, setName] = useState(initial.name)
  const [shared, setShared] = useState(initial.shared)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!name.trim()) return
    setBusy(true)
    try {
      await onSave(name.trim(), shared)
      onOpenChange(false)
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={rename ? t('Ansicht umbenennen') : t('Ansicht speichern')}
      description={
        rename
          ? undefined
          : summary
            ? t('Filter und Sortierung landen als eigene Ansicht in der Seitenleiste.')
            : t('Filter und Sortierung landen als eigene Ansicht in der Seitenleiste. Tipp: Setz vorher Filter, dann lohnt sie sich.')
      }
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" disabled={!name.trim()} loading={busy}>
            {t('Speichern')}
          </Button>
        </>
      }
    >
      <Field label={t('Name')}>
        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={t('Dringende Rechnungen')} maxLength={60} />
      </Field>
      <SwitchRow
        className="mt-3 pb-0"
        label={t('Mit dem Team teilen')}
        hint={t('Alle sehen die Ansicht in ihrer Seitenleiste.')}
        checked={shared}
        onChange={setShared}
      />
    </Dialog>
  )
}
