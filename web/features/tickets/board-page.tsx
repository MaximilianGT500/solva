import { PRIORITIES, PRIORITY_LABELS, STATUS_LABELS, type Priority, type Status } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import type { TicketListItem } from '#shared/types.ts'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Ellipsis, List, UserRoundX } from 'lucide-react'
import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { TopBar } from '@/components/shell/page.tsx'
import { PriorityIcon, SlaChip, StatusIcon, TagChip, Time } from '@/components/status.tsx'
import { Button, ButtonLink, IconButton } from '@/components/ui/button.tsx'
import { Segmented } from '@/components/ui/controls.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar, Notice, Skeleton } from '@/components/ui/misc.tsx'
import { errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { byName, number } from '@/lib/format.ts'
import { ticketsQuery, useBootstrap } from '@/lib/queries.ts'
import type { BoardSearch, TicketSearch } from '@/lib/ticket-search.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { useTicketActions } from './actions.ts'
import { FilterBar, FilterButton, type FilterKey } from './filters.tsx'

type Grouping = 'status' | 'assignee' | 'priority'

interface Column {
  key: string
  label: string
  icon: ReactNode
  search: TicketSearch
  holds: (ticket: TicketListItem) => boolean
  change: Partial<TicketListItem>
  move: (id: number) => Promise<void>
}

interface Moved {
  ticket: TicketListItem
  to: string
}

const COLUMN_STATUS: Status[] = ['new', 'open', 'pending', 'hold', 'solved']
const ACTIVE = 'new,open,pending,hold'
const GROUPINGS: Grouping[] = ['status', 'assignee', 'priority']
const toGrouping = (value: string | undefined): Grouping => GROUPINGS.find((entry) => entry === value) ?? 'status'

const RANKS: Record<Priority, number> = { low: 0, normal: 1, high: 2, urgent: 3 }
const rankOf = (priority: Priority) => RANKS[priority]

function useColumns(grouping: Grouping, params: TicketSearch): Column[] {
  const { users } = useBootstrap()
  const actions = useTicketActions()
  if (grouping === 'status') {
    const wanted = params.status?.split(',')
    return COLUMN_STATUS.filter((status) => !wanted || wanted.includes(status)).map((status) => ({
      key: status,
      label: STATUS_LABELS[status],
      icon: <StatusIcon status={status} />,
      search: { ...params, status },
      holds: (ticket) => ticket.status === status,
      change: { status },
      move: (id) => actions.status([id], status),
    }))
  }
  const base = { ...params, status: params.status ?? ACTIVE }
  if (grouping === 'priority') {
    const wanted = params.priority?.split(',')
    return [...PRIORITIES]
      .sort((left, right) => rankOf(right) - rankOf(left))
      .filter((priority) => !wanted || wanted.includes(priority))
      .map((priority) => ({
        key: priority,
        label: PRIORITY_LABELS[priority],
        icon: <PriorityIcon priority={priority} />,
        search: { ...base, priority },
        holds: (ticket) => ticket.priority === priority,
        change: { priority },
        move: (id) => actions.priority([id], priority),
      }))
  }
  const people = users.filter((user) => !user.disabled && !user.pending).toSorted(byName)
  return [null, ...people].map((user) => ({
    key: String(user?.id ?? 'none'),
    label: user?.name ?? t('Niemand'),
    icon: user ? <Avatar name={user.name} size="xs" /> : <UserRoundX className="size-4 text-faint" />,
    search: { ...base, assignee: String(user?.id ?? 'none') },
    holds: (ticket) => (ticket.assignee?.id ?? null) === (user?.id ?? null),
    change: { assignee: user ? { id: user.id, name: user.name, email: user.email } : null },
    move: (id) => actions.assign([id], user?.id ?? null),
  }))
}

interface CardProps {
  ticket: TicketListItem
  grouping: Grouping
  columns: Column[]
  current: string
  onMove: (ticket: TicketListItem, to: Column) => void
  onDrag: (ticket: TicketListItem | null) => void
}

function Card({ ticket, grouping, columns, current, onMove, onDrag }: CardProps) {
  const [lifted, setLifted] = useState(false)
  return (
    <li
      draggable
      onDragStart={(event: DragEvent) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', `#${ticket.id} ${ticket.subject}`)
        onDrag(ticket)
        setLifted(true)
      }}
      onDragEnd={() => {
        onDrag(null)
        setLifted(false)
      }}
      className={cn(
        'group relative cursor-grab rounded-lg border bg-raised p-3 transition-colors duration-75 hover:border-line-strong has-[a:focus-visible]:border-fg active:cursor-grabbing',
        lifted && 'opacity-40',
      )}
    >
      <Link
        to="/tickets/$id"
        params={{ id: String(ticket.id) }}
        search={{}}
        draggable={false}
        aria-label={`${ticket.subject}, ${ticket.contact.name}`}
        className="absolute inset-0 rounded-lg outline-none"
      />
      <div className="flex h-5 items-center gap-2 text-xs text-faint">
        {ticket.unread && <span role="img" aria-label={t('Ungelesen')} className="size-2 shrink-0 rounded-full bg-blue" />}
        <span className="min-w-0 truncate text-dim">{ticket.contact.name}</span>
        <span className="font-mono tabular-nums">{ticket.id}</span>
        <Menu
          align="end"
          trigger={
            <IconButton
              size="xs"
              label={t('Verschieben')}
              className="relative -mr-1 ml-auto opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-popup-open:opacity-100 touch:opacity-100"
            >
              <Ellipsis />
            </IconButton>
          }
          items={[
            { heading: t('Verschieben nach') },
            ...columns.map((column) => ({
              label: column.label,
              icon: column.icon,
              checked: column.key === current,
              onSelect: () => onMove(ticket, column),
            })),
          ]}
        />
      </div>
      <p className={cn('mt-1.5 line-clamp-2 text-sm text-pretty', ticket.unread ? 'font-medium text-white' : 'text-fg')}>
        {ticket.subject}
      </p>
      {ticket.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {ticket.tags.slice(0, 3).map((tag) => (
            <TagChip key={tag.id} tag={tag} className="max-w-32" />
          ))}
        </div>
      )}
      <div className="mt-2.5 flex h-5.5 items-center gap-2">
        {grouping !== 'status' && <StatusIcon status={ticket.status} label />}
        {grouping !== 'priority' && <PriorityIcon priority={ticket.priority} label />}
        <Time value={ticket.lastMessageAt} className="text-xs text-faint" />
        <span className="relative ml-auto flex items-center gap-2">
          <SlaChip sla={ticket.sla} />
          {grouping !== 'assignee' && ticket.assignee && (
            <span
              role="img"
              aria-label={t('Zugewiesen an {name}', { name: ticket.assignee.name })}
              title={ticket.assignee.name}
              className="flex"
            >
              <Avatar name={ticket.assignee.name} size="xs" />
            </span>
          )}
        </span>
      </div>
    </li>
  )
}

