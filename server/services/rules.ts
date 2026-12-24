import { isDone, type Priority, type Status, type TicketType } from '../../shared/domain.ts'
import { ruleField, type RuleAction, type RuleCondition, type RuleEvent, type RuleOp } from '../../shared/rules.ts'
import { t } from '../../shared/text.ts'
import type { Rule } from '../../shared/types.ts'
import { db, parseJson, type Input } from '../db/index.ts'
import type { ContactRow, MessageRow, RuleRow, TicketRow } from '../db/rows.ts'
import { HttpError, notFound } from '../lib/http.ts'
import type { Actor } from './actor.ts'
import { addEvent, atomic } from './events.ts'
import { addNote, mayWriteTo, sendAutomatic } from './messages.ts'
import { notify } from './notifications.ts'
import { adminIds } from './sla.ts'
import { getTicket, touch, updateTickets, type TicketPatch } from './tickets.ts'

export type RuleInput = Omit<Rule, 'id' | 'runs' | 'lastRunAt'>

export interface RuleContext {
  messageId?: number
  automatic?: boolean
}

interface Facts {
  ticket: TicketRow
  now: number
  contact: () => ContactRow
  message: () => MessageRow | undefined
  senders: () => string[]
  tags: () => number[]
  automatic: () => boolean
}

const HOUR = 3_600_000
const MAX_DEPTH = 3
const TIMED_BATCH = 200
const PREVIEW_SCOPE = 2000
const PREVIEW_SAMPLE = 5
const RECENT_EVENTS = 20_000

const PICKS = {
  status: 'status',
  priority: 'priority',
  type: 'type',
  channel: 'channel',
  mailbox: 'mailbox_id',
  assignee: 'assignee_id',
  team: 'team_id',
} as const

const CLOCKS = {
  hoursSinceCreated: 'created_at',
  hoursSinceActivity: 'last_message_at',
  hoursSinceSolved: 'solved_at',
  hoursWaiting: 'waiting_since',
} as const

const RECURRING: RuleEvent[] = ['ticket.updated', 'message.received', 'message.sent']
const VISIBLE = 't.spam = 0 AND t.deleted_at IS NULL AND t.merged_into IS NULL'
const TIMED = `${VISIBLE} AND t.imported = 0 AND t.status IN ('new', 'open', 'pending', 'hold', 'solved')`

let depth = 0

const isPick = (field: string): field is keyof typeof PICKS => field in PICKS
const isClock = (field: string): field is keyof typeof CLOCKS => field in CLOCKS

function lazy<T>(load: () => T) {
  let loaded: { value: T } | null = null
  return () => (loaded ??= { value: load() }).value
}

function gather(ticket: TicketRow, context: RuleContext, now: number): Facts {
  const contact = lazy(() => db.get<ContactRow>('SELECT * FROM contacts WHERE id = ?', ticket.contact_id)!)
  const message = lazy(() =>
    context.messageId === undefined
      ? db.get<MessageRow>(
          `SELECT * FROM messages WHERE ticket_id = ? AND type <> 'note'
           ORDER BY type = 'inbound' DESC, created_at DESC, id DESC LIMIT 1`,
          ticket.id,
        )
      : db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', context.messageId),
  )
  return {
    ticket,
    now,
    contact,
    message,
    senders: () => [contact().email, ...(message()?.type === 'inbound' ? [message()!.from_email] : [])],
    tags: lazy(() => db.all<{ id: number }>('SELECT tag_id AS id FROM ticket_tags WHERE ticket_id = ?', ticket.id).map((tag) => tag.id)),
    automatic: () => context.automatic ?? Boolean(message()?.automatic),
  }
}

const fold = (value: unknown) =>
  String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()

function textHolds(actual: string, op: RuleOp, value: RuleCondition['value']) {
  const text = fold(actual)
  const term = fold(value)
  if (!term) return op === 'is' && !text
  if (op === 'is') return text === term
  if (op === 'not') return text !== term
  if (op === 'contains') return text.includes(term)
  if (op === 'excludes') return !text.includes(term)
  if (op === 'starts') return text.startsWith(term)
  return op === 'ends' && text.endsWith(term)
}

const same = (actual: string | number | null, value: RuleCondition['value']) =>
  actual === null || value === null ? actual === value : String(actual) === String(value)

const isYes = (value: RuleCondition['value']) => value === true || value === 1 || value === 'true'

