import type { Priority, Status, TicketType } from '../../shared/domain.ts'
import type { FieldValues } from './fields.ts'
import { fillPlaceholders, firstName, type PlaceholderValues } from '../../shared/placeholders.ts'
import { t } from '../../shared/text.ts'
import type { Address, AttachmentInfo, Draft, MessageState } from '../../shared/types.ts'
import { db, parseJson, type Row } from '../db/index.ts'
import type { AttachmentRow, MailboxRow, MessageRow, TicketRow } from '../db/rows.ts'
import { randomToken } from '../lib/crypto.ts'
import { HttpError, type CurrentUser } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { cleanOutgoing, escapeHtml, htmlToText } from '../mail/html.ts'
import { asActor, SYSTEM, type Actor } from './actor.ts'
import { cleanAddresses, domainOf, isNoReply, ownAddresses, replyAddress, upsertContact } from './contacts.ts'
import { addEvent, afterCommit, atomic } from './events.ts'
import { notify } from './notifications.ts'
import { runRules } from './rules.ts'
import { getSettings, senderName } from './settings.ts'
import { slaOnInbound, slaOnReply, slaOnUpdate } from './sla.ts'
import {
  announceTicket,
  contactOf,
  createTicket,
  getTicket,
  insertMessage,
  recomputeTicket,
  releaseFiles,
  removeMessage,
  reopenTicket,
  requireMessage,
  requireTicket,
  setRead,
  touch,
  updateTickets,
} from './tickets.ts'
import { fireWebhooks } from './webhooks.ts'

export interface ReplyInput {
  html: string
  to: Address[]
  cc: Address[]
  bcc: Address[]
  attachments: string[]
  status?: Status
  sendAt?: number | null
}

interface MailLink {
  label: string
  url: string
}

export interface AutomaticInput {
  html: string
  links?: MailLink[]
  subject?: string
  userId?: number | null
  to?: Address[]
}

export interface NoteInput {
  html: string
  attachments?: string[]
  mentions?: number[]
}

export interface StartInput {
  mailboxId: number | null
  to: Address
  cc: Address[]
  bcc: Address[]
  subject: string
  html: string
  attachments: string[]
  status?: Status
  priority?: Priority
  type?: TicketType | null
  assigneeId?: number | null
  teamId?: number | null
  tags?: number[]
  send: boolean
  sendAt?: number | null
  fields?: FieldValues | undefined
}

export interface DraftInput {
  mode: Draft['mode']
  html: string
  to: Address[]
  cc: Address[]
  bcc: Address[]
  attachments: string[]
}

interface Undo {
  ticketId: number
  mode: Draft['mode']
  status: Status
  assigneeId: number | null
  next: { status: Status; assigneeId: number | null }
  fields: Pick<TicketRow, 'solved_at' | 'solved_by' | 'closed_at' | 'reopen_count' | 'snoozed_until'>
}

interface Outgoing {
  html: string
  links?: MailLink[]
  subject?: string
  to: Address[]
  cc?: Address[]
  bcc?: Address[]
  attachments?: string[]
  user: { id: number; name: string } | null
  automatic?: boolean
  at: number
  sendAt: number
  undo?: Undo
}

const HOUR = 3_600_000
const RETRY_DELAYS = [1, 5, 15, 60, 180].map((minutes) => minutes * 60_000)
const MAX_REFS = 20
const AUTOMATIC_PER_HOUR = 3
const BUTTON =
  'display:inline-block;margin:0 8px 8px 0;padding:9px 18px;border:1px solid #8a8a8a;border-radius:6px;color:inherit;font-weight:600;text-decoration:none'

export const messageKey = (id: string) => `<${id.trim().replace(/^<+|>+$/g, '')}>`

export const toAttachment = (row: AttachmentRow): AttachmentInfo => ({
  id: row.id,
  name: row.name,
  mime: row.mime,
  size: row.size,
  inline: row.inline === 1,
})

const mailboxOf = (ticket: TicketRow) => db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', ticket.mailbox_id)

