import type { Address } from '../../shared/types.ts'
import { db, parseJson } from '../db/index.ts'
import type { ContactRow, MailboxRow, MessageRow, TicketRow } from '../db/rows.ts'
import { hub } from '../lib/hub.ts'
import { textToHtml } from '../mail/html.ts'
import type { Actor } from './actor.ts'
import { addressesOf, cleanAddresses, contactKey, domainOf, isNoReply, ownAddresses, upsertContact } from './contacts.ts'
import { afterCommit, atomic } from './events.ts'
import { mayWriteTo, messageKey, sendAutomatic } from './messages.ts'
import { newTicketWatchers, notify } from './notifications.ts'
import { isFreemailer } from './organizations.ts'
import { runRules } from './rules.ts'
import type { FieldValues } from './fields.ts'
import { getSettings } from './settings.ts'
import { slaOnInbound, slaOnReply } from './sla.ts'
import {
  activeUser,
  announceTicket,
  contactOf,
  createTicket,
  currentTicket,
  getTicket,
  insertMessage,
  reopenTicket,
  touch,
  updateTickets,
} from './tickets.ts'
import { fireWebhooks } from './webhooks.ts'

export interface InboundFile {
  name: string
  mime: string
  size: number
  hash: string
  cid: string | null
  inline: boolean
  id: string
}

export interface InboundMail {
  messageId: string
  inReplyTo: string | null
  references: string[]
  from: Address
  replyTo: Address | null
  to: Address[]
  cc: Address[]
  subject: string
  date: number
  html: string
  quoted: string | null
  original: string | null
  remoteImages: number
  text: string
  headers: string
  files: InboundFile[]
  automatic: boolean
  bulk: boolean
  spam: boolean
  urgent: boolean
}

export interface ReceiveOptions {
  mailbox: MailboxRow
  imported?: boolean
  outgoing?: boolean
}

interface Match {
  ticket: TicketRow
  after: number
}

interface Received {
  ticketId: number
  messageId: number
  created: boolean
}