function holds({ field, op, value }: RuleCondition, facts: Facts): boolean {
  const { ticket } = facts
  if (isPick(field)) return same(ticket[PICKS[field]], value) === (op === 'is')
  if (isClock(field)) {
    const since = ticket[CLOCKS[field]]
    if (since === null || (field === 'hoursWaiting' && isDone(ticket.status))) return false
    const hours = (facts.now - since) / HOUR
    return op === 'over' ? hours >= Number(value) : hours <= Number(value)
  }
  switch (field) {
    case 'subject':
      return textHolds(ticket.subject, op, value)
    case 'body':
      return textHolds(facts.message()?.text ?? '', op, value)
    case 'email': {
      const check = (sender: string) => textHolds(sender, op, value)
      return op === 'not' || op === 'excludes' ? facts.senders().every(check) : facts.senders().some(check)
    }
    case 'tag':
      return (value === null ? !facts.tags().length : facts.tags().includes(Number(value))) === (op === 'is')
    case 'organization':
      return same(facts.contact().organization_id, value) === (op === 'is')
    case 'attachments':
      return ticket.attachment_count > 0 === isYes(value)
    case 'automatic':
      return facts.automatic() === isYes(value)
  }
}

function matches(rule: RuleInput, facts: Facts) {
  const check = (condition: RuleCondition) => holds(condition, facts)
  if (!rule.conditions.length) return true
  return rule.match === 'any' ? rule.conditions.some(check) : rule.conditions.every(check)
}

const isKnown = (table: 'teams' | 'tags', id: number) => db.value(`SELECT id FROM ${table} WHERE id = ?`, id) !== undefined

const isMember = (id: number) => db.value('SELECT id FROM users WHERE id = ? AND disabled = 0', id) !== undefined

function available(teamId: number | null) {
  const users = db.all<{ id: number }>(
    `SELECT id FROM users WHERE disabled = 0 AND away = 0 AND password IS NOT NULL
       AND (? IS NULL OR id IN (SELECT user_id FROM team_members WHERE team_id = ?))
     ORDER BY id`,
    teamId,
    teamId,
  )
  return users.map((user) => user.id)
}

function nextInLine(teamId: number | null) {
  const rows = db.all<{ id: number; turn: number }>(
    `SELECT json_extract(data, '$.to.id') AS id, MAX(id) AS turn FROM events
     WHERE type = 'assignee' AND id > (SELECT COALESCE(MAX(id), 0) - ? FROM events)
     GROUP BY json_extract(data, '$.to.id')`,
    RECENT_EVENTS,
  )
  const turns = new Map(rows.map((row) => [row.id, row.turn]))
  return available(teamId).sort((left, right) => (turns.get(left) ?? 0) - (turns.get(right) ?? 0))[0]
}

function toPatch(rule: Rule, ticket: TicketRow): TicketPatch {
  const patch: TicketPatch = {}
  for (const { type, value } of rule.actions) {
    const id = value === null ? null : Number(value)
    switch (type) {
      case 'status':
        patch.status = value as Status
        break
      case 'priority':
        patch.priority = value as Priority
        break
      case 'type':
        patch.type = value as TicketType | null
        break
      case 'assign':
        if (id === null || isMember(id)) patch.assignee = id
        break
      case 'team':
        if (id === null || isKnown('teams', id)) patch.team = id
        break
      case 'balance': {
        const team = patch.team === undefined ? ticket.team_id : patch.team
        const current = patch.assignee === undefined ? ticket.assignee_id : patch.assignee
        const settled = RECURRING.includes(rule.event) && current !== null && available(team).includes(current)
        const next = settled ? undefined : nextInLine(team)
        if (next !== undefined) patch.assignee = next
        break
      }
      case 'addTag':
        if (id !== null && isKnown('tags', id)) patch.addTags = [...(patch.addTags ?? []), id]
        break
      case 'removeTag':
        if (id !== null) patch.removeTags = [...(patch.removeTags ?? []), id]
        break
      case 'spam':
        patch.spam = true
        break
      case 'trash':
        patch.trashed = true
        break
    }
  }
  return patch
}

const mayReply = (ticket: TicketRow, facts: Facts) => depth <= 1 && !facts.automatic() && mayWriteTo(ticket)