function requireMailbox(ticket: TicketRow): MailboxRow {
  const mailbox = mailboxOf(ticket) ?? db.get<MailboxRow>('SELECT * FROM mailboxes ORDER BY enabled DESC, id LIMIT 1')
  if (!mailbox) throw new HttpError(409, t('Verbinde zuerst ein Postfach. Ohne Postfach lassen sich keine Mails verschicken.'))
  if (mailbox.id !== ticket.mailbox_id) db.update('tickets', ticket.id, { mailbox_id: mailbox.id })
  return mailbox
}

function ticketValues(ticket: TicketRow, agent?: string, mailbox = mailboxOf(ticket)): PlaceholderValues {
  const contact = contactOf(ticket)
  const team = mailbox?.name ?? getSettings().workspace
  const person = agent ?? db.value<string>('SELECT name FROM users WHERE id = ?', ticket.assignee_id)
  return {
    'kunde.vorname': firstName(contact.name) || contact.email,
    'kunde.name': contact.name || contact.email,
    'kunde.email': contact.email,
    'ticket.nummer': `#${ticket.id}`,
    'ticket.betreff': ticket.subject,
    'agent.vorname': person ? firstName(person) : team,
    'agent.name': person ?? team,
    'postfach.name': team,
    'postfach.email': mailbox?.email ?? '',
  }
}

export function replyTarget(ticket: TicketRow): Address {
  const contact = contactOf(ticket)
  const last = db.get<MessageRow>(
    `SELECT * FROM messages WHERE ticket_id = ? AND type = 'inbound' AND automatic = 0
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    ticket.id,
  )
  const known = parseJson<Address[]>(ticket.cc, []).some(({ email }) => email === last?.from_email)
  return last && (known || last.contact_id === ticket.contact_id) ? replyAddress(last) : { name: contact.name, email: contact.email }
}

export function mayWriteTo(ticket: TicketRow) {
  const { email, blocked } = contactOf(ticket)
  if (ticket.spam || ticket.deleted_at || blocked || isNoReply(email) || ownAddresses().has(email.toLowerCase())) return false
  const recent = db.value<number>(
    `SELECT COUNT(*) FROM messages m JOIN tickets t ON t.id = m.ticket_id
     WHERE t.contact_id = ? AND m.type = 'outbound' AND m.automatic = 1 AND m.created_at > ?`,
    ticket.contact_id,
    Date.now() - HOUR,
  )
  return (recent ?? 0) < AUTOMATIC_PER_HOUR
}

function fail(status: 409 | 422, message: string, field?: string): never {
  throw new HttpError(status, message, field ? { [field]: message } : undefined)
}

function thread(ticketId: number) {
  const previous = db.get<Pick<MessageRow, 'message_id' | 'refs'>>(
    `SELECT message_id, refs FROM messages
     WHERE ticket_id = ? AND message_id IS NOT NULL AND state <> 'failed'
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    ticketId,
  )
  if (!previous?.message_id) return { inReplyTo: null, refs: [] }
  const chain = [...new Set([...parseJson<string[]>(previous.refs, []), previous.message_id])]
  const refs = chain.length > MAX_REFS ? [chain[0]!, ...chain.slice(1 - MAX_REFS)] : chain
  return { inReplyTo: previous.message_id, refs }
}

