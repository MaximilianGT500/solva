import { PRIORITY_LABELS } from '#shared/domain.ts'
import { count, t } from '#shared/text.ts'
import type { Metric, Report } from '#shared/types.ts'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  CalendarRange,
  ChevronDown,
  Download,
  Inbox,
  Minus,
  ThumbsDown,
  ThumbsUp,
  UserRound,
  Users,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { AssigneePicker, MailboxPicker, TeamPicker } from '@/components/pickers.tsx'
import { Page } from '@/components/shell/page.tsx'
import { PriorityIcon, StatusIcon, TagDot, Time } from '@/components/status.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Segmented } from '@/components/ui/controls.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar, LoadError, Skeleton } from '@/components/ui/misc.tsx'
import { Tip } from '@/components/ui/tooltip.tsx'
import { api, download, errorText, queryString } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { byText, date, duration, number, percent, workTime } from '@/lib/format.ts'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { Bars, Heatmap, Trend } from './charts.tsx'

const DAY = 86_400_000

const presets = [
  { id: '7', label: t('Letzte 7 Tage') },
  { id: '30', label: t('Letzte 30 Tage') },
  { id: '90', label: t('Letzte 90 Tage') },
  { id: 'monat', label: t('Dieser Monat') },
  { id: 'vormonat', label: t('Letzter Monat') },
] as const

const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0)

function toRange(id: string) {
  const today = midnight(Date.now())
  const now = new Date()
  const custom = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(id)
  if (custom)
    return { from: new Date(`${custom[1]}T00:00`).getTime(), to: midnight(new Date(`${custom[2]}T00:00`).getTime() + 36 * 3_600_000) }
  if (id === 'monat') return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: midnight(today + 36 * 3_600_000) }
  if (id === 'vormonat')
    return {
      from: new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(),
      to: new Date(now.getFullYear(), now.getMonth(), 1).getTime(),
    }
  const days = Number(id) || 30
  return { from: midnight(today - (days - 1) * DAY + 12 * 3_600_000), to: midnight(today + 36 * 3_600_000) }
}

const Block = ({
  title,
  hint,
  action,
  className,
  children,
}: {
  title: string
  hint?: string
  action?: ReactNode
  className?: string
  children: ReactNode
}) => (
  <section className={cn('min-w-0 border-t pt-5', className)}>
    <div className="mb-4 flex min-h-7 items-center justify-between gap-4">
      <h2 className="text-base font-semibold tracking-tight">
        {title}
        {hint && <span className="ml-2 font-normal text-faint">{hint}</span>}
      </h2>
      {action}
    </div>
    {children}
  </section>
)

interface FigureProps {
  label: string
  metric: Metric
  format: (value: number) => string
  better?: 'more' | 'less'
  empty: string
  points?: boolean
}

function Figure({ label, metric, format, better, empty, points }: FigureProps) {
  const { value, previous } = metric
  const change =
    value === null || previous === null ? null : points ? value - previous : previous === 0 ? null : (value - previous) / previous
  const flat = change !== null && Math.abs(change) < 0.005
  const good = change === null || flat || !better ? null : better === 'more' ? change > 0 : change < 0
  const Icon = flat ? Minus : change !== null && change > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <div className="border-line py-4 max-lg:odd:pr-4 max-lg:even:border-l max-lg:even:pl-4 max-lg:[&:nth-child(n+3)]:border-t lg:border-l lg:px-5 lg:first:border-l-0 lg:first:pl-0">
      <dt className="text-sm text-dim">{label}</dt>
      <dd className="mt-1 text-xl font-semibold whitespace-nowrap tabular-nums">
        {value === null ? (
          <Tip label={empty}>
            <span className="text-faint">–</span>
          </Tip>
        ) : (
          format(value)
        )}
      </dd>
      <dd
        className={cn(
          'mt-0.5 flex h-5 items-center gap-1 text-xs tabular-nums',
          good === null ? 'text-faint' : good ? 'text-green' : 'text-red',
        )}
      >
        {change !== null && (
          <Tip label={t('Zeitraum davor: {format}', { format: format(previous!) })}>
            <span className="flex items-center gap-1">
              <Icon className="size-3.5" aria-hidden="true" />
              {flat ? t('unverändert') : points ? count(Math.round(Math.abs(change) * 100), 'Punkt', 'Punkte') : percent(Math.abs(change))}
              <span className="sr-only">{change > 0 ? t('mehr als davor') : t('weniger als davor')}</span>
            </span>
          </Tip>
        )}
      </dd>
    </div>
  )
}