interface LaneProps extends Omit<CardProps, 'ticket' | 'current'> {
  column: Column
  moved: Moved[]
  dragged: TicketListItem | null
}

function Lane({ column, moved, dragged, ...card }: LaneProps) {
  const target = dragged !== null && !column.holds(dragged)
  const [over, setOver] = useState(false)
  const query = useInfiniteQuery(ticketsQuery({ ...column.search }))
  const own = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data])
  const arrived = moved.filter(
    (entry) => entry.to === column.key && !own.some((ticket) => ticket.id === entry.ticket.id && column.holds(ticket)),
  )
  const tickets = [...arrived.map((entry) => entry.ticket), ...own.filter(column.holds)]
  const total = (query.data?.pages[0]?.total ?? 0) + tickets.length - own.length
  const ready = target && over
  return (
    <section
      aria-label={column.label}
      onDragOver={(event) => {
        if (!target) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        if (target) card.onMove(dragged, column)
      }}
      className={cn(
        'flex h-full w-[min(18.5rem,82vw)] shrink-0 snap-start flex-col rounded-xl border border-transparent transition-colors duration-100',
        ready && 'border-line-strong bg-hover',
      )}
    >
      <h2 className="flex h-10 shrink-0 items-center gap-2 px-2 text-sm font-medium">
        <span className="flex size-5 items-center justify-center">{column.icon}</span>
        <span className="truncate">{column.label}</span>
        <span className="font-normal text-faint tabular-nums">{query.isPending ? '' : number(total)}</span>
      </h2>
      <ul className="scroll-area flex min-h-0 flex-1 flex-col gap-2 px-1.5 pb-4">
        {query.isPending && [0, 1, 2].map((index) => <Skeleton key={index} className="h-26 shrink-0 rounded-lg" />)}
        {query.error && !query.data && <Notice tone="error">{errorText(query.error)}</Notice>}
        {tickets.map((ticket) => (
          <Card key={ticket.id} ticket={ticket} current={column.key} {...card} />
        ))}
        {!query.isPending && !query.error && !tickets.length && (
          <li className="rounded-lg border border-dashed px-3 py-6 text-center text-sm text-faint">{t('Keine Tickets')}</li>
        )}
        {query.hasNextPage && (
          <li>
            <Button variant="ghost" className="w-full" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              {t('Mehr laden')}
            </Button>
          </li>
        )}
      </ul>
    </section>
  )
}

