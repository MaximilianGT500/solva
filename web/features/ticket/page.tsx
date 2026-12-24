import type { Status } from '#shared/domain.ts'
import { listed, plural, t } from '#shared/text.ts'
import type { MessageItem, PersonRef, TicketDetail } from '#shared/types.ts'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowLeft,
  Bell,
  BellOff,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Clock3,
  Ellipsis,
  Link as LinkIcon,
  Mail,
  Merge,
  PanelRight,
  Printer,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { TicketOutline, TicketStub } from '@/components/logo.tsx'
import { ContactPicker } from '@/components/pickers.tsx'
import { TopBar } from '@/components/shell/page.tsx'
import { Button, ButtonLink, IconButton } from '@/components/ui/button.tsx'
import { Dialog, Sheet } from '@/components/ui/dialog.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar, Empty, LoadError, Notice, Skeleton } from '@/components/ui/misc.tsx'
import { Tip } from '@/components/ui/tooltip.tsx'
import { WhenDialog } from '@/components/when.tsx'
import { useTicketActions } from '@/features/tickets/actions.ts'
import { MergeDialog } from '@/features/tickets/merge-dialog.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { fullDate, number } from '@/lib/format.ts'
import { useMedia, useShortcuts, useWide } from '@/lib/hooks.ts'
import { usePresence } from '@/lib/live.ts'
import { ticketQuery, ticketsQuery, useBootstrap, useMe } from '@/lib/queries.ts'
import { rich } from '@/lib/rich.tsx'
import { persisted, useStore } from '@/lib/store.ts'
import { resolveSearch } from '@/lib/ticket-search.ts'
import { usePageCommands, usePageTitle } from '@/lib/ui.ts'
import { Composer, type ComposerHandle, type ComposerMode } from './composer/composer.tsx'
import { Properties, type OpenPicker } from './properties.tsx'
import { Timeline, TimelineSkeleton } from './timeline.tsx'

const panelOpen = persisted('ticket-panel', true)

function useNeighbors(id: number) {
  const search = useSearch({ from: '/app/tickets/$id' })
  const { views } = useBootstrap()
  const { params, sort } = useMemo(() => resolveSearch(search, views), [search, views])
  const known = Boolean(search.view || search.saved || search.q)
  const { data } = useInfiniteQuery({ ...ticketsQuery({ ...params, sort }), enabled: known })
  const last = useRef(0)
  const list = data?.pages.flatMap((page) => page.items) ?? []
  const index = list.findIndex((ticket) => ticket.id === id)
  useEffect(() => {
    if (index >= 0) last.current = index
  }, [index])
  const at = index >= 0 ? index : last.current
  return {
    known: known && list.length > 0,
    position: index >= 0 ? index + 1 : null,
    total: data?.pages[0]?.total ?? 0,
    previous: list[at - 1]?.id ?? null,
    next: (index >= 0 ? list[at + 1] : list[at])?.id ?? null,
  }
}

function Subject({ ticket, onSave }: { ticket: TicketDetail; onSave: (subject: string) => void }) {
  const [editing, setEditing] = useState(false)
  if (!editing) {
    return (
      <h1 className="flex min-w-0">
        <Tip label={t('Betreff ändern')}>
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-w-0 truncate rounded-md px-1.5 py-1 text-left text-base font-semibold tracking-tight hover:bg-hover touch:min-h-10"
          >
            {ticket.subject}
          </button>
        </Tip>
      </h1>
    )
  }
  return (
    <input
      autoFocus
      defaultValue={ticket.subject}
      aria-label={t('Betreff')}
      maxLength={300}
      onFocus={(event) => event.target.select()}
      onBlur={(event) => {
        const next = event.target.value.trim()
        setEditing(false)
        if (next && next !== ticket.subject) onSave(next)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') {
          event.stopPropagation()
          event.currentTarget.value = ticket.subject
          event.currentTarget.blur()
        }
      }}
      className="min-w-0 flex-1 rounded-md bg-active px-1.5 py-1 text-base font-semibold tracking-tight outline-none touch:text-lg"
    />
  )
}

