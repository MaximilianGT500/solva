import { ACTIVE_STATUSES } from '../../shared/domain.ts'
import { msg, t } from '../../shared/text.ts'
import type { Address, ContactSummary, TicketDetail } from '../../shared/types.ts'
import { db, parseJson, type Input } from '../db/index.ts'
import type { AttachmentRow, ContactRow, MessageRow, TicketRow } from '../db/rows.ts'
import { HttpError, notFound, type CurrentUser } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { audit } from './audit.ts'
import { afterCommit, atomic } from './events.ts'
import { matchOrganization, organizationNamed } from './organizations.ts'
import { dropTickets, indexMessages, releaseFiles } from './tickets.ts'

export interface ContactInput {
  name?: string
  email?: string
  phone?: string
  title?: string
  notes?: string
  organizationId?: number | null
  blocked?: boolean
  aliases?: string[]
}

export interface ContactImportRow {
  email: string
  name?: string
  phone?: string
  title?: string
  notes?: string
  organization?: string
}

interface SummaryRow extends ContactRow {
  organization_name: string | null
  aliases: string
  tickets: number
  open: number
}

const COMPANY = /\b(?:gmbh|ag|kg|ohg|ug|gbr|se|ltd|llc|inc|co|e\.\s?[kv]\.?)(?:\W|$)/i
const NO_REPLY =
  /^(?:.*[-_.+])?(?:(?:no|not|do[-_.]?not|dont)[-_.]?reply|nicht[-_.]?antworten|keine[-_.]?antwort|mailer-daemon|postmaster|bounces?)(?:[-_.+].*)?@/i
const VALID_EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/
const COUNTED = 't.merged_into IS NULL AND t.deleted_at IS NULL AND t.spam = 0'
const ACTIVE = ACTIVE_STATUSES.map((status) => `'${status}'`).join(', ')

export const isNoReply = (email: string) => NO_REPLY.test(email)
export const contactKey = (address: { email: string }) => address.email.trim().toLowerCase()
export const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase()

export const ownAddresses = () => new Set(db.all<{ email: string }>('SELECT email FROM mailboxes').map((row) => row.email.toLowerCase()))

export function cleanAddresses(list: Address[], skip: Iterable<string> = []): Address[] {
  const seen = new Set(Array.from(skip, (email) => email.toLowerCase()))
  return list.flatMap((address) => {
    const email = contactKey(address)
    if (!email || seen.has(email)) return []
    seen.add(email)
    return [{ name: address.name.trim(), email }]
  })
}

