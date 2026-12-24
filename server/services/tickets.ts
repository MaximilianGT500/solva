import { isDone, type Channel, type Priority, type Status, type TicketType } from '../../shared/domain.ts'
import { plural, t } from '../../shared/text.ts'
import type { Address, EventType, MessageState, Named } from '../../shared/types.ts'
import { db, parseJson, type Row } from '../db/index.ts'
import type { AttachmentRow, ContactRow, MessageRow, TagRow, TicketRow } from '../db/rows.ts'
import { randomToken } from '../lib/crypto.ts'
import { HttpError, notFound } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { storage } from '../lib/storage.ts'
import { excerpt, htmlToText } from '../mail/html.ts'
import type { Actor } from './actor.ts'
import { addressesOf, cleanAddresses, ownAddresses, replyAddress } from './contacts.ts'
import { addEvent, afterCommit, atomic } from './events.ts'
import { changeValues, type FieldValues } from './fields.ts'
import { markTicketNotificationsRead, notify, newTicketWatchers } from './notifications.ts'
import { runRules } from './rules.ts'
import { slaOnCreate, slaOnInbound, slaOnUpdate } from './sla.ts'
import { fireWebhooks } from './webhooks.ts'

export interface NewTicket {
  subject: string
  contactId: number
  channel: Channel
  mailboxId: number | null
  status?: Status
  priority?: Priority
  type?: TicketType | null
  assigneeId?: number | null
  teamId?: number | null
  tags?: number[]
  cc?: Address[]
  createdAt?: number
  imported?: boolean
  spam?: boolean
  followUpOf?: number | null
  createdBy?: number | null
  fields?: FieldValues
}

export interface TicketPatch {
  status?: Status
  priority?: Priority
  type?: TicketType | null
  assignee?: number | null
  team?: number | null
  addTags?: number[]
  removeTags?: number[]
  tags?: number[]
  subject?: string
  contactId?: number
  cc?: Address[]
  snoozedUntil?: number | null
  spam?: boolean
  trashed?: boolean
  fields?: FieldValues
}

export interface NewMessage {
  ticketId: number
  type: 'inbound' | 'outbound' | 'note'
  userId?: number | null
  contactId?: number | null
  mailboxId?: number | null
  from: Address
  to?: Address[]
  cc?: Address[]
  bcc?: Address[]
  subject?: string
  html: string
  text?: string
  quoted?: string | null
  original?: string | null
  remoteImages?: number
  headers?: string | null
  messageId?: string | null
  inReplyTo?: string | null
  refs?: string[]
  automatic?: boolean
  state?: MessageState
  sendAt?: number | null
  undo?: object | null
  createdAt?: number
  attachments?: string[]
}

interface Change {
  before: TicketRow
  after: TicketRow
}

type Log = [EventType, Record<string, unknown>][]