function recipients(value: RuleAction['value'], ticket: TicketRow) {
  if (value === 'admins') return adminIds()
  if (value === 'assignee') return ticket.assignee_id === null ? [] : [ticket.assignee_id]
  return isMember(Number(value)) ? [Number(value)] : []
}

function perform(rule: Rule, action: RuleAction, facts: Facts, actor: Actor) {
  const ticket = getTicket(facts.ticket.id)!
  if (action.type === 'notify') {
    const people = recipients(action.value, ticket)
    notify(people, () => ({ type: 'rule', title: rule.name, body: `#${ticket.id} ${ticket.subject}`, ticketId: ticket.id }))
    return people.length > 0
  }
  if (action.type !== 'reply' && action.type !== 'note') return false
  const html = String(action.value ?? '')
  if (!html || (action.type === 'reply' && !mayReply(ticket, facts))) return false
  if (action.type === 'reply') sendAutomatic(ticket.id, { html })
  else addNote(ticket.id, { html }, actor)
  return true
}

function execute(rule: Rule, facts: Facts) {
  const { id } = facts.ticket
  const actor: Actor = { kind: 'rule', id: rule.id, name: rule.name }
  const attempt = (work: () => boolean) => {
    try {
      return atomic(work)
    } catch (error) {
      console.error(`Regel „${rule.name}“ ist bei Ticket #${id} fehlgeschlagen:`, error)
      return false
    }
  }
  const changed = attempt(() => {
    const patch = toPatch(rule, facts.ticket)
    return Object.keys(patch).length > 0 && updateTickets([id], patch, actor).length > 0
  })
  const done = rule.actions.filter((action) => attempt(() => perform(rule, action, facts, actor)))
  if (!changed && !done.length) return
  addEvent(id, 'rule', actor, { text: rule.name })
  db.run('UPDATE rules SET runs = runs + 1, last_run_at = ? WHERE id = ?', Date.now(), rule.id)
  touch(id)
}

const toRule = (row: RuleRow): Rule => ({
  id: row.id,
  name: row.name,
  enabled: Boolean(row.enabled),
  event: row.event as RuleEvent,
  match: row.match,
  conditions: parseJson<RuleCondition[]>(row.conditions, []),
  actions: parseJson<RuleAction[]>(row.actions, []),
  runs: row.runs,
  lastRunAt: row.last_run_at,
})

const activeRules = (event: RuleEvent) =>
  db.all<RuleRow>('SELECT * FROM rules WHERE enabled = 1 AND event = ? ORDER BY position, id', event).map(toRule)

function guarded(rule: Rule, work: () => void) {
  depth++
  try {
    work()
  } catch (error) {
    console.error(`Regel „${rule.name}“ ist fehlgeschlagen:`, error)
  } finally {
    depth--
  }
}

export function runRules(event: RuleEvent, ticketId: number, context: RuleContext = {}): void {
  if (depth >= MAX_DEPTH) return
  for (const rule of activeRules(event)) {
    guarded(rule, () => {
      const ticket = getTicket(ticketId)
      if (!ticket || ticket.spam || ticket.deleted_at !== null || ticket.merged_into !== null) return
      const facts = gather(ticket, context, Date.now())
      if (matches(rule, facts)) execute(rule, facts)
    })
  }
}

function narrow(rule: RuleInput, now: number) {
  const params: Input[] = []
  const clauses = rule.conditions.map(({ field, op, value }) => {
    if (isPick(field)) {
      params.push(value)
      return `t.${PICKS[field]} ${op === 'is' ? 'IS' : 'IS NOT'} ?`
    }
    if (isClock(field)) {
      params.push(Math.round(now - Number(value) * HOUR))
      return `t.${CLOCKS[field]} ${op === 'over' ? '<=' : '>='} ?`
    }
    return rule.match === 'all' ? '1' : null
  })
  if (!clauses.length || clauses.includes(null)) return { where: '1', params: [] }
  return { where: `(${clauses.join(rule.match === 'all' ? ' AND ' : ' OR ')})`, params }
}

function waitingFor(rule: Rule, now: number) {
  const { where, params } = narrow(rule, now)
  return db.all<TicketRow>(
    `SELECT t.* FROM tickets t LEFT JOIN rule_runs r ON r.rule_id = ? AND r.ticket_id = t.id
     WHERE ${TIMED} AND ${where} AND (
       r.ran_at IS NULL OR t.solved_at > r.ran_at OR EXISTS (
         SELECT 1 FROM messages m
         WHERE m.ticket_id = t.id AND m.created_at > r.ran_at AND m.automatic = 0
           AND (m.type <> 'note' OR m.user_id IS NOT NULL)
       )
     )`,
    rule.id,
    ...params,
  )
}

