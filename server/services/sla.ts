import { ACTIVE_STATUSES, isDone, PRIORITIES, type Status } from '../../shared/domain.ts'
import { addWorkingMinutes, workingMinutesBetween, type BusinessHours } from '../../shared/hours.ts'
import { labels, t } from '../../shared/text.ts'
import type { SlaPolicy, SlaTargets } from '../../shared/types.ts'
import { db, marks, parseJson } from '../db/index.ts'
import type { SlaRow, TicketRow } from '../db/rows.ts'
import { notFound } from '../lib/http.ts'
import { SYSTEM } from './actor.ts'
import { addEvent } from './events.ts'
import { notify } from './notifications.ts'
import { runRules } from './rules.ts'
import { getSettings } from './settings.ts'
import { getTicket, touch } from './tickets.ts'
import { fireWebhooks } from './webhooks.ts'

export type SlaInput = Omit<SlaPolicy, 'id'>

interface Phase {
  from: number
  to: number | null
}

const NO_TARGETS: SlaTargets = { reply: null, next: null, solve: null }
const NO_DEADLINES = { sla_id: null, reply_due: null, solve_due: null, solve_left: null }
const RELEVANT = ['status', 'priority', 'spam', 'contact_id', 'mailbox_id'] as const
const MISSED = labels({ reply: 'Antwortfrist verpasst', solve: 'Lösungsfrist verpasst' })

const isRunning = (status: Status) => status === 'new' || status === 'open'
const isExempt = (ticket: TicketRow) => Boolean(ticket.imported || ticket.spam) || ticket.channel === 'agent'

export const adminIds = () =>
  db.all<{ id: number }>("SELECT id FROM users WHERE role IN ('owner', 'admin') AND disabled = 0").map((user) => user.id)

function responsible(assigneeId: number | null) {
  const active = assigneeId && db.value<number>('SELECT id FROM users WHERE id = ? AND disabled = 0', assigneeId)
  return active ? [active] : adminIds()
}

function store(ticket: TicketRow, next: Partial<TicketRow>) {
  const changed = Object.entries(next).filter(([key, value]) => ticket[key as keyof TicketRow] !== value)
  if (changed.length) db.update('tickets', ticket.id, Object.fromEntries(changed))
}

function policyFor(ticket: TicketRow) {
  const organization = db.value<number | null>('SELECT organization_id FROM contacts WHERE id = ?', ticket.contact_id)
  const covers = (ids: number[], id: number | null | undefined) => !ids.length || (id != null && ids.includes(id))
  return listPolicies().find(
    (policy) => policy.enabled && covers(policy.mailboxIds, ticket.mailbox_id) && covers(policy.organizationIds, organization),
  )
}

function activePhases(ticket: TicketRow) {
  const phases: Phase[] = [{ from: ticket.created_at, to: null }]
  const enter = (status: Status, at: number) => {
    const last = phases.at(-1)!
    if (isRunning(status) && last.to !== null) phases.push({ from: at, to: null })
    if (!isRunning(status) && last.to === null) last.to = at
  }
  const changes = db.all<{ status: Status; at: number }>(
    `SELECT json_extract(data, '$.to') AS status, created_at AS at
     FROM events WHERE ticket_id = ? AND type = 'status' ORDER BY created_at, id`,
    ticket.id,
  )
  for (const { status, at } of changes) enter(status, at)
  enter(ticket.status, Date.now())
  return phases
}

function replyDeadline(ticket: TicketRow, phases: Phase[], target: SlaTargets, hours: BusinessHours) {
  const minutes = ticket.first_response_at === null ? target.reply : (target.next ?? target.reply)
  const waiting = ticket.message_count ? ticket.waiting_since : ticket.created_at
  if (minutes === null || waiting === null || phases.at(-1)!.to !== null) return null
  const parked = phases.at(-2)?.to ?? null
  const renewed =
    parked === null
      ? null
      : db.value<number | null>(
          `SELECT MIN(created_at) FROM messages
           WHERE ticket_id = ? AND type = 'inbound' AND automatic = 0 AND created_at > ?`,
          ticket.id,
          parked,
        )
  return addWorkingMinutes(Math.max(waiting, renewed ?? 0), minutes, hours)
}

function solveClock(phases: Phase[], minutes: number | null, hours: BusinessHours) {
  if (minutes === null) return { solve_due: null, solve_left: null }
  const paused = phases.at(-1)!.to !== null
  let left = minutes
  for (const { from, to } of phases) {
    const due = addWorkingMinutes(from, left, hours)
    if (to === null || due <= to) return paused ? { solve_due: null, solve_left: 0 } : { solve_due: due, solve_left: null }
    left = Math.max(1, left - workingMinutesBetween(from, to, hours))
  }
  return { solve_due: null, solve_left: left }
}

function refresh(ticket: TicketRow) {
  const policy = isExempt(ticket) ? undefined : policyFor(ticket)
  const target = policy?.targets[ticket.priority] ?? NO_TARGETS
  if (!policy || Object.values(target).every((minutes) => minutes === null)) return store(ticket, NO_DEADLINES)
  const { hours } = getSettings()
  const phases = activePhases(ticket)
  const due = replyDeadline(ticket, phases, target, hours)
  const clock = solveClock(phases, target.solve, hours)
  const late = due === null && ticket.reply_due !== null && ticket.reply_due < Date.now()
  store(ticket, {
    ...clock,
    sla_id: policy.id,
    reply_due: due,
    reply_breached: late ? 1 : ticket.reply_breached,
    solve_breached: clock.solve_left === 0 ? 1 : ticket.solve_breached,
  })
}