export function BoardPage() {
  usePageTitle(t('Board'))
  const { gruppe, ...search } = useSearch({ from: '/app/board' })
  const navigate = useNavigate()
  const client = useQueryClient()
  const grouping = toGrouping(gruppe)
  const params = useMemo(() => ({ ...search, view: 'all' }), [JSON.stringify(search)])
  const columns = useColumns(grouping, params)
  const [active, setActive] = useState<TicketListItem | null>(null)
  const [moved, setMoved] = useState<Moved[]>([])
  const [opened, setOpened] = useState<FilterKey | null>(null)
  const go = (next: BoardSearch) => void navigate({ to: '/board', search: next, replace: true })
  const keep = grouping === 'status' ? {} : { gruppe: grouping }
  const move = async (ticket: TicketListItem, column: Column) => {
    if (column.holds(ticket)) return
    const others = (list: Moved[]) => list.filter((entry) => entry.ticket.id !== ticket.id)
    setMoved((list) => [...others(list), { ticket: { ...ticket, ...column.change }, to: column.key }])
    await column.move(ticket.id)
    await client.invalidateQueries({ queryKey: ['tickets'] })
    setMoved(others)
  }
  return (
    <main className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TopBar>
        <h1 className="truncate text-base font-semibold tracking-tight">{t('Board')}</h1>
        <div className="ml-auto flex items-center gap-2">
          <Segmented
            label={t('Spalten nach')}
            value={grouping}
            onChange={(next) => go({ ...search, ...(next === 'status' ? {} : { gruppe: next }) })}
            options={[
              { value: 'status', label: t('Status') },
              { value: 'assignee', label: t('Person') },
              { value: 'priority', label: t('Priorität') },
            ]}
          />
          <FilterButton params={search} onChange={(key, value) => go({ ...search, ...keep, [key]: value })} onOpen={setOpened} />
          <ButtonLink
            to="/tickets"
            search={{ ...search, view: 'all' }}
            variant="ghost"
            square
            aria-label={t('Als Liste anzeigen')}
            className="max-sm:hidden"
          >
            <List />
          </ButtonLink>
        </div>
      </TopBar>
      <FilterBar
        params={search}
        opened={opened}
        onOpen={setOpened}
        onClose={() => setOpened(null)}
        onChange={(key, value) => go({ ...search, ...keep, [key]: value })}
        onReset={() => go(keep)}
      />
      <div className="scroll-area flex min-h-0 flex-1 snap-x snap-proximity gap-2 overflow-x-auto overflow-y-hidden px-2 pt-2 sm:px-3">
        {columns.map((column) => (
          <Lane
            key={`${grouping}:${column.key}`}
            column={column}
            columns={columns}
            grouping={grouping}
            moved={moved}
            dragged={active}
            onMove={(ticket, to) => void move(ticket, to)}
            onDrag={setActive}
          />
        ))}
      </div>
    </main>
  )
}