const DAY = 86_400_000
const LATEST_LIVE = 7 * DAY
const IMPORT_SOLVED = 14 * DAY
const TICKET_KEY = /^<solva\.(\d+)\./i
const TICKET_TOKEN = /\[#(\d+)\]/g

const asContact = (contact: ContactRow): Actor => ({ kind: 'contact', id: contact.id, name: contact.name })

function senderOf(mail: InboundMail, own: Set<string>): Address {
  const { from, replyTo } = mail
  if (!replyTo || own.has(contactKey(replyTo)) || isNoReply(replyTo.email)) return from
  const domains = new Set([...own].map(domainOf).filter((domain) => !isFreemailer(domain)))
  return isNoReply(from.email) || domains.has(domainOf(from.email)) ? replyTo : from
}

function isInvolved(ticket: TicketRow, emails: string[]) {
  const wanted = new Set(emails)
  const listed = [...addressesOf(contactOf(ticket)), ...parseJson<Address[]>(ticket.cc, []).map(contactKey)]
  if (listed.some((email) => wanted.has(email))) return true
  return db
    .all<Pick<MessageRow, 'type' | 'from_email' | 'recipients' | 'cc'>>(
      `SELECT type, from_email, recipients, cc FROM messages WHERE ticket_id = ? AND type <> 'note'`,
      ticket.id,
    )
    .some((message) =>
      message.type === 'inbound'
        ? wanted.has(message.from_email)
        : [...parseJson<Address[]>(message.recipients, []), ...parseJson<Address[]>(message.cc, [])].some((address) =>
            wanted.has(contactKey(address)),
          ),
    )
}

function findTicket(mail: InboundMail, people: string[]): Match | null {
  const keys = [mail.inReplyTo, ...mail.references.toReversed()].filter((key) => key !== null).map(messageKey)
  const known = new Map(
    db
      .all<Pick<MessageRow, 'message_id' | 'ticket_id' | 'created_at'>>(
        'SELECT message_id, ticket_id, created_at FROM messages WHERE message_id IN (SELECT value FROM json_each(?))',
        keys,
      )
      .map((row) => [row.message_id, row]),
  )
  const hit = keys.map((key) => known.get(key)).find((row) => row !== undefined)
  const linked = hit && currentTicket(hit.ticket_id)
  if (linked) return linked.deleted_at ? null : { ticket: linked, after: hit.created_at + 1 }
  const numbers = [...keys.map((key) => TICKET_KEY.exec(key)?.[1]), ...Array.from(mail.subject.matchAll(TICKET_TOKEN), (match) => match[1])]
  for (const number of numbers) {
    const ticket = number && currentTicket(Number(number))
    if (ticket && !ticket.deleted_at && isInvolved(ticket, people)) return { ticket, after: ticket.created_at }
  }
  return null
}

function timeOf(mail: InboundMail, imported: boolean, after: number) {
  const now = Date.now()
  const date = Math.min(mail.date || now, now)
  if (imported) return date
  return Math.max(date < now - LATEST_LIVE ? now : date, after)
}

function participantsOf(mail: InboundMail, own: Set<string>) {
  if (mail.automatic || mail.bulk) return []
  const direct = [...mail.to, ...mail.cc].some((address) => own.has(contactKey(address)))
  return direct ? [...mail.to, ...mail.cc] : mail.cc
}

function storeMail(ticket: TicketRow, mail: InboundMail, sender: ContactRow | null, options: ReceiveOptions, at: number) {
  for (const file of mail.files) {
    db.insert('attachments', { ...file, ticket_id: ticket.id, created_at: at })
  }
  const { quoted, original, remoteImages, headers, automatic } = mail
  return insertMessage({
    ticketId: ticket.id,
    type: sender ? 'inbound' : 'outbound',
    userId: sender ? null : (db.value<number>('SELECT id FROM users WHERE email = ?', mail.from.email) ?? null),
    contactId: sender?.id ?? null,
    mailboxId: options.mailbox.id,
    from: sender ?? mail.from,
    to: cleanAddresses(mail.to),
    cc: cleanAddresses(mail.cc),
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    quoted,
    original,
    remoteImages,
    headers,
    messageId: messageKey(mail.messageId),
    inReplyTo: mail.inReplyTo && messageKey(mail.inReplyTo),
    refs: mail.references.map(messageKey),
    automatic,
    state: sender ? 'received' : 'sent',
    createdAt: at,
    attachments: mail.files.map((file) => file.id),
  })
}

let importNews = false

function announceImport() {
  if (importNews) return
  importNews = true
  setTimeout(() => {
    importNews = false
    hub.send({ type: 'tickets' })
  }, 2000)
}

function settleImport(ticketId: number) {
  const ticket = getTicket(ticketId)!
  const handled = db.value(`SELECT 1 FROM events WHERE ticket_id = ? AND type <> 'created' LIMIT 1`, ticketId)
  if (!ticket.imported || handled) return
  const old = ticket.last_message_at < Date.now() - IMPORT_SOLVED
  db.update('tickets', ticketId, {
    status: old ? 'solved' : ticket.last_from === 'contact' ? 'open' : 'pending',
    solved_at: old ? ticket.last_message_at : null,
  })
}

function markUnread(ticket: TicketRow, at: number) {
  if (ticket.imported) {
    db.run('INSERT OR IGNORE INTO reads (ticket_id, user_id, read_at) SELECT ?, id, 0 FROM users WHERE disabled = 0', ticket.id)
  }
  db.run('UPDATE reads SET read_at = min(read_at, ?) WHERE ticket_id = ?', at - 1, ticket.id)
}

function widenCircle(ticket: TicketRow, mail: InboundMail, sender: ContactRow, own: Set<string>) {
  const cc = parseJson<Address[]>(ticket.cc, [])
  const guest = sender.id === ticket.contact_id || mail.automatic ? [] : [sender]
  const known = [...addressesOf(contactOf(ticket)), ...own]
  const next = cleanAddresses([...cc, ...guest, ...participantsOf(mail, own)], known)
  if (JSON.stringify(next) !== ticket.cc) db.update('tickets', ticket.id, { cc: next })
}

function announceReply(ticketId: number, messageId: number, name: string, automatic: boolean) {
  afterCommit(() => runRules('message.received', ticketId, { messageId, automatic }))
  afterCommit(() => {
    const ticket = getTicket(ticketId)
    if (!ticket || ticket.spam || ticket.deleted_at) return
    fireWebhooks('message.received', ticketId)
    if (automatic) return
    const assignee = activeUser(ticket.assignee_id)
    const followers = db.all<{ user_id: number }>('SELECT user_id FROM followers WHERE ticket_id = ?', ticketId)
    notify([...(assignee ? [assignee] : newTicketWatchers()), ...followers.map((row) => row.user_id)], () => ({
      type: 'reply',
      title: `${name} hat geantwortet`,
      body: ticket.subject,
      ticketId,
    }))
  })
}

function receiveReply({ ticket, after }: Match, mail: InboundMail, sender: ContactRow, options: ReceiveOptions, own: Set<string>) {
  const at = timeOf(mail, options.imported ?? false, after)
  const messageId = storeMail(ticket, mail, sender, options, at)
  widenCircle(ticket, mail, sender, own)
  if (options.imported) {
    settleImport(ticket.id)
    announceImport()
    return messageId
  }
  markUnread(ticket, at)
  touch(ticket.id)
  if (ticket.spam) return messageId
  if (!mail.automatic) {
    reopenTicket(ticket.id, asContact(sender))
    slaOnInbound(ticket.id)
  }
  announceReply(ticket.id, messageId, sender.name, mail.automatic)
  return messageId
}

function receiveSent({ ticket, after }: Match, mail: InboundMail, options: ReceiveOptions) {
  const messageId = storeMail(ticket, mail, null, options, timeOf(mail, options.imported ?? false, after))
  if (options.imported) {
    settleImport(ticket.id)
    announceImport()
    return messageId
  }
  touch(ticket.id)
  if (mail.automatic || ticket.spam) return messageId
  if (ticket.status === 'new') updateTickets([ticket.id], { status: 'open' }, { kind: 'system' })
  if (getTicket(ticket.id)!.waiting_since === null) slaOnReply(ticket.id)
  afterCommit(() => runRules('message.sent', ticket.id, { messageId }))
  afterCommit(() => fireWebhooks('message.sent', ticket.id))
  return messageId
}

function answerAutomatically(ticketId: number, mailboxId: number | null) {
  afterCommit(() => {
    const mailbox = db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', mailboxId)
    const ticket = getTicket(ticketId)
    if (!mailbox?.auto_reply || !mailbox.auto_reply_html || !ticket || !mayWriteTo(ticket)) return
    sendAutomatic(ticketId, { html: mailbox.auto_reply_html, subject: mailbox.auto_reply_subject || undefined })
  })
}

function openTicket(mail: InboundMail, sender: ContactRow, options: ReceiveOptions, own: Set<string>, followUpOf: number | null): Received {
  const { mailbox, imported = false } = options
  const spam = mail.spam || sender.blocked === 1
  const at = timeOf(mail, imported, 0)
  const actor = asContact(sender)
  const ticketId = createTicket(
    {
      subject: mail.subject,
      contactId: sender.id,
      channel: 'email',
      mailboxId: mailbox.id,
      priority: mail.urgent ? 'high' : 'normal',
      assigneeId: spam ? null : mailbox.default_assignee,
      teamId: mailbox.default_team,
      cc: participantsOf(mail, own),
      createdAt: at,
      imported,
      spam,
      followUpOf,
    },
    actor,
  )
  const messageId = storeMail(getTicket(ticketId)!, mail, sender, options, at)
  if (imported) {
    settleImport(ticketId)
    announceImport()
  } else {
    touch(ticketId)
    if (!spam) {
      slaOnInbound(ticketId)
      announceTicket(ticketId, messageId, actor, mail.automatic)
      if (!mail.automatic && !mail.bulk) answerAutomatically(ticketId, mailbox.id)
    }
  }
  return { ticketId, messageId, created: true }
}

export function receiveMail(mail: InboundMail, options: ReceiveOptions): Received | null {
  return atomic(() => {
    if (db.value('SELECT 1 FROM messages WHERE message_id = ? LIMIT 1', messageKey(mail.messageId))) return null
    const own = ownAddresses()
    if (options.outgoing) {
      const match = findTicket(mail, [...mail.to, ...mail.cc].map(contactKey))
      return match && { ticketId: match.ticket.id, messageId: receiveSent(match, mail, options), created: false }
    }
    const address = senderOf(mail, own)
    const sender = { ...upsertContact(address), email: contactKey(address) }
    db.update('contacts', sender.id, {
      last_seen_at: Math.max(sender.last_seen_at ?? 0, Math.min(mail.date || Date.now(), Date.now())),
    })
    const match = findTicket(mail, [contactKey(address), contactKey(mail.from)])
    if (!match || (sender.blocked && !match.ticket.spam)) return openTicket(mail, sender, options, own, null)
    if (match.ticket.status === 'closed' && !mail.automatic && !options.imported && !match.ticket.spam) {
      return openTicket(mail, sender, options, own, match.ticket.id)
    }
    return { ticketId: match.ticket.id, messageId: receiveReply(match, mail, sender, options, own), created: false }
  })
}

export function receiveForm(input: {
  name: string
  email: string
  subject: string
  text: string
  files: string[]
  fields?: FieldValues
}): number {
  return atomic(() => {
    const { form } = getSettings()
    const mailbox = db.get<MailboxRow>('SELECT * FROM mailboxes ORDER BY id IS ? DESC, enabled DESC, id LIMIT 1', form.mailboxId)
    const sender = { ...upsertContact(input), email: contactKey(input) }
    const actor = asContact(sender)
    const spam = sender.blocked === 1
    const ticketId = createTicket(
      {
        subject: input.subject,
        contactId: sender.id,
        channel: 'form',
        ...(input.fields ? { fields: input.fields } : {}),
        mailboxId: mailbox?.id ?? null,
        assigneeId: spam ? null : mailbox?.default_assignee,
        teamId: mailbox?.default_team,
        spam,
      },
      actor,
    )
    const messageId = insertMessage({
      ticketId,
      type: 'inbound',
      contactId: sender.id,
      mailboxId: mailbox?.id ?? null,
      from: sender,
      to: mailbox ? [{ name: mailbox.name, email: mailbox.email }] : [],
      subject: input.subject,
      html: textToHtml(input.text),
      text: input.text,
      attachments: input.files,
    })
    db.update('contacts', sender.id, { last_seen_at: Date.now() })
    touch(ticketId)
    if (!spam) {
      slaOnInbound(ticketId)
      announceTicket(ticketId, messageId, actor)
      answerAutomatically(ticketId, mailbox?.id ?? null)
    }
    return ticketId
  })
}