function refreshOpen(ticketId: number) {
  const ticket = getTicket(ticketId)
  if (ticket && !isDone(ticket.status)) refresh(ticket)
}

export function slaOnCreate(ticketId: number): void {
  refreshOpen(ticketId)
}

export function slaOnInbound(ticketId: number): void {
  refreshOpen(ticketId)
}

export function slaOnUpdate(before: TicketRow, after: TicketRow): void {
  if (isDone(before.status) && isDone(after.status)) return
  if (RELEVANT.some((key) => before[key] !== after[key])) refresh(after)
}

export function slaOnReply(ticketId: number): void {
  const ticket = getTicket(ticketId)
  if (!ticket || ticket.reply_due === null) return
  store(ticket, { reply_due: null, reply_breached: ticket.reply_due < Date.now() ? 1 : ticket.reply_breached })
}

function alertTeam(ticket: TicketRow, now: number) {
  const missed: { kind: keyof typeof MISSED; due: number }[] = []
  const { reply_due: reply, solve_due: solve } = ticket
  if (reply !== null && reply <= now && reply > ticket.alerted_due) missed.push({ kind: 'reply', due: reply })
  if (solve !== null && solve <= now && !ticket.solve_breached) missed.push({ kind: 'solve', due: solve })
  for (const { kind, due } of missed) {
    store(ticket, kind === 'reply' ? { reply_breached: 1, alerted_due: due } : { solve_breached: 1 })
    addEvent(ticket.id, 'sla', SYSTEM, { kind, due })
    notify(responsible(ticket.assignee_id), () => ({
      type: 'sla',
      title: MISSED[kind],
      body: `#${ticket.id} ${ticket.subject}`,
      ticketId: ticket.id,
    }))
    fireWebhooks('sla.breached', ticket.id, { kind, due })
  }
  runRules('sla.breached', ticket.id)
  touch(ticket.id)
}

export function checkDeadlines(): void {
  const now = Date.now()
  const late = db.all<TicketRow>(
    `SELECT * FROM tickets
     WHERE ((reply_due <= ? AND reply_due > alerted_due) OR (solve_due <= ? AND solve_breached = 0))
       AND spam = 0 AND deleted_at IS NULL AND merged_into IS NULL`,
    now,
    now,
  )
  for (const ticket of late) {
    try {
      db.tx(() => alertTeam(ticket, now))
    } catch (error) {
      console.error(`Frist von Ticket #${ticket.id} konnte nicht gemeldet werden:`, error)
    }
  }
}

function toPolicy(row: SlaRow): SlaPolicy {
  const targets = parseJson<Partial<SlaPolicy['targets']>>(row.targets, {})
  return {
    id: row.id,
    name: row.name,
    enabled: Boolean(row.enabled),
    mailboxIds: parseJson<number[]>(row.mailbox_ids, []),
    organizationIds: parseJson<number[]>(row.organization_ids, []),
    targets: Object.fromEntries(PRIORITIES.map((priority) => [priority, { ...NO_TARGETS, ...targets[priority] }])) as SlaPolicy['targets'],
  }
}

export function listPolicies(): SlaPolicy[] {
  return db.all<SlaRow>('SELECT * FROM sla_policies ORDER BY position, id').map(toPolicy)
}

function policyById(id: number) {
  const row = db.get<SlaRow>('SELECT * FROM sla_policies WHERE id = ?', id)
  if (!row) throw notFound(t('Die Richtlinie'))
  return toPolicy(row)
}

function specificFirst() {
  const rank = (policy: SlaPolicy) => (policy.organizationIds.length ? 0 : 2) + (policy.mailboxIds.length ? 0 : 1)
  const sorted = listPolicies().sort((left, right) => rank(left) - rank(right))
  sorted.forEach((policy, position) => db.update('sla_policies', policy.id, { position }))
}

const ticketsUnder = (policyId: number) =>
  db.all<TicketRow>(
    `SELECT * FROM tickets WHERE sla_id = ? AND status IN (${marks(ACTIVE_STATUSES)}) AND merged_into IS NULL`,
    policyId,
    ...ACTIVE_STATUSES,
  )

export function savePolicy(id: number | null, input: SlaInput): SlaPolicy {
  if (id !== null) policyById(id)
  return db.tx(() => {
    const row = {
      name: input.name,
      enabled: input.enabled,
      mailbox_ids: input.mailboxIds,
      organization_ids: input.organizationIds,
      targets: input.targets,
    }
    const last = { position: db.value<number>('SELECT COUNT(*) FROM sla_policies') }
    const saved = id ?? db.insert('sla_policies', { ...row, ...last })
    if (id !== null) db.update('sla_policies', id, row)
    specificFirst()
    const policy = policyById(saved)
    if (!policy.enabled) ticketsUnder(saved).forEach(refresh)
    return policy
  })
}

export function removePolicy(id: number): void {
  policyById(id)
  db.tx(() => {
    const affected = ticketsUnder(id)
    db.run('DELETE FROM sla_policies WHERE id = ?', id)
    affected.forEach(refresh)
  })
}