type Column = 'name' | 'assigned' | 'solved' | 'replies' | 'minutes' | 'firstResponse' | 'satisfaction'

const columns: { key: Column; label: string; show: (agent: Report['agents'][number]) => string }[] = [
  { key: 'assigned', label: t('Zugewiesen'), show: (agent) => number(agent.assigned) },
  { key: 'solved', label: t('Gelöst'), show: (agent) => number(agent.solved) },
  { key: 'replies', label: t('Antworten|Anzahl'), show: (agent) => number(agent.replies) },
  { key: 'minutes', label: t('Zeit'), show: (agent) => (agent.minutes ? workTime(agent.minutes) : '–') },
  {
    key: 'firstResponse',
    label: t('Erste Antwort'),
    show: (agent) => (agent.firstResponse === null ? '–' : duration(agent.firstResponse)),
  },
  { key: 'satisfaction', label: t('Zufrieden'), show: (agent) => (agent.satisfaction === null ? '–' : percent(agent.satisfaction)) },
]

function Agents({ agents }: { agents: Report['agents'] }) {
  const [sort, setSort] = useState<{ key: Column; up: boolean }>({ key: 'solved', up: false })
  const rank = (agent: Report['agents'][number]) => (sort.key === 'name' ? agent.name : (agent[sort.key] ?? -1))
  const rows = agents.toSorted((left, right) => {
    const a = rank(left)
    const b = rank(right)
    const order = typeof a === 'string' ? byText(a, String(b)) : a - Number(b)
    return sort.up ? order : -order
  })
  const head = (key: Column, label: string, className?: string) => (
    <th
      scope="col"
      aria-sort={sort.key === key ? (sort.up ? 'ascending' : 'descending') : 'none'}
      className={cn('border-b pb-2 font-normal', className)}
    >
      <button
        type="button"
        onClick={() => setSort({ key, up: sort.key === key ? !sort.up : key === 'name' || key === 'firstResponse' })}
        className="tap inline-flex items-center gap-1 rounded text-xs text-faint hover:text-fg"
      >
        {label}
        {sort.key === key && (sort.up ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </th>
  )
  if (!agents.length) return <p className="py-6 text-sm text-dim">{t('In diesem Zeitraum hat noch niemand Tickets bearbeitet.')}</p>
  return (
    <>
      <table className="hidden w-full border-collapse text-sm md:table">
        <thead>
          <tr>
            {head('name', t('Person'), 'text-left')}
            {columns.map((column) => (
              <Head key={column.key} render={head} column={column} />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((agent) => (
            <tr key={agent.id} className="border-b">
              <th scope="row" className="py-2.5 text-left font-normal">
                <Link
                  to="/tickets"
                  search={{ view: 'all', assignee: String(agent.id) }}
                  className="tap inline-flex items-center gap-2.5 rounded hover:underline"
                >
                  <Avatar name={agent.name} />
                  {agent.name}
                </Link>
              </th>
              {columns.map((column) => (
                <td key={column.key} className="py-2.5 text-right text-dim tabular-nums">
                  {column.show(agent)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="flex flex-col md:hidden">
        {rows.map((agent) => (
          <li key={agent.id} className="border-b py-3 first:border-t">
            <p className="flex items-center gap-2.5 text-sm font-medium">
              <Avatar name={agent.name} />
              {agent.name}
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
              {columns.map((column) => (
                <div key={column.key} className="flex justify-between gap-2">
                  <dt className="text-dim">{column.label}</dt>
                  <dd className="tabular-nums">{column.show(agent)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  )
}

const Head = ({
  render,
  column,
}: {
  render: (key: Column, label: string, className?: string) => ReactNode
  column: (typeof columns)[number]
}) => render(column.key, column.label, 'text-right')

function PeriodDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (id: string) => void
}) {
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState(today)
  const valid = Boolean(from && to && from <= to)
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={t('Eigener Zeitraum')}
      onSubmit={() => {
        if (!valid) return
        onPick(`${from}_${to}`)
        onOpenChange(false)
      }}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" disabled={!valid}>
            {t('Anzeigen')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <Field label={t('Von')}>
          <Input type="date" max={to || today} value={from} onChange={(event) => setFrom(event.target.value)} />
        </Field>
        <Field label={t('Bis')}>
          <Input type="date" min={from} max={today} value={to} onChange={(event) => setTo(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  )
}

export function ReportsPage() {
  usePageTitle(t('Berichte'))
  const search = useSearch({ from: '/app/berichte' })
  const navigate = useNavigate()
  const { users, mailboxes, teams } = useBootstrap()
  const [mode, setMode] = useState<'flow' | 'backlog'>('flow')
  const [choosing, setChoosing] = useState(false)
  const period = search.zeitraum ?? '30'
  const range = toRange(period)
  const params = { ...range, mailbox: search.postfach, assignee: search.agent, team: search.team }
  const { data, error, isPending, isPlaceholderData, refetch } = useQuery({
    queryKey: ['reports', params],
    queryFn: ({ signal }) => api.get<Report>('/reports', params, signal),
    placeholderData: (previous) => previous,
    staleTime: 60_000,
  })
  const set = (patch: Partial<typeof search>) => void navigate({ to: '/berichte', search: { ...search, ...patch }, replace: true })
  const periodLabel =
    presets.find((preset) => preset.id === period)?.label ?? t('{from} bis {date}', { from: date(range.from), date: date(range.to - DAY) })
  const mailbox = mailboxes.find((entry) => String(entry.id) === search.postfach)
  const agent = users.find((entry) => String(entry.id) === search.agent)
  const team = teams.find((entry) => String(entry.id) === search.team)
  const filtered = mailbox || agent || team
  const empty = data && data.created.value === 0 && data.solved.value === 0 && data.backlog.total === 0

  const exportCsv = () =>
    void download(`/reports/export${queryString(params)}`, 'bericht.csv').catch((failure: unknown) => toast.error(errorText(failure)))
  const filterButton = (icon: ReactNode, label: string) => (
    <Button variant="secondary" icon={icon}>
      {label}
      <ChevronDown className="text-faint" />
    </Button>
  )

  return (
    <Page
      title={t('Berichte')}
      actions={
        <Button icon={<Download />} onClick={exportCsv}>
          {t('Als CSV')}
        </Button>
      }
    >
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Menu
          trigger={filterButton(<CalendarRange />, periodLabel)}
          items={[
            ...presets.map((preset) => ({
              label: preset.label,
              checked: preset.id === period,
              onSelect: () => set({ zeitraum: preset.id }),
            })),
            'separator',
            { label: t('Eigener Zeitraum'), onSelect: () => setChoosing(true) },
          ]}
        />
        <MailboxPicker
          value={mailbox?.id}
          onChange={(id) => set({ postfach: String(id) })}
          trigger={filterButton(<Inbox />, mailbox?.name ?? t('Alle Postfächer'))}
        />
        <AssigneePicker
          none={false}
          value={agent?.id ?? undefined}
          onChange={(id) => set({ agent: String(id) })}
          trigger={filterButton(<UserRound />, agent?.name ?? t('Alle Personen'))}
        />
        {teams.length > 0 && (
          <TeamPicker
            none={false}
            value={team?.id ?? undefined}
            onChange={(id) => set({ team: String(id) })}
            trigger={filterButton(<Users />, team?.name ?? t('Alle Teams'))}
          />
        )}
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => void navigate({ to: '/berichte', search: search.zeitraum ? { zeitraum: search.zeitraum } : {}, replace: true })}
          >
            {t('Zurücksetzen')}
          </Button>
        )}
      </div>
      <PeriodDialog open={choosing} onOpenChange={setChoosing} onPick={(id) => set({ zeitraum: id })} />

      {error && !data ? (
        <LoadError error={error} retry={() => void refetch()} />
      ) : isPending || !data ? (
        <ReportSkeleton />
      ) : (
        <div className={cn('flex flex-col gap-10 transition-opacity duration-150', isPlaceholderData && 'opacity-50')}>
          {empty && (
            <p className="rounded-lg border bg-raised px-4 py-3 text-sm text-dim">
              {t('Hier entstehen deine Zahlen, sobald die ersten Tickets eintreffen.')}
            </p>
          )}
          <dl className="-mb-4 grid grid-cols-2 border-y lg:grid-cols-6">
            <Figure label={t('Neue Tickets')} metric={data.created} format={number} empty={t('Keine Tickets im Zeitraum')} />
            <Figure label={t('Gelöst')} metric={data.solved} format={number} better="more" empty={t('Nichts gelöst im Zeitraum')} />
            <Figure
              label={t('Erste Antwort')}
              metric={data.firstResponse}
              format={duration}
              better="less"
              empty={t('Noch keine Antwort im Zeitraum')}
            />
            <Figure
              label={t('Lösungszeit')}
              metric={data.resolution}
              format={duration}
              better="less"
              empty={t('Nichts gelöst im Zeitraum')}
            />
            <Figure
              label={t('Zufriedenheit')}
              metric={data.satisfaction}
              format={percent}
              better="more"
              points
              empty={t('Noch keine Bewertungen im Zeitraum')}
            />
            <Figure
              label={t('Frist eingehalten')}
              metric={data.slaMet}
              format={percent}
              better="more"
              points
              empty={t('Keine Tickets mit Frist im Zeitraum')}
            />
          </dl>
          <p className="-mt-4 text-xs text-faint">
            {t('Bei Zeiten steht der Median: Die Hälfte ging schneller. Verglichen wird mit dem gleich langen Zeitraum davor.')}
          </p>

          <Block
            title={mode === 'flow' ? t('Neu und gelöst') : t('Offener Bestand')}
            action={
              <Segmented
                label={t('Verlauf')}
                value={mode}
                onChange={setMode}
                options={[
                  { value: 'flow', label: t('Neu und gelöst') },
                  { value: 'backlog', label: t('Bestand') },
                ]}
              />
            }
          >
            <Trend series={data.series} mode={mode} />
          </Block>

          <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
            <Block title={t('Gerade offen')} hint={number(data.backlog.total)}>
              <Bars
                empty={t('Alles erledigt.')}
                rows={[
                  ...(['new', 'open', 'pending', 'hold'] as const).map((status) => ({
                    key: status,
                    value: data.backlog[status],
                    label: (
                      <>
                        <StatusIcon status={status} />
                        {{ new: t('Neu'), open: t('Offen'), pending: t('Wartend'), hold: t('Angehalten') }[status]}
                      </>
                    ),
                    wrap: (content: ReactNode) => (
                      <Link to="/tickets" search={{ view: 'all', status }} className="-mx-2 flex rounded-md px-2 hover:bg-hover">
                        {content}
                      </Link>
                    ),
                  })),
                  {
                    key: 'unassigned',
                    value: data.backlog.unassigned,
                    label: (
                      <>
                        <UserRound className="size-4 text-dim" />
                        {t('Davon ohne Person')}
                      </>
                    ),
                    wrap: (content: ReactNode) => (
                      <Link to="/tickets" search={{ view: 'unassigned' }} className="-mx-2 flex rounded-md px-2 hover:bg-hover">
                        {content}
                      </Link>
                    ),
                  },
                ]}
              />
            </Block>
            <Block title={t('So schnell kam die erste Antwort')}>
              <Bars
                empty={t('Noch keine Antworten im Zeitraum.')}
                rows={data.responseBuckets.map((bucket) => ({ key: bucket.label, label: bucket.label, value: bucket.count }))}
              />
            </Block>
          </div>

          <Block title={t('Wann Kunden schreiben')}>
            <Heatmap data={data.heatmap} />
          </Block>

          <Block title={t('Team')} {...(data.minutes.value ? { hint: t('{time} erfasst', { time: workTime(data.minutes.value) }) } : {})}>
            <Agents agents={data.agents} />
          </Block>

          <div className="grid grid-cols-1 gap-10 lg:grid-cols-3">
            <Block title={t('Postfächer')}>
              <Bars
                empty={t('Keine Tickets im Zeitraum.')}
                rows={data.mailboxes.map((entry) => ({
                  key: String(entry.id),
                  label: entry.name,
                  value: entry.count,
                  wrap: (content) => (
                    <Link
                      to="/tickets"
                      search={{ view: 'all', mailbox: String(entry.id) }}
                      className="-mx-2 flex rounded-md px-2 hover:bg-hover"
                    >
                      {content}
                    </Link>
                  ),
                }))}
              />
            </Block>
            <Block title={t('Tags')}>
              <Bars
                empty={t('Noch keine Tags vergeben.')}
                rows={data.tags.slice(0, 8).map((tag) => ({
                  key: String(tag.id),
                  value: tag.count,
                  label: (
                    <>
                      <TagDot color={tag.color} />
                      <span className="truncate">{tag.name}</span>
                    </>
                  ),
                  wrap: (content) => (
                    <Link to="/tickets" search={{ view: 'all', tag: String(tag.id) }} className="-mx-2 flex rounded-md px-2 hover:bg-hover">
                      {content}
                    </Link>
                  ),
                }))}
              />
            </Block>
            <Block title={t('Priorität')}>
              <Bars
                empty={t('Keine Tickets im Zeitraum.')}
                rows={data.priorities.map((entry) => ({
                  key: entry.priority,
                  value: entry.count,
                  label: (
                    <>
                      <PriorityIcon priority={entry.priority} />
                      {PRIORITY_LABELS[entry.priority]}
                    </>
                  ),
                  wrap: (content) => (
                    <Link
                      to="/tickets"
                      search={{ view: 'all', priority: entry.priority }}
                      className="-mx-2 flex rounded-md px-2 hover:bg-hover"
                    >
                      {content}
                    </Link>
                  ),
                }))}
              />
            </Block>
          </div>

          <Block title={t('Letzte Bewertungen')}>
            {data.surveys.length ? (
              <ul>
                {data.surveys.slice(0, 8).map((entry) => (
                  <li key={entry.ticketId} className="border-b first:border-t">
                    <Link
                      to="/tickets/$id"
                      params={{ id: String(entry.ticketId) }}
                      search={{}}
                      className="-mx-2 flex items-start gap-3 rounded-md px-2 py-3 hover:bg-hover"
                    >
                      <span
                        className={cn('mt-0.5 [&_svg]:size-4', entry.score === 'good' ? 'text-green' : 'text-red')}
                        role="img"
                        aria-label={entry.score === 'good' ? t('Gut') : t('Nicht gut')}
                      >
                        {entry.score === 'good' ? <ThumbsUp /> : <ThumbsDown />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-pretty">
                          {entry.comment ? (
                            t('„{comment}“', { comment: entry.comment })
                          ) : (
                            <span className="text-dim">{t('Ohne Kommentar')}</span>
                          )}
                        </span>
                        <span className="block truncate text-xs text-faint">
                          {t('{contact} zu „{subject}“', { contact: entry.contact, subject: entry.subject })}
                        </span>
                      </span>
                      <Time value={entry.at} className="text-xs text-faint" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-4 text-sm text-dim">
                {t('Noch keine Bewertungen. Die Umfrage schaltest du in den Einstellungen unter Zufriedenheit ein.')}
              </p>
            )}
          </Block>
        </div>
      )}
    </Page>
  )
}

const ReportSkeleton = () => (
  <div aria-hidden="true" className="flex flex-col gap-10">
    <div className="grid grid-cols-2 gap-6 border-y py-5 lg:grid-cols-6">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex flex-col gap-2.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
    <Skeleton className="h-60 w-full" />
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-2">
      <Skeleton className="h-44 w-full" />
      <Skeleton className="h-44 w-full" />
    </div>
  </div>
)