const buttonRow = (links: MailLink[]) =>
  `<p>${links
    .map(
      ({ label, url }) =>
        `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer nofollow" style="${BUTTON}">${escapeHtml(label)}</a>`,
    )
    .join(' ')}</p>`

function queueMail(ticket: TicketRow, mail: Outgoing) {
  const mailbox = requireMailbox(ticket)
  const values = ticketValues(ticket, mail.user?.name, mailbox)
  const html = cleanOutgoing(fillPlaceholders(mail.html, values)) + (mail.links ? buttonRow(mail.links) : '')
  if (!html && !mail.attachments?.length) fail(422, t('Schreib zuerst eine Nachricht.'), 'html')
  const to = cleanAddresses(mail.to)
  if (!to.length) fail(422, t('Gib mindestens einen Empfänger an.'), 'to')
  const cc = cleanAddresses(
    mail.cc ?? [],
    to.map(({ email }) => email),
  )
  const bcc = cleanAddresses(
    mail.bcc ?? [],
    [...to, ...cc].map(({ email }) => email),
  )
  const { inReplyTo, refs } = thread(ticket.id)
  const answer = inReplyTo !== null || ticket.last_inbound_at !== null
  return insertMessage({
    ticketId: ticket.id,
    type: 'outbound',
    userId: mail.user?.id ?? null,
    mailboxId: mailbox.id,
    from: { name: senderName(mailbox.name, mail.user?.name), email: mailbox.email },
    to,
    cc,
    bcc,
    subject: mail.subject ? fillPlaceholders(mail.subject, values, false) : `${answer ? t('Re: ') : ''}${ticket.subject}`,
    html,
    messageId: `<solva.${ticket.id}.${randomToken(12)}@${domainOf(mailbox.email)}>`,
    inReplyTo,
    refs,
    automatic: mail.automatic ?? false,
    state: 'queued',
    sendAt: mail.sendAt,
    undo: mail.undo ?? null,
    createdAt: mail.at,
    attachments: mail.attachments ?? [],
  })
}

const plannedTime = (sendAt: number | null | undefined, user: CurrentUser, at: number) =>
  sendAt && sendAt > at ? sendAt : at + user.prefs.undoSeconds * 1000

const announceSent = (ticketId: number, messageId: number) => afterCommit(() => runRules('message.sent', ticketId, { messageId }))

export function sendReply(ticketId: number, input: ReplyInput, user: CurrentUser): number {
  return atomic(() => {
    const ticket = requireTicket(ticketId)
    if (ticket.deleted_at) fail(409, t('Das Ticket liegt im Papierkorb. Stelle es zuerst wieder her.'))
    if (ticket.spam) fail(409, t('Das Ticket ist als Spam markiert. Hebe die Markierung zuerst auf.'))
    const at = Date.now()
    const next = {
      status: input.status ?? (ticket.status === 'new' ? 'open' : ticket.status),
      assigneeId: ticket.assignee_id ?? user.id,
    }
    const { solved_at, solved_by, closed_at, reopen_count, snoozed_until } = ticket
    const messageId = queueMail(ticket, {
      ...input,
      user,
      at,
      sendAt: plannedTime(input.sendAt, user, at),
      undo: {
        ticketId: ticket.id,
        mode: loadDraft(ticket.id, user.id)?.mode === 'forward' ? 'forward' : 'reply',
        status: ticket.status,
        assigneeId: ticket.assignee_id,
        next,
        fields: { solved_at, solved_by, closed_at, reopen_count, snoozed_until },
      },
    })
    updateTickets([ticket.id], { status: next.status, assignee: next.assigneeId }, asActor(user), at)
    if (getTicket(ticket.id)!.waiting_since === null) slaOnReply(ticket.id)
    clearDraft(ticket.id, user.id)
    setRead(ticket.id, user.id, true)
    touch(ticket.id)
    announceSent(ticket.id, messageId)
    return messageId
  })
}

export function sendAutomatic(ticketId: number, input: AutomaticInput): number {
  return atomic(() => {
    const ticket = requireTicket(ticketId)
    const at = Date.now()
    const messageId = queueMail(ticket, {
      html: input.html,
      links: input.links,
      subject: input.subject,
      to: input.to ?? [replyTarget(ticket)],
      user: db.get<{ id: number; name: string }>('SELECT id, name FROM users WHERE id = ?', input.userId) ?? null,
      automatic: true,
      at,
      sendAt: at,
    })
    touch(ticket.id)
    return messageId
  })
}

function insertNote(ticket: TicketRow, input: NoteInput, actor: Actor, at: number) {
  const name = actor.kind === 'system' ? t('System') : actor.name
  const html = cleanOutgoing(fillPlaceholders(input.html, ticketValues(ticket, actor.kind === 'user' ? name : undefined)))
  if (!html && !input.attachments?.length) fail(422, t('Schreib zuerst eine Nachricht.'), 'html')
  const messageId = insertMessage({
    ticketId: ticket.id,
    type: 'note',
    userId: actor.kind === 'user' ? actor.id : null,
    contactId: actor.kind === 'contact' ? actor.id : null,
    from: { name, email: '' },
    html,
    attachments: input.attachments ?? [],
    createdAt: at,
  })
  notify(
    (input.mentions ?? []).filter((id) => actor.kind !== 'user' || id !== actor.id),
    () => ({ type: 'mention', title: t('{name} hat dich erwähnt', { name }), body: ticket.subject, ticketId: ticket.id }),
  )
  return messageId
}

export function addNote(ticketId: number, input: NoteInput, actor: Actor): number {
  return atomic(() => {
    const ticket = requireTicket(ticketId)
    const messageId = insertNote(ticket, input, actor, Date.now())
    if (actor.kind === 'user') {
      if (loadDraft(ticket.id, actor.id)?.mode === 'note') clearDraft(ticket.id, actor.id)
      setRead(ticket.id, actor.id, true)
    }
    touch(ticket.id)
    return messageId
  })
}

export function startConversation(input: StartInput, user: CurrentUser): number {
  return atomic(() => {
    const at = Date.now()
    const actor = asActor(user)
    const ticketId = createTicket(
      {
        subject: input.subject,
        contactId: upsertContact(input.to).id,
        channel: user.sessionId ? 'agent' : 'api',
        mailboxId: input.mailboxId,
        status: input.status ?? 'open',
        priority: input.priority,
        type: input.type,
        assigneeId: input.assigneeId === undefined ? user.id : input.assigneeId,
        teamId: input.teamId,
        tags: input.tags,
        cc: input.cc,
        createdAt: at,
        createdBy: user.id,
        ...(input.fields ? { fields: input.fields } : {}),
      },
      actor,
    )
    const ticket = getTicket(ticketId)!
    const messageId = input.send
      ? queueMail(ticket, { ...input, to: [input.to], user, at, sendAt: plannedTime(input.sendAt, user, at) })
      : insertNote(ticket, input, actor, at)
    setRead(ticketId, user.id, true)
    touch(ticketId)
    announceTicket(ticketId, messageId, actor)
    if (input.send) announceSent(ticketId, messageId)
    return ticketId
  })
}

export const firstMessage = (ticketId: number) => db.value<number>('SELECT MIN(id) FROM messages WHERE ticket_id = ?', ticketId)!

function rewind(message: MessageRow, undo: Undo) {
  const before = getTicket(message.ticket_id)!
  const row: Row = {}
  const reverted: string[] = []
  if (before.status === undo.next.status && undo.status !== undo.next.status) {
    Object.assign(row, undo.fields, { status: undo.status })
    reverted.push('status')
  }
  if (before.assignee_id === undo.next.assigneeId && undo.assigneeId !== undo.next.assigneeId) {
    row.assignee_id = undo.assigneeId
    reverted.push('assignee')
  }
  db.update('tickets', before.id, row)
  db.run(
    `DELETE FROM events WHERE ticket_id = ? AND user_id = ? AND created_at = ?
       AND type IN (SELECT value FROM json_each(?))`,
    before.id,
    message.user_id,
    message.created_at,
    reverted,
  )
  slaOnUpdate(before, getTicket(before.id)!)
}

export function cancelMessage(messageId: number, user: CurrentUser): Draft {
  return atomic(() => {
    const message = requireMessage(messageId)
    if (message.type !== 'outbound' || message.state !== 'queued') {
      fail(409, t('Die Nachricht ist schon unterwegs und lässt sich nicht mehr zurückholen.'))
    }
    const ticketId = message.ticket_id
    const undo = parseJson<Undo | null>(message.undo, null)
    const files = db.all<{ id: string }>('SELECT id FROM attachments WHERE message_id = ?', messageId)
    const started = loadDraft(ticketId, user.id)
    db.run('UPDATE attachments SET message_id = NULL WHERE message_id = ?', messageId)
    removeMessage(messageId)
    recomputeTicket(ticketId)
    if (undo?.ticketId === ticketId) rewind(message, undo)
    slaOnInbound(ticketId)
    saveDraft(ticketId, user.id, {
      mode: started?.mode === 'note' ? 'note' : (undo?.mode ?? 'reply'),
      html: message.html + (started?.html ?? ''),
      to: parseJson<Address[]>(message.recipients, []),
      cc: parseJson<Address[]>(message.cc, []),
      bcc: parseJson<Address[]>(message.bcc, []),
      attachments: [...files, ...(started?.attachments ?? [])].map(({ id }) => id),
    })
    touch(ticketId)
    return loadDraft(ticketId, user.id)!
  })
}

function setState(message: MessageRow, patch: Row & { state: MessageState }) {
  const { id: messageId, ticket_id: ticketId } = message
  db.update('messages', messageId, patch)
  afterCommit(() => hub.send({ type: 'message-state', ticketId, messageId, state: patch.state }))
}

export function sendNow(messageId: number): void {
  const message = requireMessage(messageId)
  if (message.state !== 'queued') fail(409, t('Diese Nachricht wartet nicht auf den Versand.'))
  db.update('messages', messageId, { send_at: Date.now() })
  touch(message.ticket_id)
}

export function retryMessage(messageId: number): void {
  atomic(() => {
    const message = requireMessage(messageId)
    if (message.state !== 'failed' && message.state !== 'bounced') fail(409, t('Diese Nachricht ist nicht fehlgeschlagen.'))
    setState(message, { state: 'queued', attempts: 0, error: null, send_at: Date.now(), undo: null })
    recomputeTicket(message.ticket_id)
    touch(message.ticket_id)
  })
}

export function deleteNote(messageId: number, user: CurrentUser): void {
  const hashes = atomic(() => {
    const message = requireMessage(messageId)
    if (message.type !== 'note') fail(409, t('Nur interne Notizen lassen sich löschen.'))
    if (message.user_id !== user.id && user.role === 'agent') {
      throw new HttpError(403, t('Du kannst nur deine eigenen Notizen löschen.'))
    }
    const files = db.all<{ hash: string }>('SELECT hash FROM attachments WHERE message_id = ?', messageId)
    removeMessage(messageId)
    recomputeTicket(message.ticket_id)
    touch(message.ticket_id)
    return files.map((file) => file.hash)
  })
  releaseFiles(hashes).catch((error: unknown) => console.error('Dateien konnten nicht gelöscht werden:', error))
}

export function markSending(messageId: number): void {
  setState(requireMessage(messageId), { state: 'sending' })
}

export function markSent(messageId: number): void {
  atomic(() => {
    const message = requireMessage(messageId)
    setState(message, { state: 'sent', sent_at: Date.now(), error: null, undo: null })
    recomputeTicket(message.ticket_id)
    if (!message.automatic) afterCommit(() => fireWebhooks('message.sent', message.ticket_id))
  })
}

const addressee = (message: MessageRow) => {
  const [first] = parseJson<Address[]>(message.recipients, [])
  return first?.name || first?.email || t('den Kunden')
}

export function markFailed(messageId: number, error: string, permanent: boolean): void {
  atomic(() => {
    const message = requireMessage(messageId)
    const attempts = message.attempts + 1
    const delay = permanent ? undefined : RETRY_DELAYS[message.attempts]
    if (delay !== undefined) {
      setState(message, { state: 'queued', attempts, error, send_at: Date.now() + delay })
      return
    }
    setState(message, { state: 'failed', attempts, error, undo: null })
    recomputeTicket(message.ticket_id)
    touch(message.ticket_id)
    if (message.automatic || !message.user_id) return
    notify([message.user_id], () => ({
      type: 'failed',
      title: t('Nachricht an {message} nicht verschickt', { message: addressee(message) }),
      body: getTicket(message.ticket_id)!.subject,
      ticketId: message.ticket_id,
    }))
  })
}

export function markBounced(rfcMessageId: string, recipient: string, reason: string): boolean {
  return atomic(() => {
    const message = db.get<MessageRow>(
      `SELECT * FROM messages WHERE message_id = ? AND type = 'outbound' ORDER BY id DESC LIMIT 1`,
      messageKey(rfcMessageId),
    )
    if (!message) return false
    const ticket = getTicket(message.ticket_id)!
    const [first] = parseJson<Address[]>(message.recipients, [])
    const email = recipient.trim().toLowerCase() || (first?.email ?? '')
    const known = db.value(
      `SELECT 1 FROM events WHERE ticket_id = ? AND type = 'bounce' AND created_at >= ?
         AND json_extract(data, '$.email') = ?`,
      ticket.id,
      message.sent_at ?? message.created_at,
      email,
    )
    if (known) return true
    setState(message, { state: 'bounced', error: reason, undo: null })
    addEvent(ticket.id, 'bounce', SYSTEM, { email, reason })
    recomputeTicket(ticket.id)
    touch(ticket.id)
    if (message.automatic || ticket.spam || ticket.deleted_at) return true
    reopenTicket(ticket.id, SYSTEM)
    notify(
      [message.user_id, ticket.assignee_id].filter((id) => id !== null),
      () => ({
        type: 'failed',
        title: t('Nachricht an {email} kam zurück', { email }),
        body: ticket.subject,
        ticketId: ticket.id,
      }),
    )
    return true
  })
}

const listChanged = (userId: number) => afterCommit(() => hub.send({ type: 'refresh', scope: 'tickets' }, [userId]), `drafts:${userId}`)

const isBlank = (draft: DraftInput) => !draft.attachments.length && !/<img\b/i.test(draft.html) && !htmlToText(draft.html).trim()

export function saveDraft(ticketId: number, userId: number, draft: DraftInput): void {
  const { id } = requireTicket(ticketId)
  if (isBlank(draft)) return clearDraft(id, userId)
  const html = cleanOutgoing(draft.html)
  const embedded = Array.from(html.matchAll(/\/api\/attachments\/([\w-]+)/g), (match) => match[1]!)
  const attachments = [...new Set([...draft.attachments, ...embedded])]
  atomic(() => {
    const known = db.value('SELECT 1 FROM drafts WHERE ticket_id = ? AND user_id = ?', id, userId)
    db.run(
      `INSERT INTO drafts (ticket_id, user_id, data, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (ticket_id, user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      id,
      userId,
      { ...draft, html, attachments },
      Date.now(),
    )
    db.run('UPDATE attachments SET ticket_id = ? WHERE message_id IS NULL AND id IN (SELECT value FROM json_each(?))', id, attachments)
    if (!known) listChanged(userId)
  })
}

export function clearDraft(ticketId: number, userId: number): void {
  if (db.run('DELETE FROM drafts WHERE ticket_id = ? AND user_id = ?', ticketId, userId).changes) listChanged(userId)
}

export function loadDraft(ticketId: number, userId: number): Draft | null {
  const row = db.get<{ data: string; updated_at: number }>(
    'SELECT data, updated_at FROM drafts WHERE ticket_id = ? AND user_id = ?',
    ticketId,
    userId,
  )
  if (!row) return null
  const draft = parseJson<DraftInput>(row.data, { mode: 'reply', html: '', to: [], cc: [], bcc: [], attachments: [] })
  const files = db.all<AttachmentRow>(
    'SELECT * FROM attachments WHERE id IN (SELECT value FROM json_each(?)) ORDER BY created_at, id',
    draft.attachments,
  )
  const embedded = (id: string) => draft.html.includes(`/api/attachments/${id}`)
  return {
    ...draft,
    attachments: files.map((file) => ({ ...toAttachment(file), inline: embedded(file.id) })),
    updatedAt: row.updated_at,
  }
}