export function replyAddress(message: Pick<MessageRow, 'headers' | 'from_name' | 'from_email'>): Address {
  const line = /^reply-to:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/im.exec(message.headers ?? '')?.[1] ?? ''
  const email = /[^\s@<>"',;:]+@[^\s@<>"',;:]+/.exec(line)?.[0].toLowerCase()
  const usable = email && !isNoReply(email) && !ownAddresses().has(email)
  return { name: message.from_name, email: usable ? email : message.from_email }
}

export const likePattern = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&').replace(/[^\x00-\x7f]/g, '_')}%`

export const searchWords = (value: string) => value.trim().split(/\s+/).filter(Boolean).slice(0, 10)

function nameFromEmail(email: string) {
  const local = email.slice(0, email.lastIndexOf('@')).split('+')[0]!
  const words = local
    .split(/[._-]+/)
    .map((word) => word.replace(/\d+/g, ''))
    .filter(Boolean)
  return words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join(' ') || email
}

function givenName(name: string) {
  const plain = name
    .replace(/[\u0000-\u001f\u007f\s]+/g, ' ')
    .replace(/^[\s"']+|[\s"']+$/g, '')
    .slice(0, 200)
  if (!plain || VALID_EMAIL.test(plain)) return ''
  const turned = /^([^,]+), ([^,]+)$/.exec(plain)
  return turned && !COMPANY.test(plain) ? `${turned[2]} ${turned[1]}` : plain
}

const personName = (name: string, email: string) => givenName(name) || nameFromEmail(email)

const announce = () =>
  afterCommit(() => {
    for (const scope of ['contacts', 'contact', 'tickets', 'ticket']) hub.send({ type: 'refresh', scope })
  }, 'contacts')

const describe = (contact: ContactRow) => `${contact.name} (${contact.email})`

function requireContact(id: number) {
  const contact = db.get<ContactRow>('SELECT * FROM contacts WHERE id = ?', id)
  if (!contact) throw notFound(t('Der Kunde'))
  return contact
}

const aliasesOf = (contactId: number) =>
  db.all<{ email: string }>('SELECT email FROM contact_aliases WHERE contact_id = ? ORDER BY email', contactId).map((row) => row.email)

export const addressesOf = (contact: ContactRow) => [contact.email.toLowerCase(), ...aliasesOf(contact.id)]

const findContact = (email: string) =>
  db.get<ContactRow>('SELECT * FROM contacts WHERE email = ?', email) ??
  db.get<ContactRow>('SELECT c.* FROM contact_aliases a JOIN contacts c ON c.id = a.contact_id WHERE a.email = ?', email)

export function upsertContact(address: Address): ContactRow {
  const email = contactKey(address)
  const name = givenName(address.name)
  const known = findContact(email)
  if (!known) {
    const id = db.insert('contacts', {
      name: name || nameFromEmail(email),
      email,
      organization_id: matchOrganization(email),
      created_at: Date.now(),
    })
    return requireContact(id)
  }
  if (!name || name === known.name || known.name !== nameFromEmail(known.email)) return known
  db.update('contacts', known.id, { name })
  indexMessages('t.contact_id', known.id)
  return { ...known, name }
}

const toSummary = (row: SummaryRow): ContactSummary => ({
  id: row.id,
  name: row.name,
  email: row.email,
  aliases: parseJson<string[]>(row.aliases, []),
  phone: row.phone,
  title: row.title,
  notes: row.notes,
  blocked: row.blocked === 1,
  organization: row.organization_id ? { id: row.organization_id, name: row.organization_name ?? '' } : null,
  ticketCount: row.tickets,
  openCount: row.open,
  createdAt: row.created_at,
  lastSeenAt: row.last_seen_at,
})

const summaries = (page: string, order: string, params: Input[]) =>
  db
    .all<SummaryRow>(
      `SELECT c.*, o.name AS organization_name,
         (SELECT json_group_array(email) FROM (SELECT email FROM contact_aliases WHERE contact_id = c.id ORDER BY email)) AS aliases,
         (SELECT COUNT(*) FROM tickets t WHERE t.contact_id = c.id AND ${COUNTED}) AS tickets,
         (SELECT COUNT(*) FROM tickets t WHERE t.contact_id = c.id AND ${COUNTED} AND t.status IN (${ACTIVE})) AS open
       FROM (${page}) p JOIN contacts c ON c.id = p.id LEFT JOIN organizations o ON o.id = c.organization_id
       ORDER BY ${order}`,
      ...params,
    )
    .map(toSummary)

export function contactSummary(id: number): ContactSummary {
  const [summary] = summaries('SELECT ? AS id', 'c.id', [id])
  if (!summary) throw notFound(t('Der Kunde'))
  return summary
}

export function listContacts(options: { q?: string; organization?: number; sort?: 'recent' | 'name'; offset: number; limit: number }): {
  items: ContactSummary[]
  total: number
  nextOffset: number | null
} {
  const where = ['1']
  const params: Input[] = []
  for (const word of searchWords(options.q ?? '')) {
    const pattern = likePattern(word)
    where.push(`(c.name LIKE ? ESCAPE '\\' OR c.email LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\'
      OR c.id IN (SELECT contact_id FROM contact_aliases WHERE email LIKE ? ESCAPE '\\')
      OR c.organization_id IN (SELECT id FROM organizations WHERE name LIKE ? ESCAPE '\\'))`)
    params.push(pattern, pattern, pattern, pattern, pattern)
  }
  if (options.organization) {
    where.push('c.organization_id = ?')
    params.push(options.organization)
  }
  const filter = `FROM contacts c WHERE ${where.join(' AND ')}`
  const order = options.sort === 'name' ? 'c.name COLLATE NOCASE, c.id' : 'COALESCE(c.last_seen_at, c.created_at) DESC, c.id DESC'
  const total = db.value<number>(`SELECT COUNT(*) ${filter}`, ...params) ?? 0
  const items = summaries(`SELECT c.id ${filter} ORDER BY ${order} LIMIT ? OFFSET ?`, order, [...params, options.limit, options.offset])
  const next = options.offset + items.length
  return { items, total, nextOffset: items.length && next < total ? next : null }
}

function requireFreeEmail(email: string, id: number | null, field: 'email' | 'aliases') {
  const owner = findContact(email)
  if (!owner || owner.id === id) return
  const message =
    owner.email.toLowerCase() === email
      ? t('{email} gehört schon zu {name}. Führe die beiden Kunden zusammen.', { email, name: owner.name })
      : t('{email} ist als weitere Adresse bei {name} hinterlegt. Entferne sie dort oder führe die beiden Kunden zusammen.', {
          email,
          name: owner.name,
        })
  throw new HttpError(409, message, { [field]: message })
}

function requireValidEmail(email: string | undefined, field: 'email' | 'aliases') {
  if (email && VALID_EMAIL.test(email)) return
  const message = t('Gib eine gültige E-Mail-Adresse ein.')
  throw new HttpError(422, message, { [field]: message })
}

function moveMainAddress(before: ContactRow, email: string) {
  const known = db.run('DELETE FROM contact_aliases WHERE email = ? AND contact_id = ?', email, before.id).changes
  if (known) db.insert('contact_aliases', { email: before.email.toLowerCase(), contact_id: before.id })
}

function setAliases(contact: ContactRow, list: string[]) {
  const emails = new Set(list.map((email) => email.trim().toLowerCase()).filter((email) => email !== contact.email.toLowerCase()))
  for (const email of emails) {
    requireValidEmail(email, 'aliases')
    requireFreeEmail(email, contact.id, 'aliases')
  }
  db.run('DELETE FROM contact_aliases WHERE contact_id = ?', contact.id)
  for (const email of emails) db.insert('contact_aliases', { email, contact_id: contact.id })
}

function requireOrganization(id: number | null | undefined) {
  if (id && !db.value('SELECT id FROM organizations WHERE id = ?', id)) throw notFound(t('Die Organisation'))
}

export function saveContact(id: number | null, input: ContactInput, user: CurrentUser): ContactSummary {
  return atomic(() => {
    const before = id === null ? null : requireContact(id)
    const email = input.email?.trim().toLowerCase()
    if (!before || email !== undefined) requireValidEmail(email, 'email')
    if (email) requireFreeEmail(email, id, 'email')
    requireOrganization(input.organizationId)
    const address = email ?? before!.email
    const organization =
      input.organizationId === undefined && !before?.organization_id && email ? matchOrganization(email) : input.organizationId
    const values = {
      name: input.name === undefined && before ? undefined : personName(input.name ?? '', address),
      email,
      phone: input.phone?.trim(),
      title: input.title?.trim(),
      notes: input.notes?.trim(),
      organization_id: organization,
      blocked: input.blocked,
    }
    const saved = before?.id ?? db.insert('contacts', { name: values.name, email, created_at: Date.now() })
    if (before && email && email !== before.email.toLowerCase()) moveMainAddress(before, email)
    db.update('contacts', saved, values)
    const after = requireContact(saved)
    if (input.aliases) setAliases(after, input.aliases)
    if (before && (before.name !== after.name || before.email !== after.email)) indexMessages('t.contact_id', saved)
    if (after.blocked !== (before?.blocked ?? 0)) {
      audit(user.id, after.blocked ? msg('Kunde blockiert') : msg('Kunde freigegeben'), describe(after))
    }
    announce()
    return contactSummary(saved)
  })
}

export function mergeContacts(source: number, into: number, user: CurrentUser): void {
  atomic(() => {
    const from = requireContact(source)
    const to = requireContact(into)
    if (from.id === to.id) throw new HttpError(422, t('Wähle einen anderen Kunden als Ziel.'))
    db.run('UPDATE tickets SET contact_id = ? WHERE contact_id = ?', to.id, from.id)
    db.run('UPDATE messages SET contact_id = ? WHERE contact_id = ?', to.id, from.id)
    db.update('contacts', to.id, {
      phone: to.phone || from.phone,
      title: to.title || from.title,
      notes: [to.notes, from.notes].filter(Boolean).join('\n'),
      organization_id: to.organization_id ?? from.organization_id,
      last_seen_at: Math.max(to.last_seen_at ?? 0, from.last_seen_at ?? 0) || null,
      created_at: Math.min(to.created_at, from.created_at),
    })
    db.run('UPDATE contact_aliases SET contact_id = ? WHERE contact_id = ?', to.id, from.id)
    db.run('DELETE FROM contacts WHERE id = ?', from.id)
    db.insert('contact_aliases', { email: from.email.toLowerCase(), contact_id: to.id })
    const tickets = db.all<Pick<TicketRow, 'id' | 'cc'>>(`SELECT id, cc FROM tickets WHERE contact_id = ? AND cc <> '[]'`, to.id)
    for (const ticket of tickets) {
      const cc = cleanAddresses(parseJson<Address[]>(ticket.cc, []), addressesOf(to))
      db.update('tickets', ticket.id, { cc })
    }
    indexMessages('t.contact_id', to.id)
    audit(user.id, msg('Kunden zusammengeführt'), `${describe(from)} in ${describe(to)}`)
    announce()
  })
}

const readable = (time: number | null) => (time === null ? null : new Date(time).toISOString())

export function exportContact(id: number): object {
  const contact = contactSummary(id)
  const tickets = db.all<TicketRow>('SELECT * FROM tickets WHERE contact_id = ? AND merged_into IS NULL ORDER BY id', id)
  const messagesOf = (ticketId: number) =>
    db.all<MessageRow>(`SELECT * FROM messages WHERE ticket_id = ? AND type <> 'note' ORDER BY created_at, id`, ticketId)
  const filesOf = (messageId: number) =>
    db.all<AttachmentRow>('SELECT * FROM attachments WHERE message_id = ? ORDER BY created_at, id', messageId)
  return {
    exportedAt: new Date().toISOString(),
    contact: {
      name: contact.name,
      email: contact.email,
      otherAddresses: contact.aliases,
      phone: contact.phone,
      title: contact.title,
      notes: contact.notes,
      organization: contact.organization?.name ?? null,
      blocked: contact.blocked,
      createdAt: readable(contact.createdAt),
      lastSeenAt: readable(contact.lastSeenAt),
    },
    tickets: tickets.map((ticket) => ({
      number: ticket.id,
      subject: ticket.subject,
      status: ticket.status,
      priority: ticket.priority,
      channel: ticket.channel,
      cc: parseJson<TicketDetail['cc']>(ticket.cc, []),
      createdAt: readable(ticket.created_at),
      solvedAt: readable(ticket.solved_at),
      survey: ticket.survey_score
        ? { score: ticket.survey_score, comment: ticket.survey_comment, answeredAt: readable(ticket.survey_at) }
        : null,
      messages: messagesOf(ticket.id).map((message) => ({
        direction: message.type === 'inbound' ? 'received' : 'sent',
        from: { name: message.from_name, email: message.from_email },
        to: parseJson<Address[]>(message.recipients, []),
        cc: parseJson<Address[]>(message.cc, []),
        subject: message.subject,
        text: message.text,
        date: readable(message.sent_at ?? message.created_at),
        attachments: filesOf(message.id).map(({ name, mime, size }) => ({ name, type: mime, size })),
      })),
    })),
  }
}

export async function removeContact(id: number, user: CurrentUser): Promise<void> {
  const hashes = atomic(() => {
    requireContact(id)
    const tickets = db.all<{ id: number }>('SELECT id FROM tickets WHERE contact_id = ?', id).map((row) => row.id)
    const dropped = dropTickets(tickets)
    db.run('DELETE FROM contacts WHERE id = ?', id)
    audit(user.id, msg('Kunde gelöscht'), t('Kunde {id}, gelöschte Tickets: {n}', { id, n: dropped.count }))
    announce()
    afterCommit(() => hub.send({ type: 'tickets' }))
    return dropped.hashes
  })
  await releaseFiles(hashes)
}

export function importContacts(rows: ContactImportRow[]): { created: number; updated: number; skipped: number } {
  return atomic(() => {
    const result = { created: 0, updated: 0, skipped: 0 }
    for (const row of rows) {
      const email = row.email.trim().toLowerCase()
      if (!VALID_EMAIL.test(email)) {
        result.skipped++
        continue
      }
      const before = findContact(email)
      const contact = before ?? upsertContact({ name: row.name ?? '', email })
      const values = {
        name: row.name?.trim() ? personName(row.name, email) : contact.name,
        phone: row.phone?.trim() || contact.phone,
        title: row.title?.trim() || contact.title,
        notes: row.notes?.trim() || contact.notes,
        organization_id: row.organization?.trim() ? organizationNamed(row.organization) : contact.organization_id,
      }
      const changed = (Object.keys(values) as (keyof typeof values)[]).some((key) => values[key] !== contact[key])
      if (changed) db.update('contacts', contact.id, values)
      if (before && values.name !== before.name) indexMessages('t.contact_id', contact.id)
      result[before ? (changed ? 'updated' : 'skipped') : 'created']++
    }
    if (result.created || result.updated) announce()
    return result
  })
}