const markRun = (rule: Rule, ticketId: number) =>
  db.run(
    `INSERT INTO rule_runs (rule_id, ticket_id, ran_at) VALUES (?, ?, ?)
     ON CONFLICT (rule_id, ticket_id) DO UPDATE SET ran_at = excluded.ran_at`,
    rule.id,
    ticketId,
    Date.now(),
  )

export function runTimedRules(): void {
  const now = Date.now()
  for (const rule of activeRules('time')) {
    guarded(rule, () => {
      let runs = 0
      for (const ticket of waitingFor(rule, now)) {
        const facts = gather(ticket, {}, now)
        if (!matches(rule, facts)) continue
        execute(rule, facts)
        markRun(rule, ticket.id)
        if (++runs === TIMED_BATCH) break
      }
    })
  }
}

export function listRules(): Rule[] {
  return db.all<RuleRow>('SELECT * FROM rules ORDER BY position, id').map(toRule)
}

function ruleById(id: number) {
  const row = db.get<RuleRow>('SELECT * FROM rules WHERE id = ?', id)
  if (!row) throw notFound(t('Die Regel'))
  return toRule(row)
}

function requireUsable(rule: RuleInput) {
  const fail = (field: string, message: string) => {
    throw new HttpError(422, message, { [field]: message })
  }
  if (!rule.actions.length) fail('actions', t('Füge mindestens eine Aktion hinzu.'))
  if (rule.event === 'time' && !rule.conditions.length) {
    fail('conditions', t('Zeitgesteuerte Regeln brauchen eine Bedingung, sonst gelten sie für jedes Ticket.'))
  }
  rule.conditions.forEach(({ field, op, value }, index) => {
    const known = ruleField(field)
    if (!known || !(known.ops as readonly RuleOp[]).includes(op)) {
      fail(`conditions.${index}`, t('Diese Bedingung gibt es nicht.'))
    }
    if (known?.kind === 'text' && !fold(value)) fail(`conditions.${index}`, t('Trage den Text ein, nach dem die Regel suchen soll.'))
    if (known?.kind === 'hours' && !(value !== null && Number(value) >= 0)) {
      fail(`conditions.${index}`, t('Trage die Anzahl der Stunden ein.'))
    }
  })
  rule.actions.forEach(({ type, value }, index) => {
    if ((type === 'reply' || type === 'note') && !fold(value)) fail(`actions.${index}`, t('Schreibe einen Text für diese Aktion.'))
  })
}

export function saveRule(id: number | null, input: RuleInput): Rule {
  const next: RuleInput = id === null ? input : { ...ruleById(id), ...input }
  requireUsable(next)
  const row = {
    name: next.name,
    enabled: next.enabled,
    event: next.event,
    match: next.match,
    conditions: next.conditions,
    actions: next.actions,
  }
  if (id !== null) db.update('rules', id, row)
  const position = db.value<number>('SELECT COALESCE(MAX(position), -1) + 1 FROM rules')
  return ruleById(id ?? db.insert('rules', { ...row, position }))
}

export function removeRule(id: number): void {
  ruleById(id)
  db.run('DELETE FROM rules WHERE id = ?', id)
}

export function orderRules(ids: number[]): void {
  const others = listRules()
    .map((rule) => rule.id)
    .filter((id) => !ids.includes(id))
  db.tx(() => [...ids, ...others].forEach((id, position) => db.update('rules', id, { position })))
}

export function previewRule(input: RuleInput): { matches: number; sample: { id: number; subject: string }[] } {
  const now = Date.now()
  const found = db
    .all<TicketRow>(`SELECT t.* FROM tickets t WHERE ${input.event === 'time' ? TIMED : VISIBLE} ORDER BY t.id DESC LIMIT ?`, PREVIEW_SCOPE)
    .filter((ticket) => matches(input, gather(ticket, {}, now)))
  return {
    matches: found.length,
    sample: found.slice(0, PREVIEW_SAMPLE).map(({ id, subject }) => ({ id, subject })),
  }
}