const SUBJECT_PREFIX = /^(?:(?:re|aw|antw|fwd?|wg)\s*(?:\[\d+\]|\(\d+\))?\s*:|\[#\d+\])\s*/i
const SUBJECT_TOKEN = /\s*\[#\d+\]$/
const FILE_URL = /\/api\/attachments\/([\w-]+)/g
const LIVE_LIMIT = 100
const INDEX_LIMIT = 200_000

export function normalizeSubject(value: string) {
  let subject = value.replace(/\s+/g, ' ').trim()
  for (let next = ''; next !== subject;) {
    next = subject
    subject = subject.replace(SUBJECT_PREFIX, '').replace(SUBJECT_TOKEN, '').trim()
  }
  return [...subject].slice(0, 300).join('') || t('(Kein Betreff)')
}

export const foldText = (value: string) => value.normalize('NFKC').toLowerCase().replace(/ß/g, 'ss')

export function getTicket(id: number): TicketRow | undefined {
  return db.get<TicketRow>('SELECT * FROM tickets WHERE id = ?', id)
}

export function currentTicket(id: number): TicketRow | undefined {
  let ticket = getTicket(id)
  for (let hops = 0; ticket?.merged_into && hops < 50; hops++) ticket = getTicket(ticket.merged_into)
  return ticket
}

export function requireTicket(id: number): TicketRow {
  const ticket = currentTicket(id)
  if (!ticket) throw notFound(t('Das Ticket'))
  return ticket
}

export function requireMessage(id: number): MessageRow {
  const message = db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', id)
  if (!message) throw notFound(t('Die Nachricht'))
  return message
}

export const contactOf = (ticket: TicketRow) => db.get<ContactRow>('SELECT * FROM contacts WHERE id = ?', ticket.contact_id)!

export function touch(id: number): void {
  afterCommit(() => hub.send({ type: 'ticket', id }), `ticket:${id}`)
}

export const activeUser = (id: number | null | undefined) =>
  id ? (db.value<number>('SELECT id FROM users WHERE id = ? AND disabled = 0', id) ?? null) : null

const knownTeam = (id: number | null | undefined) => (id ? (db.value<number>('SELECT id FROM teams WHERE id = ?', id) ?? null) : null)

const named = (table: 'users' | 'teams' | 'contacts', id: number | null) =>
  id === null ? null : (db.get<Named>(`SELECT id, name FROM ${table} WHERE id = ?`, id) ?? null)

const participants = (list: Address[], contact: ContactRow) => cleanAddresses(list, [...addressesOf(contact), ...ownAddresses()])

export function createTicket(input: NewTicket, actor: Actor): number {
  return atomic(() => {
    const now = Date.now()
    const at = input.createdAt ?? now
    const status = input.status ?? 'new'
    const contact = db.get<ContactRow>('SELECT * FROM contacts WHERE id = ?', input.contactId)
    if (!contact) throw notFound(t('Der Kunde'))
    const id = db.insert('tickets', {
      subject: normalizeSubject(input.subject),
      status,
      priority: input.priority ?? 'normal',
      type: input.type ?? null,
      channel: input.channel,
      mailbox_id: input.mailboxId,
      contact_id: input.contactId,
      assignee_id: activeUser(input.assigneeId),
      team_id: knownTeam(input.teamId),
      cc: participants(input.cc ?? [], contact),
      last_message_at: at,
      solved_at: isDone(status) ? at : null,
      solved_by: isDone(status) && actor.kind === 'user' ? actor.id : null,
      closed_at: status === 'closed' ? at : null,
      spam: input.spam ?? false,
      follow_up_of: input.followUpOf ?? null,
      imported: input.imported ?? false,
      created_by: input.createdBy ?? null,
      created_at: at,
      updated_at: now,
    })
    db.run(
      `INSERT INTO ticket_tags (ticket_id, tag_id)
       SELECT ?, id FROM tags WHERE id IN (SELECT value FROM json_each(?))`,
      id,
      input.tags ?? [],
    )
    if (input.fields) changeValues(id, input.fields)
    addEvent(id, 'created', actor, { channel: input.channel }, at)
    if (!input.imported && !input.spam) slaOnCreate(id)
    return id
  })
}

function reference(
  wanted: number | null | undefined,
  current: number | null,
  find: (id: number) => unknown,
  actor: Actor,
  message: string,
) {
  if (wanted === undefined || wanted === current) return current
  if (wanted === null || find(wanted)) return wanted
  if (actor.kind === 'user') throw new HttpError(422, message)
  return current
}

function changeTags(id: number, patch: TicketPatch) {
  if (!patch.tags && !patch.addTags?.length && !patch.removeTags?.length) return null
  const tags = db.all<TagRow>('SELECT * FROM tags ORDER BY name')
  const current = new Set(db.all<{ tag_id: number }>('SELECT tag_id FROM ticket_tags WHERE ticket_id = ?', id).map((row) => row.tag_id))
  const wanted = new Set([...(patch.tags ?? current), ...(patch.addTags ?? [])])
  for (const tag of patch.removeTags ?? []) wanted.delete(tag)
  const added = tags.filter((tag) => wanted.has(tag.id) && !current.has(tag.id))
  const removed = tags.filter((tag) => !wanted.has(tag.id) && current.has(tag.id))
  for (const tag of added) db.insert('ticket_tags', { ticket_id: id, tag_id: tag.id })
  for (const tag of removed) db.run('DELETE FROM ticket_tags WHERE ticket_id = ? AND tag_id = ?', id, tag.id)
  if (!added.length && !removed.length) return null
  return { added: added.map((tag) => tag.name), removed: removed.map((tag) => tag.name) }
}

function changeStatus(before: TicketRow, status: Status, actor: Actor, at: number): Row {
  const wasDone = isDone(before.status)
  const row: Row = { status, closed_at: status === 'closed' ? at : null }
  if (isDone(status)) {
    row.snoozed_until = null
    if (!wasDone) {
      row.solved_at = at
      row.solved_by = actor.kind === 'user' ? actor.id : null
    }
  } else if (wasDone) {
    row.solved_at = null
    row.solved_by = null
    row.reopen_count = before.reopen_count + 1
  }
  return row
}

function changeTicket(id: number, patch: TicketPatch, actor: Actor, at: number): Change | null {
  const before = getTicket(id)
  if (!before || before.merged_into) return null
  const row: Row = {}
  const log: Log = []

  const assignee = reference(patch.assignee, before.assignee_id, activeUser, actor, t('Diese Person kann keine Tickets übernehmen.'))
  const team = reference(patch.team, before.team_id, knownTeam, actor, t('Dieses Team gibt es nicht mehr.'))
  const contact =
    reference(patch.contactId, before.contact_id, (key) => named('contacts', key), actor, t('Diesen Kunden gibt es nicht mehr.')) ??
    before.contact_id
  const taken = assignee !== null && assignee !== before.assignee_id
  const status = patch.status ?? (taken && before.status === 'new' ? 'open' : before.status)

  if (assignee !== before.assignee_id) {
    row.assignee_id = assignee
    log.push(['assignee', { from: named('users', before.assignee_id), to: named('users', assignee) }])
  }
  if (team !== before.team_id) {
    row.team_id = team
    log.push(['team', { from: named('teams', before.team_id), to: named('teams', team) }])
  }
  if (status !== before.status) {
    Object.assign(row, changeStatus(before, status, actor, at))
    log.push(['status', { from: before.status, to: status }])
  }
  if (patch.priority && patch.priority !== before.priority) {
    row.priority = patch.priority
    log.push(['priority', { from: before.priority, to: patch.priority }])
  }
  if (patch.type !== undefined && patch.type !== before.type) {
    row.type = patch.type
    log.push(['type', { from: before.type, to: patch.type }])
  }
  const subject = patch.subject === undefined ? before.subject : normalizeSubject(patch.subject)
  if (subject !== before.subject) {
    row.subject = subject
    log.push(['subject', { from: before.subject, to: subject }])
  }
  if (contact !== before.contact_id) {
    row.contact_id = contact
    log.push(['contact', { from: named('contacts', before.contact_id), to: named('contacts', contact) }])
  }
  if (patch.cc || contact !== before.contact_id) {
    const cc = JSON.stringify(participants(patch.cc ?? parseJson<Address[]>(before.cc, []), contactOf({ ...before, contact_id: contact })))
    if (cc !== before.cc) row.cc = cc
  }
  if (patch.snoozedUntil !== undefined && row.snoozed_until === undefined) {
    const until = patch.snoozedUntil !== null && patch.snoozedUntil > at ? patch.snoozedUntil : null
    if (until !== before.snoozed_until) {
      row.snoozed_until = until
      log.push(until ? ['snoozed', { until }] : ['woken', {}])
    }
  }
  if (patch.spam !== undefined && patch.spam !== Boolean(before.spam)) {
    row.spam = patch.spam
    log.push(['spam', { value: patch.spam }])
  }
  if (patch.trashed !== undefined && patch.trashed !== (before.deleted_at !== null)) {
    row.deleted_at = patch.trashed ? at : null
    log.push(['trash', { value: patch.trashed }])
  }
  const tags = changeTags(id, patch)
  if (tags) log.push(['tags', tags])
  const values = patch.fields ? changeValues(id, patch.fields) : []
  for (const value of values) log.push(['field', value])
  if (!log.length && !Object.keys(row).length) return null

  db.update('tickets', id, { ...row, updated_at: at })
  for (const [type, data] of log) addEvent(id, type, actor, data, at)
  if (row.subject !== undefined || row.contact_id !== undefined || values.length) indexMessages('m.ticket_id', id)
  slaOnUpdate(before, getTicket(id)!)
  return { before, after: getTicket(id)! }
}

function announceAssignments(changes: Change[], actor: Actor) {
  const received = new Map<number, TicketRow[]>()
  for (const { before, after } of changes) {
    const user = after.assignee_id
    if (!user || user === before.assignee_id || after.spam || after.deleted_at) continue
    if (actor.kind === 'user' && actor.id === user) continue
    received.set(user, [...(received.get(user) ?? []), after])
  }
  for (const [user, tickets] of received) {
    const amount = tickets.length
    notify([user], () => ({
      type: 'assigned',
      title:
        actor.kind === 'user'
          ? plural(amount, '{name} hat dir ein Ticket zugewiesen', '{name} hat dir {n} Tickets zugewiesen', { name: actor.name })
          : plural(amount, 'Dir wurde ein Ticket zugewiesen', 'Dir wurden {n} Tickets zugewiesen'),
      body: tickets.length > 1 ? '' : tickets[0]!.subject,
      ticketId: tickets.length > 1 ? null : tickets[0]!.id,
    }))
  }
}

export function updateTickets(ids: number[], patch: TicketPatch, actor: Actor, at = Date.now()): number[] {
  return atomic(() => {
    const changes = [...new Set(ids)].map((id) => changeTicket(id, patch, actor, at)).filter((change) => change !== null)
    announceAssignments(changes, actor)
    if (changes.length > LIVE_LIMIT) afterCommit(() => hub.send({ type: 'tickets' }))
    else for (const { after } of changes) touch(after.id)
    for (const { before, after } of changes) {
      if (actor.kind !== 'rule') afterCommit(() => runRules('ticket.updated', after.id))
      if (isDone(after.status) && !isDone(before.status)) afterCommit(() => fireWebhooks('ticket.solved', after.id))
      if (after.assignee_id && after.assignee_id !== before.assignee_id) {
        afterCommit(() => fireWebhooks('ticket.assigned', after.id))
      }
    }
    return changes.map(({ after }) => after.id)
  })
}

function notifyNewTicket(ticket: TicketRow, planned: number | null, actor: Actor) {
  const assignee = activeUser(ticket.assignee_id)
  if (isDone(ticket.status) || (assignee && assignee !== planned)) return
  const byUser = actor.kind === 'user' ? actor : null
  const contact = contactOf(ticket)
  notify(
    (assignee ? [assignee] : newTicketWatchers()).filter((id) => id !== byUser?.id),
    () => ({
      type: byUser && assignee ? 'assigned' : 'new',
      title: byUser
        ? assignee
          ? t('{name} hat dir ein Ticket zugewiesen', { name: byUser.name })
          : t('{name} hat ein Ticket angelegt', { name: byUser.name })
        : t('Neues Ticket von {name}', { name: contact.name }),
      body: ticket.subject,
      ticketId: ticket.id,
    }),
  )
}

export function announceTicket(id: number, messageId: number, actor: Actor, automatic = false) {
  const planned = getTicket(id)!.assignee_id
  afterCommit(() => runRules('ticket.created', id, { messageId, automatic }))
  afterCommit(() => {
    const ticket = getTicket(id)
    if (!ticket || ticket.spam || ticket.deleted_at) return
    notifyNewTicket(ticket, planned, actor)
    fireWebhooks('ticket.created', id)
  })
}

interface IndexRow {
  id: number
  ticket_id: number
  subject: string
  text: string
  files: string | null
  people: string
}

export function indexMessages(column: 'm.id' | 'm.ticket_id' | 't.contact_id', value: number) {
  const rows = db.all<IndexRow>(
    `SELECT m.id, m.ticket_id, t.subject, m.text,
       (SELECT group_concat(a.name, ' ') FROM attachments a WHERE a.message_id = m.id AND a.inline = 0) AS files,
       c.name || ' ' || c.email || ' ' ||
         CASE WHEN u.id IS NULL THEN m.from_name || ' ' || m.from_email ELSE u.name || ' ' || u.email END || ' ' ||
         coalesce((SELECT group_concat(v.value, ' ') FROM ticket_fields v WHERE v.ticket_id = t.id AND length(v.value) > 1), '') AS people
     FROM messages m
     JOIN tickets t ON t.id = m.ticket_id
     JOIN contacts c ON c.id = t.contact_id
     LEFT JOIN users u ON u.id = m.user_id
     WHERE ${column} = ?`,
    value,
  )
  for (const row of rows) {
    db.run('DELETE FROM search WHERE rowid = ?', row.id)
    db.insert('search', {
      rowid: row.id,
      subject: foldText(row.subject),
      body: foldText(`${row.text.slice(0, INDEX_LIMIT)}\n${row.files ?? ''}`),
      people: foldText(row.people),
      ticket_id: row.ticket_id,
    })
  }
}

export const usedInTemplate = (attachmentId: string) =>
  db.value<number>(
    `SELECT EXISTS (SELECT 1 FROM macros WHERE instr(html, ?1))
       OR EXISTS (SELECT 1 FROM mailboxes WHERE instr(signature, ?1) OR instr(auto_reply_html, ?1))
       OR EXISTS (SELECT 1 FROM users WHERE instr(signature, ?1))
       OR EXISTS (SELECT 1 FROM rules WHERE instr(actions, ?1))
       OR EXISTS (SELECT 1 FROM settings WHERE instr(value, ?1))
       OR EXISTS (SELECT 1 FROM articles WHERE instr(html, ?1))`,
    `/api/attachments/${attachmentId}`,
  ) === 1

function claimFiles(input: NewMessage) {
  const embedded = new Set(Array.from(input.html.matchAll(FILE_URL), (match) => match[1]!))
  const wanted = [...new Set([...(input.attachments ?? []), ...embedded])]
  const rows = wanted.length ? db.all<AttachmentRow>('SELECT * FROM attachments WHERE id IN (SELECT value FROM json_each(?))', wanted) : []
  let html = input.html
  const files = rows.map((row) => {
    const inline = embedded.has(row.id) || (input.type === 'inbound' && row.inline === 1)
    if (row.message_id === null && !(inline && usedInTemplate(row.id))) return { id: row.id, inline }
    const id = randomToken(12)
    db.insert('attachments', { ...row, id, message_id: null, inline, created_at: Date.now() })
    html = html.replaceAll(`/api/attachments/${row.id}`, `/api/attachments/${id}`)
    return { id, inline }
  })
  return { html, files }
}

export function insertMessage(input: NewMessage): number {
  return atomic(() => {
    const at = input.createdAt ?? Date.now()
    const state = input.state ?? (input.type === 'outbound' ? 'queued' : 'received')
    const { html, files } = claimFiles(input)
    const id = db.insert('messages', {
      ticket_id: input.ticketId,
      type: input.type,
      user_id: input.userId ?? null,
      contact_id: input.contactId ?? null,
      mailbox_id: input.mailboxId ?? null,
      from_name: input.from.name,
      from_email: input.from.email.toLowerCase(),
      recipients: input.to ?? [],
      cc: input.cc ?? [],
      bcc: input.bcc ?? [],
      subject: input.subject ?? '',
      html,
      text: input.text ?? htmlToText(html),
      quoted: input.quoted ?? null,
      original: input.original ?? null,
      remote_images: input.remoteImages ?? 0,
      headers: input.headers ?? null,
      message_id: input.messageId ?? null,
      in_reply_to: input.inReplyTo ?? null,
      refs: input.refs ?? [],
      automatic: input.automatic ?? false,
      state,
      send_at: input.sendAt ?? (state === 'queued' ? at : null),
      sent_at: state === 'sent' ? at : null,
      undo: input.undo ?? null,
      created_at: at,
    })
    for (const file of files) {
      db.update('attachments', file.id, { ticket_id: input.ticketId, message_id: id, inline: file.inline })
    }
    indexMessages('m.id', id)
    recomputeTicket(input.ticketId)
    return id
  })
}

type Step = Pick<
  MessageRow,
  'id' | 'type' | 'automatic' | 'state' | 'from_name' | 'from_email' | 'recipients' | 'cc' | 'created_at' | 'send_at' | 'sent_at'
>

function customerCheck(ticket: TicketRow, steps: Step[]) {
  const known = new Set(addressesOf(contactOf(ticket)))
  for (const step of steps) if (step.type === 'inbound') known.add(step.from_email)
  let complete = false
  return (step: Step) => {
    const list = [...parseJson<Address[]>(step.recipients, []), ...parseJson<Address[]>(step.cc, [])]
    const reached = () => !list.length || list.some(({ email }) => known.has(email.toLowerCase()))
    if (reached() || complete) return reached()
    const received = db.all<MessageRow>(
      `SELECT headers, from_name, from_email FROM messages WHERE ticket_id = ? AND type = 'inbound'`,
      ticket.id,
    )
    for (const message of received) known.add(replyAddress(message).email)
    complete = true
    return reached()
  }
}

function snippetOf(messageId: number) {
  const text = db.value<string>('SELECT text FROM messages WHERE id = ?', messageId) ?? ''
  const file = 'SELECT name FROM attachments WHERE message_id = ? ORDER BY inline, created_at LIMIT 1'
  return excerpt(text) || db.value<string>(file, messageId) || ''
}

export function recomputeTicket(id: number): void {
  const ticket = getTicket(id)
  if (!ticket) return
  const steps = db.all<Step>(
    `SELECT id, type, automatic, state, from_name, from_email, recipients, cc, created_at, send_at, sent_at
     FROM messages WHERE ticket_id = ? ORDER BY created_at, id`,
    id,
  )
  const reachesCustomer = customerCheck(ticket, steps)
  const asks = (step: Step) => step.type === 'inbound' && !step.automatic
  const answers = (step: Step) =>
    step.type === 'outbound' && !step.automatic && step.state !== 'failed' && step.state !== 'bounced' && reachesCustomer(step)
  const replies = steps.filter(answers)
  const lastReply = replies.at(-1)
  const open = lastReply ? steps.slice(steps.indexOf(lastReply) + 1) : steps
  const first = steps.find(asks) ?? steps.find((step) => step.type === 'inbound')
  const response = first && steps.slice(steps.indexOf(first)).find(answers)
  const shown = steps.findLast((step) => step.type !== 'outbound' || !step.automatic) ?? steps.at(-1)
  db.update('tickets', id, {
    message_count: steps.length,
    attachment_count: db.value<number>(
      `SELECT COUNT(*) FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.ticket_id = ? AND a.inline = 0`,
      id,
    ),
    reply_count: replies.length,
    snippet: shown ? snippetOf(shown.id) : '',
    last_from: shown ? ({ inbound: 'contact', outbound: 'team', note: 'note' } as const)[shown.type] : ticket.last_from,
    last_message_at: shown?.created_at ?? ticket.created_at,
    last_inbound_at: steps.findLast((step) => step.type === 'inbound')?.created_at ?? null,
    waiting_since: open.find(asks)?.created_at ?? null,
    first_response_at: response ? (response.sent_at ?? response.send_at ?? response.created_at) : null,
    updated_at: Date.now(),
  })
}

export function removeMessage(id: number) {
  db.run('DELETE FROM search WHERE rowid = ?', id)
  db.run('DELETE FROM messages WHERE id = ?', id)
}

function absorb(source: TicketRow, target: TicketRow, actor: Actor, at: number) {
  const move = [target.id, source.id] as const
  db.run('UPDATE messages SET ticket_id = ? WHERE ticket_id = ?', ...move)
  db.run('UPDATE attachments SET ticket_id = ? WHERE ticket_id = ?', ...move)
  db.run('UPDATE notifications SET ticket_id = ? WHERE ticket_id = ?', ...move)
  db.run('UPDATE tickets SET merged_into = ? WHERE merged_into = ?', ...move)
  db.run('UPDATE OR IGNORE ticket_tags SET ticket_id = ? WHERE ticket_id = ?', ...move)
  db.run('UPDATE OR IGNORE followers SET ticket_id = ? WHERE ticket_id = ?', ...move)
  db.run('UPDATE time_entries SET ticket_id = ? WHERE ticket_id = ?', ...move)
  db.run('UPDATE OR IGNORE ticket_fields SET ticket_id = ? WHERE ticket_id = ?', ...move)
  db.run('UPDATE OR IGNORE drafts SET ticket_id = ? WHERE ticket_id = ?', ...move)
  db.run('DELETE FROM ticket_tags WHERE ticket_id = ?', source.id)
  db.run('DELETE FROM ticket_fields WHERE ticket_id = ?', source.id)
  db.run('DELETE FROM followers WHERE ticket_id = ?', source.id)
  db.update('tickets', source.id, {
    merged_into: target.id,
    status: 'closed',
    closed_at: at,
    snoozed_until: null,
    reply_due: null,
    solve_due: null,
    solve_left: null,
    updated_at: at,
  })
  recomputeTicket(source.id)
  addEvent(source.id, 'merged', actor, { into: target.id }, at)
  addEvent(target.id, 'merged', actor, { from: source.id }, at)
  touch(source.id)
}

export function mergeTickets(sources: number[], into: number, actor: Actor): void {
  atomic(() => {
    const target = requireTicket(into)
    if (target.deleted_at) {
      throw new HttpError(409, t('Ticket #{id} liegt im Papierkorb. Stelle es zuerst wieder her.', { id: target.id }))
    }
    const list = [...new Set(sources)]
      .map(getTicket)
      .filter((ticket) => ticket !== undefined && ticket.id !== target.id && !ticket.merged_into) as TicketRow[]
    if (!list.length) throw new HttpError(422, t('Wähle ein anderes Ticket als Ziel.'))
    const at = Date.now()
    const contact = contactOf(target)
    const others = list.map(contactOf).filter(({ id }) => id !== contact.id)
    for (const source of list) absorb(source, target, actor, at)
    db.update('tickets', target.id, { cc: participants([...parseJson<Address[]>(target.cc, []), ...others], contact) })
    recomputeTicket(target.id)
    indexMessages('m.ticket_id', target.id)
    if (list.some((source) => source.waiting_since && !isDone(source.status) && !source.spam && !source.deleted_at)) {
      reopenTicket(target.id, actor, at)
      slaOnInbound(target.id)
    }
    if (actor.kind === 'user') setRead(target.id, actor.id, true)
    touch(target.id)
  })
}

export function reopenTicket(id: number, actor: Actor, at = Date.now()) {
  const ticket = getTicket(id)
  if (!ticket) return
  const asleep = ticket.snoozed_until !== null
  const rested = !['new', 'open'].includes(ticket.status)
  if (!asleep && !rested) return
  updateTickets([id], { status: 'open', ...(asleep ? { snoozedUntil: null } : {}) }, actor, at)
}

export function splitMessage(messageId: number, actor: Actor): number {
  return atomic(() => {
    const message = requireMessage(messageId)
    const ticket = getTicket(message.ticket_id)!
    if (message.type !== 'inbound') {
      throw new HttpError(409, t('Nur Nachrichten von Kunden lassen sich in ein eigenes Ticket verschieben.'))
    }
    if (ticket.message_count < 2) {
      throw new HttpError(409, t('Das ist die einzige Nachricht in diesem Ticket. Es gibt nichts aufzuteilen.'))
    }
    const id = createTicket(
      {
        subject: message.subject || ticket.subject,
        contactId: message.contact_id ?? ticket.contact_id,
        channel: ticket.channel,
        mailboxId: ticket.mailbox_id,
        status: ticket.assignee_id ? 'open' : 'new',
        assigneeId: ticket.assignee_id,
        teamId: ticket.team_id,
        spam: Boolean(ticket.spam),
        createdBy: actor.kind === 'user' ? actor.id : null,
      },
      actor,
    )
    db.update('messages', messageId, { ticket_id: id })
    db.run('UPDATE attachments SET ticket_id = ? WHERE message_id = ?', id, messageId)
    addEvent(id, 'split', actor, { from: ticket.id })
    addEvent(ticket.id, 'split', actor, { into: id })
    indexMessages('m.id', messageId)
    recomputeTicket(id)
    recomputeTicket(ticket.id)
    if (actor.kind === 'user') setRead(id, actor.id, true)
    touch(ticket.id)
    touch(id)
    return id
  })
}

export function dropTickets(ids: number[]) {
  const all = db
    .all<{ id: number }>(
      `SELECT id FROM tickets WHERE id IN (SELECT value FROM json_each(?1))
         OR merged_into IN (SELECT value FROM json_each(?1))`,
      ids,
    )
    .map((row) => row.id)
  const hashes = db
    .all<{ hash: string }>('SELECT DISTINCT hash FROM attachments WHERE ticket_id IN (SELECT value FROM json_each(?))', all)
    .map((row) => row.hash)
  db.run(
    `DELETE FROM search WHERE rowid IN
       (SELECT id FROM messages WHERE ticket_id IN (SELECT value FROM json_each(?)))`,
    all,
  )
  const { changes } = db.run('DELETE FROM tickets WHERE id IN (SELECT value FROM json_each(?)) AND merged_into IS NULL', all)
  db.run('DELETE FROM tickets WHERE id IN (SELECT value FROM json_each(?))', all)
  db.run('UPDATE tickets SET follow_up_of = NULL WHERE follow_up_of IN (SELECT value FROM json_each(?))', all)
  return { count: changes, hashes }
}

export async function releaseFiles(hashes: string[]) {
  for (const hash of new Set(hashes)) {
    if (!db.value('SELECT 1 FROM attachments WHERE hash = ? LIMIT 1', hash)) await storage.remove(hash)
  }
}

export async function purgeTickets(ids: number[]): Promise<number> {
  const { count, hashes } = atomic(() => {
    afterCommit(() => hub.send({ type: 'tickets' }))
    return dropTickets(ids)
  })
  await releaseFiles(hashes)
  return count
}

export function setRead(ticketId: number, userId: number, read: boolean): void {
  const ticket = db.get<{ last_inbound_at: number | null; read_at: number | null }>(
    `SELECT t.last_inbound_at, r.read_at FROM tickets t
     LEFT JOIN reads r ON r.ticket_id = t.id AND r.user_id = ? WHERE t.id = ?`,
    userId,
    ticketId,
  )
  if (!ticket) return
  const seen = ticket.read_at !== null && ticket.read_at >= (ticket.last_inbound_at ?? 0)
  if (read) markTicketNotificationsRead(userId, ticketId)
  if (read && seen) return
  db.run(
    `INSERT INTO reads (ticket_id, user_id, read_at) VALUES (?, ?, ?)
     ON CONFLICT (ticket_id, user_id) DO UPDATE SET read_at = excluded.read_at`,
    ticketId,
    userId,
    read ? Math.max(Date.now(), ticket.last_inbound_at ?? 0) : 0,
  )
  if (seen !== read) afterCommit(() => hub.send({ type: 'tickets' }, [userId]), `read:${userId}`)
}

export function setFollow(ticketId: number, userId: number, follow: boolean): void {
  const { id } = requireTicket(ticketId)
  const { changes } = follow
    ? db.run('INSERT OR IGNORE INTO followers (ticket_id, user_id) VALUES (?, ?)', id, userId)
    : db.run('DELETE FROM followers WHERE ticket_id = ? AND user_id = ?', id, userId)
  if (changes) touch(id)
}