export function TicketPage() {
  const params = useParams({ from: '/app/tickets/$id' })
  const id = Number(params.id)
  return <TicketView key={id} id={id} />
}

function TicketView({ id }: { id: number }) {
  const search = useSearch({ from: '/app/tickets/$id' })
  const navigate = useNavigate()
  const client = useQueryClient()
  const me = useMe()
  const actions = useTicketActions()
  const { data: ticket, error, refetch } = useQuery(ticketQuery(id))
  const neighbors = useNeighbors(id)
  const roomy = useMedia('(min-width: 1280px)')
  const wide = useWide()
  const pinned = useStore(panelOpen)
  const others = usePresence(id).filter((person) => person.id !== me.id)
  const [sheet, setSheet] = useState(false)
  const [picker, setPicker] = useState<OpenPicker>(null)
  const [snoozing, setSnoozing] = useState(false)
  const [merging, setMerging] = useState(false)
  const [moving, setMoving] = useState(false)
  const [fresh, setFresh] = useState(false)
  const composer = useRef<ComposerHandle>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const bottom = useRef(true)
  const ids = [id]

  usePageTitle(ticket ? `${ticket.subject}` : t('Ticket {id}', { id }))

  const back = useCallback(
    () => void navigate({ to: '/tickets', search: Object.keys(search).length ? search : { view: 'open' } }),
    [navigate, search],
  )
  const visit = (next: number | null) => next && void navigate({ to: '/tickets/$id', params: { id: String(next) }, search })

  useEffect(() => {
    const say = (state: 'viewing' | 'left') => void api.post(`/tickets/${id}/presence`, { state }).catch(() => undefined)
    say('viewing')
    const timer = setInterval(() => say('viewing'), 20_000)
    const leave = () => say('left')
    addEventListener('pagehide', leave)
    return () => {
      clearInterval(timer)
      removeEventListener('pagehide', leave)
      leave()
    }
  }, [id])

  useEffect(() => {
    if (ticket) void client.invalidateQueries({ queryKey: ['counts'] })
  }, [client, Boolean(ticket)])

  const messages = ticket?.timeline.filter((item): item is MessageItem => item.kind === 'message') ?? []
  const newest = messages.at(-1)
  const seen = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box || !newest) return
    if (seen.current === undefined) {
      const card = messages.length > 1 ? document.getElementById(`nachricht-${newest.id}`) : null
      if (card) box.scrollTop = Math.max(0, card.offsetTop - 24)
      bottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80
    } else if (seen.current !== newest.id) {
      if (bottom.current || newest.author?.id === me.id) box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' })
      else setFresh(true)
    }
    seen.current = newest.id
  }, [newest?.id])

  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const observer = new ResizeObserver(() => {
      if (bottom.current) box.scrollTop = box.scrollHeight
    })
    observer.observe(box)
    return () => observer.disconnect()
  }, [])

  const openComposer = useCallback((mode: ComposerMode, message?: MessageItem) => composer.current?.open(mode, message), [])

  const solve = async () => {
    if (!ticket) return
    const done = ticket.status === 'solved' || ticket.status === 'closed'
    await actions.status(ids, done ? 'open' : 'solved')
    if (!done) proceed('solved')
  }

  const proceed = (status: Status | null) => {
    if (me.prefs.afterSend === 'list') back()
    else if (me.prefs.afterSend === 'next' && status && status !== 'open') {
      if (neighbors.next) visit(neighbors.next)
      else back()
    }
  }

  const removeAndLeave = (work: Promise<unknown>) => {
    const next = neighbors.next
    void work.then(() => (next ? visit(next) : back()))
  }

  const openPicker = (name: Exclude<OpenPicker, null>) => () => {
    if (roomy) panelOpen.set(true)
    else setSheet(true)
    setTimeout(() => setPicker(name), roomy ? 0 : 220)
  }

  const copyLink = () => void navigator.clipboard.writeText(`${location.origin}/tickets/${id}`).then(() => toast(t('Link kopiert')))

  useShortcuts(
    {
      j: () => visit(neighbors.next),
      k: () => visit(neighbors.previous),
      Escape: back,
      e: () => void solve(),
      i: () => void actions.assign(ids, me.id),
      a: openPicker('assign'),
      s: openPicker('status'),
      p: openPicker('priority'),
      t: openPicker('tags'),
      z: () => setSnoozing(true),
      u: () => void actions.read(ids, false).then(back),
      '!': () => removeAndLeave(actions.spam(ids, true)),
      '#': () => removeAndLeave(actions.trash(ids, true)),
    },
    Boolean(ticket),
  )

  const done = ticket?.status === 'solved' || ticket?.status === 'closed'

  usePageCommands(
    t('Ticket {id}', { id }),
    ticket
      ? [
          { id: 'reply', label: t('Antworten'), keys: 'r', run: () => openComposer('reply') },
          { id: 'note', label: t('Interne Notiz schreiben'), keys: 'n', run: () => openComposer('note') },
          { id: 'solve', label: done ? t('Wieder öffnen') : t('Ticket lösen'), keys: 'e', icon: <CircleCheck />, run: () => void solve() },
          { id: 'take', label: t('Mir zuweisen'), keys: 'i', icon: <UserRound />, run: () => void actions.assign(ids, me.id) },
          { id: 'snooze', label: t('Zurückstellen'), keys: 'z', icon: <Clock3 />, run: () => setSnoozing(true) },
          { id: 'merge', label: t('Zusammenführen'), icon: <Merge />, run: () => setMerging(true) },
          { id: 'trash', label: t('In den Papierkorb'), keys: '#', icon: <Trash2 />, run: () => removeAndLeave(actions.trash(ids, true)) },
        ]
      : [],
  )

  if (error && !ticket) {
    return error instanceof ApiError && error.status === 404 ? (
      <Empty
        heading="h1"
        className="flex-1"
        icon={<TicketOutline />}
        title={t('Ticket {id} gibt es nicht', { id })}
        body={t('Es wurde endgültig gelöscht oder die Nummer stimmt nicht.')}
        action={
          <ButtonLink to="/tickets" search={{ view: 'open' }}>
            {t('Zu den Tickets')}
          </ButtonLink>
        }
      />
    ) : (
      <LoadError className="flex-1" error={error} retry={() => void refetch()} />
    )
  }

  const typing = others.filter((person) => person.state === 'typing')
  const snoozed = ticket?.snoozedUntil && ticket.snoozedUntil > Date.now() ? ticket.snoozedUntil : null
  const panel = ticket && <Properties ticket={ticket} actions={actions} picker={picker} onPicker={setPicker} />

  return (
    <div className="flex min-h-0 flex-1">
      <main className="flex min-w-0 flex-1 flex-col">
        <TopBar menu={wide} className="gap-1.5">
          <IconButton label={t('Zurück zur Liste')} keys="escape" onClick={back}>
            <ArrowLeft />
          </IconButton>
          <TicketStub id={id} className="max-sm:hidden" />
          {ticket ? (
            <Subject ticket={ticket} onSave={(subject) => void actions.apply(ids, { subject }, t('Betreff geändert'))} />
          ) : (
            <Skeleton className="h-4 w-56" />
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {others.length > 0 && (
              <span className="mr-1 flex -space-x-1.5">
                {others.slice(0, 3).map((person) => (
                  <Tip
                    key={person.id}
                    label={
                      person.state === 'typing'
                        ? t('{name} schreibt gerade', { name: person.name })
                        : t('{name} sieht sich das Ticket an', { name: person.name })
                    }
                  >
                    <span className="rounded-full ring-2 ring-bg">
                      <Avatar name={person.name} status={person.state === 'typing' ? 'away' : 'online'} />
                    </span>
                  </Tip>
                ))}
              </span>
            )}
            {neighbors.known && (
              <span className="hidden items-center md:flex">
                <span className="px-1.5 text-xs text-faint tabular-nums">
                  {neighbors.position
                    ? t('{position} von {total}', { position: number(neighbors.position), total: number(neighbors.total) })
                    : ''}
                </span>
                <IconButton
                  label={t('Vorheriges Ticket')}
                  keys="k"
                  disabled={!neighbors.previous}
                  onClick={() => visit(neighbors.previous)}
                >
                  <ChevronUp />
                </IconButton>
                <IconButton label={t('Nächstes Ticket')} keys="j" disabled={!neighbors.next} onClick={() => visit(neighbors.next)}>
                  <ChevronDown />
                </IconButton>
              </span>
            )}
            <IconButton label={t('Zurückstellen')} keys="z" disabled={!ticket} className="max-sm:hidden" onClick={() => setSnoozing(true)}>
              <Clock3 />
            </IconButton>
            <Menu
              align="end"
              trigger={
                <Button variant="ghost" square aria-label={t('Weitere Aktionen')} disabled={!ticket}>
                  <Ellipsis />
                </Button>
              }
              items={
                ticket
                  ? [
                      {
                        label: ticket.following ? t('Nicht mehr folgen') : t('Folgen'),
                        hint: ticket.following ? undefined : t('Bei neuen Nachrichten benachrichtigen'),
                        icon: ticket.following ? <BellOff /> : <Bell />,
                        onSelect: () =>
                          void api
                            .post(`/tickets/${id}/follow`, { follow: !ticket.following })
                            .then(() => client.invalidateQueries({ queryKey: ['ticket', id] }))
                            .then(() => toast(ticket.following ? t('Du folgst dem Ticket nicht mehr') : t('Du folgst dem Ticket'))),
                      },
                      { label: t('Zurückstellen'), icon: <Clock3 />, keys: 'z', onSelect: () => setSnoozing(true) },
                      { label: t('Zusammenführen'), icon: <Merge />, onSelect: () => setMerging(true) },
                      { label: t('Kunden ändern'), icon: <UserRound />, onSelect: () => setMoving(true) },
                      {
                        label: t('Als ungelesen markieren'),
                        icon: <Mail />,
                        keys: 'u',
                        onSelect: () => void actions.read(ids, false).then(back),
                      },
                      'separator',
                      { label: t('Link kopieren'), icon: <LinkIcon />, onSelect: copyLink },
                      { label: t('Drucken'), icon: <Printer />, onSelect: () => setTimeout(() => window.print(), 100) },
                      'separator',
                      ticket.spam
                        ? { label: t('Kein Spam'), icon: <ShieldCheck />, onSelect: () => void actions.spam(ids, false) }
                        : {
                            label: t('Als Spam markieren'),
                            icon: <ShieldAlert />,
                            keys: '!',
                            onSelect: () => removeAndLeave(actions.spam(ids, true)),
                          },
                      {
                        label: t('In den Papierkorb'),
                        icon: <Trash2 />,
                        keys: '#',
                        danger: true,
                        onSelect: () => removeAndLeave(actions.trash(ids, true)),
                      },
                    ]
                  : []
              }
            />
            <Button
              variant={done ? 'secondary' : 'primary'}
              icon={<CircleCheck />}
              disabled={!ticket}
              onClick={() => void solve()}
              aria-label={done ? t('Wieder öffnen') : t('Lösen')}
            >
              <span className="max-sm:hidden">{done ? t('Wieder öffnen') : t('Lösen')}</span>
            </Button>
            <IconButton
              label={roomy && pinned ? t('Details ausblenden') : t('Details einblenden')}
              aria-pressed={roomy ? pinned : sheet}
              onClick={() => (roomy ? panelOpen.set(!pinned) : setSheet(true))}
            >
              <PanelRight />
            </IconButton>
          </div>
        </TopBar>

        <div
          ref={scroller}
          className="scroll-area relative min-h-0 flex-1"
          onScroll={(event) => {
            const box = event.currentTarget
            bottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80
            if (bottom.current) setFresh(false)
          }}
        >
          <div className="mx-auto w-full max-w-3xl px-3 pt-5 pb-8 sm:px-4">
            {ticket ? (
              <>
                <div className="mb-4 hidden print:block">
                  <h1 className="text-xl font-semibold">{ticket.subject}</h1>
                  <p className="text-sm">
                    {t('Ticket {id}, {name}, erstellt am {date}', { id, name: ticket.contact.name, date: fullDate(ticket.createdAt) })}
                  </p>
                </div>
                <Banners
                  ticket={ticket}
                  snoozed={snoozed}
                  onRestore={() => void actions.trash(ids, false)}
                  onHam={() => void actions.spam(ids, false)}
                  onWake={() => void actions.snooze(ids, null)}
                />
                <Timeline items={ticket.timeline} ticketId={id} onOpen={openComposer} />
              </>
            ) : (
              <TimelineSkeleton />
            )}
          </div>
          {fresh && (
            <div className="pointer-events-none sticky bottom-3 flex justify-center">
              <Button
                size="sm"
                variant="primary"
                icon={<ArrowDown />}
                className="pointer-events-auto rounded-full shadow-popup"
                onClick={() => {
                  setFresh(false)
                  scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
                }}
              >
                {t('Neue Nachricht')}
              </Button>
            </div>
          )}
        </div>

        {ticket && !ticket.mergedInto && !ticket.deleted && (
          <div data-print="hide" className="shrink-0 border-t">
            <div className="mx-auto w-full max-w-3xl">
              {typing.length > 0 && (
                <p role="status" className="flex items-center gap-2 px-4 pt-2 text-xs text-amber sm:px-5">
                  <span className="size-1.5 animate-pulse rounded-full bg-amber" />
                  {plural(typing.length, '{names} schreibt gerade an diesem Ticket.', '{names} schreiben gerade an diesem Ticket.', {
                    names: listed(typing.map((person) => person.name)),
                  })}
                </p>
              )}
              <Composer ref={composer} ticket={ticket} onSent={proceed} />
            </div>
          </div>
        )}
      </main>

      {roomy && pinned && (
        <aside data-print="hide" aria-label={t('Details')} className="scroll-area relative w-80 shrink-0 border-l">
          {panel ?? <PanelSkeleton />}
        </aside>
      )}
      {!roomy && (
        <Sheet open={sheet} onOpenChange={setSheet} title={t('Details')}>
          <div className="scroll-area relative min-h-0 flex-1">{panel}</div>
        </Sheet>
      )}

      <WhenDialog
        open={snoozing}
        onOpenChange={setSnoozing}
        title={t('Zurückstellen bis')}
        description={t(
          'Das Ticket verschwindet aus deinen Listen und kommt zur gewählten Zeit wieder. Eine Antwort des Kunden weckt es sofort.',
        )}
        action={t('Zurückstellen')}
        onPick={(until) => void actions.snooze(ids, until).then(() => neighbors.known && proceed('hold'))}
      />
      {ticket && (
        <>
          <MergeDialog
            sources={[ticket]}
            open={merging}
            onOpenChange={setMerging}
            onMerged={(into) => void navigate({ to: '/tickets/$id', params: { id: String(into) }, search })}
          />
          <MoveDialog
            ticket={ticket}
            open={moving}
            onOpenChange={setMoving}
            onMove={(contactId) => actions.apply(ids, { contactId }, t('Kunde geändert'))}
          />
        </>
      )}
    </div>
  )
}

interface BannersProps {
  ticket: TicketDetail
  snoozed: number | null
  onRestore: () => void
  onHam: () => void
  onWake: () => void
}

function Banners({ ticket, snoozed, onRestore, onHam, onWake }: BannersProps) {
  const link = (id: number) => (
    <Link to="/tickets/$id" params={{ id: String(id) }} search={{}} className="font-medium text-fg underline underline-offset-2">
      {t('Ticket {id}', { id })}
    </Link>
  )
  return (
    <div data-print="hide" className="flex flex-col gap-2 not-empty:mb-4">
      {ticket.mergedInto && (
        <Notice icon={<Merge />}>{rich('Dieses Ticket ist in {ticket} aufgegangen.', { ticket: link(ticket.mergedInto) })}</Notice>
      )}
      {ticket.followUpOf && (
        <Notice icon={<LinkIcon />}>{rich('Folgt auf {ticket}, das schon geschlossen war.', { ticket: link(ticket.followUpOf) })}</Notice>
      )}
      {ticket.deleted && (
        <Notice
          icon={<Trash2 />}
          action={
            <Button size="sm" onClick={onRestore}>
              {t('Wiederherstellen')}
            </Button>
          }
        >
          {t('Liegt im Papierkorb und wird nach 30 Tagen gelöscht.')}
        </Notice>
      )}
      {ticket.spam && !ticket.deleted && (
        <Notice
          icon={<ShieldAlert />}
          action={
            <Button size="sm" onClick={onHam}>
              {t('Kein Spam')}
            </Button>
          }
        >
          {t('Als Spam markiert. Es gehen keine automatischen Antworten raus.')}
        </Notice>
      )}
      {snoozed && (
        <Notice
          icon={<Clock3 />}
          action={
            <Button size="sm" onClick={onWake}>
              {t('Jetzt wecken')}
            </Button>
          }
        >
          {t('Zurückgestellt bis {date}.', { date: fullDate(snoozed) })}
        </Notice>
      )}
    </div>
  )
}

function MoveDialog({
  ticket,
  open,
  onOpenChange,
  onMove,
}: {
  ticket: TicketDetail
  open: boolean
  onOpenChange: (open: boolean) => void
  onMove: (contactId: number) => Promise<void>
}) {
  const [contact, setContact] = useState<PersonRef | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!contact) return
    setBusy(true)
    try {
      await onMove(contact.id)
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
      title={t('Kunden ändern')}
      description={t('Das Ticket gehört dann nicht mehr zu {name}. Die bisherigen Nachrichten bleiben unverändert.', {
        name: ticket.contact.name,
      })}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" disabled={!contact || contact.id === ticket.contact.id} loading={busy}>
            {t('Kunden ändern')}
          </Button>
        </>
      }
    >
      <ContactPicker
        value={contact}
        onChange={setContact}
        trigger={
          <button type="button" data-autofocus="" className="field flex h-10 items-center gap-2 px-3 text-left text-sm">
            {contact ? (
              <>
                <Avatar name={contact.name} size="xs" />
                <span className="truncate">{contact.name}</span>
                <span className="ml-auto truncate text-xs text-dim">{contact.email}</span>
              </>
            ) : (
              <span className="text-faint">{t('Kunden auswählen')}</span>
            )}
          </button>
        }
      />
    </Dialog>
  )
}

const PanelSkeleton = () => (
  <div aria-hidden="true" className="flex flex-col gap-4 px-4 py-5">
    {[70, 55, 40, 60, 45, 50].map((width, index) => (
      <span key={index} className={cn('flex items-center gap-6')}>
        <Skeleton className="h-3 w-14" />
        <span style={{ width: `${width}%` }}>
          <Skeleton className="h-3 w-full" />
        </span>
      </span>
    ))}
  </div>
)
