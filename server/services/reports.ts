import { ACTIVE_STATUSES, PRIORITIES, PRIORITY_LABELS, type Channel, type Priority, type Status } from '../../shared/domain.ts'
import { zonedParts } from '../../shared/hours.ts'
import { msg, t } from '../../shared/text.ts'
import type { Metric, Report } from '../../shared/types.ts'
import { db, type Input } from '../db/index.ts'
import { csv, type Cell } from '../lib/csv.ts'
import { getSettings } from './settings.ts'

export interface ReportOptions {
  from: number
  to: number
  mailbox?: number
  assignee?: number
  team?: number
}

interface Period {
  from: number
  to: number
}

interface Fact {
  priority: Priority
  channel: Channel
  mailbox_id: number | null
  assignee_id: number | null
  created_at: number
  solved_at: number | null
  solved_by: number | null
  first_response_at: number | null
  reply_count: number
  imported: number
  sla_id: number | null
  breached: number
  survey_score: 'good' | 'bad' | null
  survey_at: number | null
}

interface Scope {
  sql: string
  params: Input[]
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const SLOT = 15 * MINUTE
const TOP_TAGS = 12
const LATEST_SURVEYS = 50
const ACTIVE = `t.status IN (${ACTIVE_STATUSES.map((status) => `'${status}'`).join(', ')})`
const ANSWER = `m.type = 'outbound' AND m.automatic = 0 AND m.state NOT IN ('failed', 'bounced')`
const BUCKETS = [
  { label: msg('Unter 1 Std.'), limit: 60 },
  { label: msg('1 bis 4 Std.'), limit: 240 },
  { label: msg('4 bis 8 Std.'), limit: 480 },
  { label: msg('8 bis 24 Std.'), limit: 1440 },
  { label: msg('1 bis 3 Tage'), limit: 4320 },
  { label: msg('Über 3 Tage'), limit: Infinity },
]

const within = (time: number | null, { from, to }: Period) => time !== null && time >= from && time < to
const minutes = (from: number, to: number) => Math.max(0, (to - from) / MINUTE)

function median(values: number[]) {
  const sorted = values.toSorted((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  if (!sorted.length) return null
  return Math.round(sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2)
}

const share = <T>(list: T[], test: (entry: T) => boolean) => (list.length ? list.filter(test).length / list.length : null)

function localClock(timezone: string) {
  const offsets = new Map<number, number>()
  return (time: number) => {
    const slot = Math.floor(time / SLOT)
    let offset = offsets.get(slot)
    if (offset === undefined) {
      const { year, month, day, hour, minute } = zonedParts(slot * SLOT, timezone)
      offset = Date.UTC(year, month - 1, day, hour, minute) - slot * SLOT
      offsets.set(slot, offset)
    }
    return time + offset
  }
}

function scopeOf({ mailbox, assignee, team }: ReportOptions): Scope {
  const filters: [string, number | undefined][] = [
    ['t.mailbox_id = ?', mailbox],
    ['t.assignee_id = ?', assignee],
    ['t.team_id = ?', team],
  ]
  const used = filters.filter(([, value]) => value !== undefined)
  return {
    sql: ['t.merged_into IS NULL', 't.deleted_at IS NULL', 't.spam = 0', ...used.map(([sql]) => sql)].join(' AND '),
    params: used.map(([, value]) => value),
  }
}

const loadFacts = ({ sql, params }: Scope, since: number) =>
  db.all<Fact>(
    `SELECT t.priority, t.channel, t.mailbox_id, t.assignee_id, t.created_at, t.solved_at, t.solved_by, t.first_response_at,
       t.reply_count, t.imported, t.sla_id, (t.reply_breached OR t.solve_breached) AS breached, t.survey_score, t.survey_at
     FROM tickets t
     WHERE ${sql} AND (t.created_at >= ? OR t.solved_at >= ? OR t.first_response_at >= ? OR t.survey_at >= ?)`,
    ...params,
    since,
    since,
    since,
    since,
  )

function countReplies({ sql, params }: Scope, { from, to }: Period) {
  const rows = db.all<{ user: number | null; count: number }>(
    `SELECT m.user_id AS user, COUNT(*) AS count FROM messages m JOIN tickets t ON t.id = m.ticket_id
     WHERE ${sql} AND ${ANSWER} AND m.created_at >= ? AND m.created_at < ? GROUP BY m.user_id`,
    ...params,
    from,
    to,
  )
  return { byUser: new Map(rows.map((row) => [row.user, row.count])), total: rows.reduce((sum, row) => sum + row.count, 0) }
}

function sumTime({ sql, params }: Scope, { from, to }: Period) {
  const rows = db.all<{ user: number | null; minutes: number }>(
    `SELECT e.user_id AS user, SUM(e.minutes) AS minutes FROM time_entries e JOIN tickets t ON t.id = e.ticket_id
     WHERE ${sql} AND e.created_at >= ? AND e.created_at < ? GROUP BY e.user_id`,
    ...params,
    from,
    to,
  )
  return { byUser: new Map(rows.map((row) => [row.user, row.minutes])), total: rows.reduce((sum, row) => sum + row.minutes, 0) }
}

const isAnswered = (period: Period) => (fact: Fact) => !fact.imported && fact.channel !== 'agent' && within(fact.first_response_at, period)
const isRated = (period: Period) => (fact: Fact) => fact.survey_score !== null && within(fact.survey_at, period)
const responseTime = (fact: Fact) => minutes(fact.created_at, fact.first_response_at!)
const isGood = (fact: Fact) => fact.survey_score === 'good'

function measure(facts: Fact[], period: Period, replies: number) {
  const created = facts.filter((fact) => within(fact.created_at, period))
  const solved = facts.filter((fact) => within(fact.solved_at, period))
  const own = solved.filter((fact) => !fact.imported)
  const judged = created.filter(
    (fact) => fact.sla_id !== null && (fact.breached || fact.first_response_at !== null || fact.solved_at !== null),
  )
  return {
    created: created.length,
    solved: solved.length,
    firstResponse: median(facts.filter(isAnswered(period)).map(responseTime)),
    resolution: median(own.map((fact) => minutes(fact.created_at, fact.solved_at!))),
    replies,
    satisfaction: share(facts.filter(isRated(period)), isGood),
    slaMet: share(judged, (fact) => !fact.breached),
    oneTouch: share(
      own.filter((fact) => fact.reply_count > 0),
      (fact) => fact.reply_count === 1,
    ),
  }
}

function countBacklog({ sql, params }: Scope): Report['backlog'] {
  const rows = db.all<{ status: Status; free: number; count: number }>(
    `SELECT t.status, t.assignee_id IS NULL AS free, COUNT(*) AS count FROM tickets t
     WHERE ${sql} AND ${ACTIVE} GROUP BY t.status, free`,
    ...params,
  )
  const sum = (test: (row: (typeof rows)[number]) => boolean) => rows.filter(test).reduce((total, row) => total + row.count, 0)
  return {
    total: sum(() => true),
    new: sum((row) => row.status === 'new'),
    open: sum((row) => row.status === 'open'),
    pending: sum((row) => row.status === 'pending'),
    hold: sum((row) => row.status === 'hold'),
    unassigned: sum((row) => row.free === 1 && (row.status === 'new' || row.status === 'open')),
  }
}

function buildSeries(facts: Fact[], { from, to }: Period, backlog: number, local: (time: number) => number) {
  const dayOf = (time: number) => Math.floor(local(time) / DAY)
  const created = new Map<number, number>()
  const solved = new Map<number, number>()
  const add = (days: Map<number, number>, time: number | null) => {
    if (time !== null && time >= from - DAY) days.set(dayOf(time), (days.get(dayOf(time)) ?? 0) + 1)
  }
  for (const fact of facts) {
    add(created, fact.created_at)
    add(solved, fact.solved_at)
  }
  const now = Date.now()
  const last = dayOf(Math.min(to - 1, now))
  const series: Report['series'] = []
  let left = backlog
  for (let day = dayOf(now); day >= dayOf(from); day--) {
    const entry = { created: created.get(day) ?? 0, solved: solved.get(day) ?? 0 }
    if (day <= last) series.push({ date: new Date(day * DAY).toISOString().slice(0, 10), ...entry, backlog: Math.max(0, left) })
    left += entry.solved - entry.created
  }
  return series.reverse()
}

function buildHeatmap({ sql, params }: Scope, { from, to }: Period, local: (time: number) => number) {
  const heatmap = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0))
  const rows = db.all<{ slot: number; count: number }>(
    `SELECT m.created_at / ${SLOT} AS slot, COUNT(*) AS count FROM messages m JOIN tickets t ON t.id = m.ticket_id
     WHERE ${sql} AND m.type = 'inbound' AND m.created_at >= ? AND m.created_at < ? GROUP BY slot`,
    ...params,
    from,
    to,
  )
  for (const { slot, count } of rows) {
    const time = local(slot * SLOT)
    const weekday = (Math.floor(time / DAY) + 3) % 7
    heatmap[weekday]![Math.floor((time % DAY) / HOUR)]! += count
  }
  return heatmap
}

function buildAgents(
  facts: Fact[],
  period: Period,
  replies: Map<number | null, number>,
  time: Map<number | null, number>,
): Report['agents'] {
  const users = db.all<{ id: number; name: string; disabled: number }>('SELECT id, name, disabled FROM users')
  return users
    .map(({ id, name, disabled }) => {
      const own = facts.filter((fact) => fact.assignee_id === id)
      const agent = {
        id,
        name,
        assigned: own.filter((fact) => within(fact.created_at, period)).length,
        solved: facts.filter((fact) => within(fact.solved_at, period) && (fact.solved_by ?? fact.assignee_id) === id).length,
        replies: replies.get(id) ?? 0,
        minutes: time.get(id) ?? 0,
        firstResponse: median(own.filter(isAnswered(period)).map(responseTime)),
        satisfaction: share(own.filter(isRated(period)), isGood),
      }
      return { agent, visible: !disabled || agent.assigned + agent.solved + agent.replies + agent.minutes > 0 }
    })
    .filter(({ visible }) => visible)
    .map(({ agent }) => agent)
    .sort((left, right) => right.solved - left.solved || right.replies - left.replies || left.name.localeCompare(right.name))
}

export function buildReport(options: ReportOptions): Report {
  const { from, to } = options
  const period = { from, to }
  const previous = { from: from - (to - from), to: from }
  const scope = scopeOf(options)
  const facts = loadFacts(scope, previous.from)
  const local = localClock(getSettings().hours.timezone)
  const replies = countReplies(scope, period)
  const time = sumTime(scope, period)
  const current = measure(facts, period, replies.total)
  const before = measure(facts, previous, countReplies(scope, previous).total)
  const metric = (key: keyof typeof current): Metric => ({ value: current[key], previous: before[key] })
  const created = facts.filter((fact) => within(fact.created_at, period))
  const times = facts.filter(isAnswered(period)).map(responseTime)
  const backlog = countBacklog(scope)
  const mailboxes = db.all<{ id: number; name: string }>('SELECT id, name FROM mailboxes ORDER BY name COLLATE NOCASE')
  return {
    from,
    to,
    created: metric('created'),
    solved: metric('solved'),
    firstResponse: metric('firstResponse'),
    resolution: metric('resolution'),
    replies: metric('replies'),
    minutes: { value: time.total, previous: sumTime(scope, previous).total },
    satisfaction: metric('satisfaction'),
    slaMet: metric('slaMet'),
    oneTouch: metric('oneTouch'),
    backlog,
    series: buildSeries(facts, period, backlog.total, local),
    heatmap: buildHeatmap(scope, period, local),
    responseBuckets: BUCKETS.map(({ label, limit }, index) => ({
      label: t(label),
      count: times.filter((time) => time < limit && time >= (BUCKETS[index - 1]?.limit ?? 0)).length,
    })),
    agents: buildAgents(facts, period, replies.byUser, time.byUser),
    mailboxes: mailboxes.map(({ id, name }) => ({
      id,
      name,
      count: created.filter((fact) => fact.mailbox_id === id).length,
    })),
    tags: db
      .all<Report['tags'][number]>(
        `SELECT g.id, g.name, g.color, COUNT(*) AS count
         FROM tickets t JOIN ticket_tags k ON k.ticket_id = t.id JOIN tags g ON g.id = k.tag_id
         WHERE ${scope.sql} AND t.created_at >= ? AND t.created_at < ?
         GROUP BY g.id ORDER BY count DESC, g.name LIMIT ?`,
        ...scope.params,
        from,
        to,
        TOP_TAGS,
      )
      .map((tag) => ({ ...tag })),
    priorities: PRIORITIES.map((priority) => ({
      priority,
      count: created.filter((fact) => fact.priority === priority).length,
    })),
    surveys: db
      .all<Report['surveys'][number]>(
        `SELECT t.id AS ticketId, t.subject, c.name AS contact, t.survey_score AS score, t.survey_comment AS comment, t.survey_at AS at
         FROM tickets t JOIN contacts c ON c.id = t.contact_id
         WHERE ${scope.sql} AND t.survey_score IS NOT NULL AND t.survey_at >= ? AND t.survey_at < ?
         ORDER BY t.survey_at DESC LIMIT ?`,
        ...scope.params,
        from,
        to,
        LATEST_SURVEYS,
      )
      .map((survey) => ({ ...survey })),
  }
}

export function reportCsv(options: ReportOptions): string {
  const report = buildReport(options)
  const percent = (value: number | null) => (value === null ? null : `${Math.round(value * 100)} %`)
  const row = (label: string, { value, previous }: Metric, format = (entry: number | null): Cell => entry): Cell[] => [
    label,
    format(value),
    format(previous),
  ]
  return csv([
    [t('Kennzahl'), t('Zeitraum'), t('Zeitraum davor')],
    row(t('Neue Tickets'), report.created),
    row(t('Gelöste Tickets'), report.solved),
    row(t('Erste Antwort, Median in Minuten'), report.firstResponse),
    row(t('Lösungszeit, Median in Minuten'), report.resolution),
    row(t('Antworten|Anzahl'), report.replies),
    row(t('Erfasste Zeit in Minuten'), report.minutes),
    row(t('Zufriedenheit'), report.satisfaction, percent),
    row(t('Fristen eingehalten'), report.slaMet, percent),
    row(t('Mit einer Antwort gelöst'), report.oneTouch, percent),
    [],
    [t('Datum'), t('Neu'), t('Gelöst'), t('Bestand')],
    ...report.series.map((day) => [day.date.split('-').reverse().join('.'), day.created, day.solved, day.backlog]),
    [],
    [
      t('Person'),
      t('Zugewiesen'),
      t('Gelöst'),
      t('Antworten|Anzahl'),
      t('Erfasste Zeit in Minuten'),
      t('Erste Antwort, Median in Minuten'),
      t('Zufriedenheit'),
    ],
    ...report.agents.map((agent) => [
      agent.name,
      agent.assigned,
      agent.solved,
      agent.replies,
      agent.minutes,
      agent.firstResponse,
      percent(agent.satisfaction),
    ]),
    [],
    [t('Priorität'), t('Neue Tickets')],
    ...report.priorities.map(({ priority, count }) => [PRIORITY_LABELS[priority], count]),
    [],
    [t('Postfach'), t('Neue Tickets')],
    ...report.mailboxes.map(({ name, count }) => [name, count]),
    [],
    [t('Tag'), t('Neue Tickets')],
    ...report.tags.map(({ name, count }) => [name, count]),
  ])
}
