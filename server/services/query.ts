import {
  ACTIVE_STATUSES,
  BUILTIN_VIEWS,
  CHANNELS,
  DONE_STATUSES,
  PRIORITIES,
  PRIORITY_LABELS,
  SORTS,
  STATUS_LABELS,
  STATUSES,
  TICKET_TYPES,
  type BuiltinView,
  type Sort,
  type Status,
} from '../../shared/domain.ts'
import { t } from '../../shared/text.ts'
import type {
  Address,
  Counts,
  EventItem,
  EventType,
  MessageItem,
  PersonRef,
  SearchHit,
  SearchResult,
  SlaState,
  Tag,
  TicketDetail,
  TicketFilter,
  TicketListItem,
  TicketPage,
} from '../../shared/types.ts'
import { valuesOf } from './fields.ts'
import { timeOf } from './time.ts'
import { db, marks, parseJson, type Input } from '../db/index.ts'
import type { AttachmentRow, EventRow, MessageRow, TagRow, TicketRow, UserRow } from '../db/rows.ts'
import { notFound, type CurrentUser } from '../lib/http.ts'
import { cleanAddresses, contactSummary, likePattern } from './contacts.ts'
import { loadDraft, replyTarget, toAttachment } from './messages.ts'
import { currentTicket, foldText } from './tickets.ts'

interface Where {
  sql: string
  params: Input[]
}

interface Search {
  where: Where[]
  words: string[]
  number: number | null
}

interface ListRow extends TicketRow {
  contact_name: string
  contact_email: string
  assignee_name: string | null
  assignee_email: string | null
  team_name: string | null
  mailbox_name: string | null
  mailbox_email: string | null
  unread: number
  draft: number
  failed: number
}

const quoted = (list: readonly string[]) => list.map((entry) => `'${entry}'`).join(', ')

const ACTIVE = `t.status IN (${quoted(ACTIVE_STATUSES)})`
const DONE = `+t.status IN (${quoted(DONE_STATUSES)})`
const WAITING_FOR_US = `t.status IN ('new', 'open')`
const HIDES_SNOOZED: BuiltinView[] = ['mine', 'unassigned', 'open', 'pending', 'hold']
const LARGE_VIEWS: BuiltinView[] = ['solved', 'all', 'spam', 'trash']
const AWAKE = '(t.snoozed_until IS NULL OR t.snoozed_until <= ?)'
const SOON = 4 * 3_600_000
const NEVER = 9_000_000_000_000_000
const MARK_START = '\u0001'
const MARK_END = '\u0002'
const EXCERPT = 180
const EXCERPT_LEAD = 50
const HITS = 12
const PEOPLE = 6
const FREQUENT = 2000

const UNREAD = `(t.last_inbound_at IS NOT NULL AND COALESCE(
  t.last_inbound_at > (SELECT r.read_at FROM reads r WHERE r.ticket_id = t.id AND r.user_id = ?),
  t.imported = 0 AND ${ACTIVE}))`

const FAILED = `EXISTS (
  SELECT 1 FROM messages f WHERE f.ticket_id = t.id AND f.type = 'outbound' AND f.state IN ('failed', 'bounced')
    AND NOT EXISTS (
      SELECT 1 FROM messages s WHERE s.ticket_id = t.id AND s.type = 'outbound' AND s.state = 'sent'
        AND (s.created_at, s.id) > (f.created_at, f.id)))`

const MATCHES = 'SELECT rowid FROM search WHERE search MATCH ?'
const BY_MESSAGE = `SELECT ticket_id FROM messages WHERE id IN (${MATCHES})`
const BY_INDEX = `SELECT m.ticket_id FROM messages m INDEXED BY messages_ticket WHERE +m.id IN (${MATCHES})`

const ORDER: Record<Sort, string> = {
  recent: 't.last_message_at DESC, t.id DESC',
  oldest: 't.waiting_since IS NULL, t.waiting_since, t.last_message_at, t.id',
  created: 't.created_at DESC, t.id DESC',
  priority: `CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.last_message_at DESC, t.id DESC`,
  sla: `min(COALESCE(t.reply_due, ${NEVER}), COALESCE(t.solve_due, ${NEVER})), t.last_message_at DESC, t.id DESC`,
}

const plain = (value: string) => foldText(value).normalize('NFD').replace(/\p{M}/gu, '')
const spelled = (value: string) => foldText(value).replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
const begins = (name: string, value: string) => plain(name).startsWith(plain(value)) || spelled(name).startsWith(spelled(value))
const contains = (name: string, value: string) => plain(name).includes(plain(value))

const pick = <T extends string>(value: string | undefined, allowed: readonly T[]) => {
  const list = (value ?? '').split(',').filter((entry): entry is T => allowed.includes(entry as T))
  return list.length ? list : undefined
}

const pickRefs = <T extends string>(value: string | undefined, words: readonly T[]) => {
  const list = (value ?? '')
    .split(',')
    .map((entry) => (words.includes(entry as T) ? (entry as T) : Number(entry)))
    .filter((entry): entry is T | number => typeof entry === 'string' || (Number.isInteger(entry) && entry > 0))
  return list.length ? list : undefined
}

const pickIds = (value: string | undefined) => pickRefs<never>(value, [])

export function parseFilter(query: Record<string, string | undefined>): { filter: TicketFilter; sort: Sort } {
  return {
    filter: {
      view: pick(query.view, BUILTIN_VIEWS)?.[0],
      status: pick(query.status, STATUSES),
      priority: pick(query.priority, PRIORITIES),
      type: pick(query.type, TICKET_TYPES),
      channel: pick(query.channel, CHANNELS),
      assignee: pickRefs(query.assignee, ['me', 'none']),
      team: pickRefs(query.team, ['none']),
      tag: pickIds(query.tag),
      mailbox: pickIds(query.mailbox),
      contact: pickIds(query.contact)?.[0],
      organization: pickIds(query.organization)?.[0],
      sla: pick(query.sla, ['breached', 'soon'])?.[0],
      unread: query.unread === '1' || query.unread === 'true' || undefined,
      q: query.q?.trim() || undefined,
    },
    sort: pick(query.sort, SORTS)?.[0] ?? 'recent',
  }
}

const oneOf = (column: string, values: readonly Input[]): Where => ({
  sql: `${column} IN (${marks(values)})`,
  params: [...values],
})

const taggedWith = (ids: number[]): Where => ({
  sql: `t.id IN (SELECT ticket_id FROM ticket_tags WHERE tag_id IN (${marks(ids)}))`,
  params: ids,
})

function anyOf(list: Where[]): Where {
  return { sql: `(${list.map(({ sql }) => sql).join(' OR ')})`, params: list.flatMap(({ params }) => params) }
}

const withEmpty = (column: string, ids: number[], empty: boolean) =>
  anyOf([oneOf(column, ids), ...(empty ? [{ sql: `${column} IS NULL`, params: [] }] : [])])

const ENGLISH: Record<string, string> = { priority: 'prio', from: 'von', assigned: 'zugewiesen', mailbox: 'postfach', has: 'hat' }

function operator(key: string, value: string, user: CurrentUser): Where | null {
  switch (ENGLISH[key] ?? key) {
    case 'status':
      return oneOf(
        't.status',
        STATUSES.filter((id) => id === value || begins(STATUS_LABELS[id], value) || id.startsWith(value.toLowerCase())),
      )
    case 'prio':
    case 'priorität':
      return oneOf(
        't.priority',
        PRIORITIES.filter((id) => id === value || begins(PRIORITY_LABELS[id], value) || id.startsWith(value.toLowerCase())),
      )
    case 'tag': {
      const tags = db.all<TagRow>('SELECT * FROM tags')
      const exact = tags.filter((tag) => plain(tag.name) === plain(value))
      return taggedWith((exact.length ? exact : tags.filter((tag) => contains(tag.name, value))).map((tag) => tag.id))
    }
    case 'von': {
      const pattern = likePattern(value)
      return {
        sql: `t.contact_id IN (SELECT id FROM contacts WHERE name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\'
          UNION SELECT contact_id FROM contact_aliases WHERE email LIKE ? ESCAPE '\\')`,
        params: [pattern, pattern, pattern],
      }
    }
    case 'zugewiesen': {
      if (['ich', 'me'].includes(plain(value))) return oneOf('t.assignee_id', [user.id])
      if (['niemand', 'nobody', 'none'].includes(plain(value))) return { sql: 't.assignee_id IS NULL', params: [] }
      const users = db.all<UserRow>('SELECT id, name, email FROM users')
      return oneOf(
        't.assignee_id',
        users.filter((row) => contains(`${row.name} ${row.email}`, value)).map((row) => row.id),
      )
    }
    case 'postfach': {
      const mailboxes = db.all<PersonRef>('SELECT id, name, email FROM mailboxes')
      return oneOf(
        't.mailbox_id',
        mailboxes.filter((row) => contains(`${row.name} ${row.email}`, value)).map((row) => row.id),
      )
    }
    case 'hat':
      return ['Anhang', 'Anhänge', 'attachment'].some((word) => begins(word, value)) ? { sql: 't.attachment_count > 0', params: [] } : null
    default:
      return null
  }
}

const matchQuery = (words: string[]) =>
  words
    .map((word) =>
      foldText(word)
        .replace(/["\u0000-\u001f]/g, ' ')
        .trim(),
    )
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
    .map((word) => `"${word}"*`)
    .join(' ')

function textWhere(words: string[]): Where {
  const match = matchQuery(words)
  if (!match) return { sql: '0', params: [] }
  const hits = db.value<number>('SELECT COUNT(*) FROM search WHERE search MATCH ?', match) ?? 0
  return { sql: `t.id IN (${hits > FREQUENT ? BY_INDEX : BY_MESSAGE})`, params: [match] }
}

function parseSearch(q: string, user: CurrentUser): Search {
  const words: string[] = []
  const groups = new Map<string, Where[]>()
  const numbers: number[] = []
  for (const [token, key, phrase, word] of q.matchAll(/(?:(\p{L}+):)?(?:"([^"]*)"|([^\s"]+))/gu)) {
    const name = key?.toLowerCase()
    const found = name ? operator(name, (phrase ?? word ?? '').trim(), user) : null
    const number = /^#(\d{1,15})$/.exec(token)?.[1]
    if (found) groups.set(name!, [...(groups.get(name!) ?? []), found])
    else if (number) numbers.push(Number(number))
    else if (!/^(?:status|prio|priorität|priority|tag|von|from|zugewiesen|assigned|postfach|mailbox|hat|has):$/i.test(token))
      words.push(key ? token : (phrase ?? word ?? ''))
  }
  const where = [...groups.values()].map(anyOf)
  const plainNumber = words.length === 1 && /^\d{1,15}$/.test(words[0]!) ? Number(words[0]) : null
  const wanted = [...numbers, ...(plainNumber === null ? [] : [plainNumber])].map((id) => currentTicket(id)?.id ?? id)
  if (numbers.length) where.push(oneOf('t.id', wanted))
  if (words.length) {
    const text = textWhere(words)
    where.push(plainNumber === null ? text : anyOf([oneOf('t.id', wanted), text]))
  }
  return { where, words, number: wanted[0] ?? null }
}

const VIEW_WHERE: Partial<Record<BuiltinView, string>> = {
  unassigned: `t.assignee_id IS NULL AND ${WAITING_FOR_US}`,
  open: WAITING_FOR_US,
  pending: `t.status = 'pending'`,
  hold: `t.status = 'hold'`,
  solved: DONE,
}

function filterWhere(filter: TicketFilter, user: CurrentUser, now = Date.now()): Where {
  const view = filter.view ?? 'all'
  const list: Where[] = []
  const add = (sql: string, ...params: Input[]) => list.push({ sql, params })
  const search = filter.q?.trim()
  add('t.merged_into IS NULL')
  if (view === 'trash') add('t.deleted_at IS NOT NULL')
  else add(`t.deleted_at IS NULL AND t.spam = ${view === 'spam' ? 1 : 0}`)
  if (view === 'mine') add(`t.assignee_id = ? AND ${ACTIVE}`, user.id)
  if (view === 'snoozed') add('t.snoozed_until > ?', now)
  if (VIEW_WHERE[view]) add(VIEW_WHERE[view])
  if (HIDES_SNOOZED.includes(view) && !search) add(AWAKE, now)
  if (filter.status?.length) list.push(oneOf('t.status', filter.status))
  if (filter.priority?.length) list.push(oneOf('t.priority', filter.priority))
  if (filter.type?.length) list.push(oneOf('t.type', filter.type))
  if (filter.channel?.length) list.push(oneOf('t.channel', filter.channel))
  if (filter.mailbox?.length) list.push(oneOf('t.mailbox_id', filter.mailbox))
  if (filter.tag?.length) list.push(taggedWith(filter.tag))
  if (filter.assignee?.length) {
    const ids = filter.assignee.filter((entry) => entry !== 'none').map((entry) => (entry === 'me' ? user.id : entry))
    list.push(withEmpty('t.assignee_id', ids, filter.assignee.includes('none')))
  }
  if (filter.team?.length) {
    list.push(
      withEmpty(
        't.team_id',
        filter.team.filter((entry) => entry !== 'none'),
        filter.team.includes('none'),
      ),
    )
  }
  if (filter.contact) add('t.contact_id = ?', filter.contact)
  if (filter.organization) add('t.contact_id IN (SELECT id FROM contacts WHERE organization_id = ?)', filter.organization)
  if (filter.sla === 'breached') add('(t.reply_due <= ? OR t.solve_due <= ?)', now, now)
  if (filter.sla === 'soon') {
    const next = `min(COALESCE(t.reply_due, ${NEVER}), COALESCE(t.solve_due, ${NEVER}))`
    add(`(t.reply_due <= ? OR t.solve_due <= ?) AND ${next} > ?`, now + SOON, now + SOON, now)
  }
  if (filter.unread) add(UNREAD, user.id)
  if (search) list.push(...parseSearch(search, user).where)
  return { sql: list.map(({ sql }) => sql).join(' AND '), params: list.flatMap(({ params }) => params) }
}

const count = ({ sql, params }: Where) => db.value<number>(`SELECT COUNT(*) FROM tickets t WHERE ${sql}`, ...params) ?? 0

const person = (id: number | null, name: string | null, email: string | null): PersonRef | null =>
  id === null ? null : { id, name: name ?? '', email: email ?? '' }

const slaState = (row: TicketRow): SlaState => ({
  replyDue: row.reply_due,
  solveDue: row.solve_due,
  replyBreached: row.reply_breached === 1,
  solveBreached: row.solve_breached === 1,
  paused: row.solve_left !== null,
})

const toItem = (row: ListRow, tags: Tag[]): TicketListItem => ({
  id: row.id,
  subject: row.subject,
  snippet: row.snippet,
  status: row.status,
  priority: row.priority,
  type: row.type,
  channel: row.channel,
  contact: { id: row.contact_id, name: row.contact_name, email: row.contact_email },
  assignee: person(row.assignee_id, row.assignee_name, row.assignee_email),
  team: row.team_id === null ? null : { id: row.team_id, name: row.team_name ?? '' },
  mailbox: person(row.mailbox_id, row.mailbox_name, row.mailbox_email),
  tags,
  unread: row.unread === 1,
  draft: row.draft === 1,
  failed: row.failed === 1,
  lastFrom: row.last_from,
  messageCount: row.message_count,
  attachmentCount: row.attachment_count,
  snoozedUntil: row.snoozed_until,
  sla: slaState(row),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  lastMessageAt: row.last_message_at,
  spam: row.spam === 1,
  deleted: row.deleted_at !== null,
})

function loadItems(ids: number[], user: CurrentUser) {
  const rows = db.all<ListRow>(
    `SELECT t.*, c.name AS contact_name, c.email AS contact_email, u.name AS assignee_name, u.email AS assignee_email,
       g.name AS team_name, b.name AS mailbox_name, b.email AS mailbox_email, ${UNREAD} AS unread,
       EXISTS (SELECT 1 FROM drafts d WHERE d.ticket_id = t.id AND d.user_id = ?) AS draft, ${FAILED} AS failed
     FROM json_each(?) p
     CROSS JOIN tickets t ON t.id = p.value
     JOIN contacts c ON c.id = t.contact_id
     LEFT JOIN users u ON u.id = t.assignee_id
     LEFT JOIN teams g ON g.id = t.team_id
     LEFT JOIN mailboxes b ON b.id = t.mailbox_id
     ORDER BY p.key`,
    user.id,
    user.id,
    ids,
  )
  const tagRows = db.all<TagRow & { ticket_id: number }>(
    `SELECT k.ticket_id, g.id, g.name, g.color FROM ticket_tags k JOIN tags g ON g.id = k.tag_id
     WHERE k.ticket_id IN (SELECT value FROM json_each(?)) ORDER BY g.name COLLATE NOCASE`,
    ids,
  )
  const tags = Map.groupBy(tagRows, (tag) => tag.ticket_id)
  const tagsOf = (id: number): Tag[] => (tags.get(id) ?? []).map((tag) => ({ id: tag.id, name: tag.name, color: tag.color }))
  return rows.map((row) => ({ row, item: toItem(row, tagsOf(row.id)) }))
}

function findPage(where: Where, sort: Sort, offset: number, limit: number, counted: boolean) {
  const rows = db.all<{ id: number; total: number | null }>(
    `SELECT t.id, ${counted ? 'COUNT(*) OVER ()' : 'NULL'} AS total FROM tickets t
     WHERE ${where.sql} ORDER BY ${ORDER[sort]} LIMIT ? OFFSET ?`,
    ...where.params,
    limit,
    offset,
  )
  return { ids: rows.map((row) => row.id), total: rows[0]?.total ?? count(where) }
}

export function listTickets(filter: TicketFilter, sort: Sort, user: CurrentUser, offset: number, limit: number): TicketPage {
  const { ids, total } = findPage(filterWhere(filter, user), sort, offset, limit, Boolean(filter.q))
  const next = offset + ids.length
  return {
    items: loadItems(ids, user).map(({ item }) => item),
    total,
    nextOffset: ids.length && next < total ? next : null,
  }
}

export function ticketIds(filter: TicketFilter, user: CurrentUser): number[] {
  const { sql, params } = filterWhere(filter, user)
  return db.all<{ id: number }>(`SELECT t.id FROM tickets t WHERE ${sql} ORDER BY ${ORDER.recent}`, ...params).map((row) => row.id)
}

function countTogether(list: Where[]) {
  const columns = list.map(({ sql }, index) => `COUNT(*) FILTER (WHERE ${sql}) AS c${index}`)
  const row = db.get<Record<string, number>>(`SELECT ${columns.join(', ')} FROM tickets t`, ...list.flatMap(({ params }) => params))
  return list.map((_, index) => row?.[`c${index}`] ?? 0)
}

export function countViews(user: CurrentUser): Counts {
  const now = Date.now()
  const large = countTogether(LARGE_VIEWS.map((view) => filterWhere({ view }, user, now)))
  const builtin = Object.fromEntries(
    BUILTIN_VIEWS.map((view) => [
      view,
      LARGE_VIEWS.includes(view) ? large[LARGE_VIEWS.indexOf(view)] : count(filterWhere({ view }, user, now)),
    ]),
  ) as Counts['builtin']
  const views = db.all<{ id: number; filter: string }>('SELECT id, filter FROM views WHERE user_id = ? OR shared = 1', user.id)
  const custom = Object.fromEntries(
    views.map((view) => [String(view.id), count(filterWhere(parseJson<TicketFilter>(view.filter, {}), user, now))]),
  )
  const fresh = filterWhere({ status: ACTIVE_STATUSES, unread: true }, user, now)
  return { builtin, custom, unread: count({ sql: `${fresh.sql} AND ${AWAKE}`, params: [...fresh.params, now] }) }
}

interface MessageJoin extends MessageRow {
  user_name: string | null
  user_email: string | null
  contact_name: string | null
  contact_email: string | null
}

const authorKind = (row: MessageRow): MessageItem['authorKind'] => {
  if (row.type === 'inbound' || (row.type === 'note' && row.contact_id)) return 'contact'
  if (row.user_id || (row.type === 'outbound' && !row.automatic)) return 'user'
  return 'system'
}

const toMessage = (row: MessageJoin, files: AttachmentRow[]): MessageItem => ({
  kind: 'message',
  id: row.id,
  type: row.type,
  author: person(row.user_id, row.user_name, row.user_email) ?? person(row.contact_id, row.contact_name, row.contact_email),
  authorKind: authorKind(row),
  from: { name: row.from_name, email: row.from_email },
  to: parseJson<Address[]>(row.recipients, []),
  cc: parseJson<Address[]>(row.cc, []),
  bcc: parseJson<Address[]>(row.bcc, []),
  subject: row.subject,
  html: row.html,
  quoted: row.quoted,
  original: row.original,
  remoteImages: row.remote_images,
  automatic: row.automatic === 1,
  state: row.state,
  error: row.error,
  sendAt: row.state === 'queued' ? row.send_at : null,
  attachments: files.map(toAttachment),
  createdAt: row.created_at,
})

const toEvent = (row: EventRow & { user_name: string | null }): EventItem => ({
  kind: 'event',
  id: row.id,
  type: row.type as EventType,
  actor: row.user_id === null ? null : { id: row.user_id, name: row.user_name ?? '' },
  source: row.source,
  sourceName: row.source_name,
  data: parseJson<Record<string, unknown>>(row.data, {}),
  createdAt: row.created_at,
})

function timelineOf(ticketId: number) {
  const files = Map.groupBy(
    db.all<AttachmentRow>('SELECT * FROM attachments WHERE ticket_id = ? AND message_id IS NOT NULL ORDER BY created_at, rowid', ticketId),
    (file) => file.message_id,
  )
  const messages = db
    .all<MessageJoin>(
      `SELECT m.*, u.name AS user_name, u.email AS user_email, c.name AS contact_name, c.email AS contact_email
       FROM messages m LEFT JOIN users u ON u.id = m.user_id LEFT JOIN contacts c ON c.id = m.contact_id
       WHERE m.ticket_id = ? ORDER BY m.created_at, m.id`,
      ticketId,
    )
    .map((row) => toMessage(row, files.get(row.id) ?? []))
  const events = db
    .all<EventRow & { user_name: string | null }>(
      `SELECT e.*, u.name AS user_name FROM events e LEFT JOIN users u ON u.id = e.user_id
       WHERE e.ticket_id = ? ORDER BY e.created_at, e.id`,
      ticketId,
    )
    .map(toEvent)
  const rank = (item: MessageItem | EventItem) => (item.kind === 'event' && item.type === 'created' ? 0 : item.kind === 'message' ? 1 : 2)
  return [...messages, ...events].sort((left, right) => left.createdAt - right.createdAt || rank(left) - rank(right))
}

export function ticketDetail(id: number, user: CurrentUser): TicketDetail {
  const [found] = loadItems([id], user)
  if (!found) throw notFound(t('Das Ticket'))
  const { row, item } = found
  const followers = db.all<PersonRef>(
    `SELECT u.id, u.name, u.email FROM followers f JOIN users u ON u.id = f.user_id
     WHERE f.ticket_id = ? ORDER BY u.name COLLATE NOCASE`,
    id,
  )
  const replyTo = replyTarget(row)
  const guest = db.value<number>(
    `SELECT contact_id IS NOT ? FROM messages WHERE ticket_id = ? AND type = 'inbound' AND from_email = ?
     ORDER BY created_at DESC LIMIT 1`,
    row.contact_id,
    id,
    replyTo.email,
  )
  return {
    ...item,
    contact: contactSummary(row.contact_id),
    replyTo,
    cc: cleanAddresses([...parseJson<Address[]>(row.cc, []), ...(guest ? [item.contact] : [])], [replyTo.email]),
    followers: followers.map((follower) => ({ ...follower })),
    following: followers.some((follower) => follower.id === user.id),
    mergedInto: row.merged_into,
    followUpOf: row.follow_up_of,
    firstResponseAt: row.first_response_at,
    solvedAt: row.solved_at,
    survey: {
      score: row.survey_score,
      comment: row.survey_comment,
      answeredAt: row.survey_at,
      sentAt: row.survey_sent_at,
    },
    draft: loadDraft(id, user.id),
    fields: valuesOf(id),
    time: timeOf(id),
    timeline: timelineOf(id),
    related: db
      .all<{ id: number; subject: string; status: Status; createdAt: number }>(
        `SELECT id, subject, status, created_at AS createdAt FROM tickets
         WHERE contact_id = ? AND id <> ? AND merged_into IS NULL AND deleted_at IS NULL AND spam = 0
         ORDER BY created_at DESC, id DESC LIMIT 5`,
        row.contact_id,
        id,
      )
      .map((ticket) => ({ ...ticket })),
  }
}

const NOT_WORD = '[^\\p{L}\\p{N}]'

function wordPattern(words: string[]) {
  const terms = words
    .map((word) =>
      plain(word)
        .match(/[\p{L}\p{N}]+/gu)
        ?.join(`${NOT_WORD}+`),
    )
    .filter((term) => term !== undefined)
    .sort((left, right) => right.length - left.length)
  return terms.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.join('|')})`, 'gu') : null
}

function mapPlain(text: string) {
  let folded = ''
  const origin: number[] = []
  let position = 0
  for (const char of text) {
    const next = char < '\u0080' ? char.toLowerCase() : plain(char)
    for (let index = 0; index < next.length; index++) origin.push(position)
    folded += next
    position += char.length
  }
  origin.push(position)
  return { folded, origin }
}

function markHits(source: string, pattern: RegExp | null) {
  const text = source.replace(/[\s\u0001\u0002]+/g, ' ').trim()
  const { folded, origin } = pattern ? mapPlain(text) : { folded: '', origin: [] }
  const hits = pattern
    ? Array.from(folded.matchAll(pattern), (match) => ({
        from: origin[match.index]!,
        to: origin[match.index + match[0].length]!,
      }))
    : []
  const lead = Math.max(0, (hits[0]?.from ?? 0) - EXCERPT_LEAD)
  const start = lead ? text.indexOf(' ', lead) + 1 : 0
  const end = Math.min(text.length, start + EXCERPT)
  let output = start ? t('… ') : ''
  let position = start
  for (const { from, to } of hits) {
    if (from < position || to > end) continue
    output += `${text.slice(position, from)}${MARK_START}${text.slice(from, to)}${MARK_END}`
    position = to
  }
  return output + text.slice(position, end) + (end < text.length ? t('…') : '')
}

function excerpts(ids: number[], words: string[]) {
  const pattern = wordPattern(words)
  const best = new Map<number, { text: string; score: number }>()
  const rows = db.all<Pick<MessageRow, 'ticket_id' | 'text'>>(
    `SELECT ticket_id, text FROM messages WHERE ticket_id IN (SELECT value FROM json_each(?))
     ORDER BY created_at DESC, id DESC LIMIT 400`,
    ids,
  )
  for (const { ticket_id: id, text } of rows) {
    const score = pattern ? new Set(plain(text.slice(0, 100_000)).match(pattern)).size : 0
    if (score > (best.get(id)?.score ?? -1)) best.set(id, { text, score })
  }
  return (id: number) => markHits(best.get(id)?.text.slice(0, 100_000) ?? '', pattern)
}

type Hit = Omit<SearchHit, 'excerpt'>

const findHits = (where: Where, order: string, params: Input[], limit: number) =>
  db.all<Hit>(
    `SELECT t.id, t.subject, t.status, c.name AS contact, t.last_message_at AS lastMessageAt
     FROM tickets t JOIN contacts c ON c.id = t.contact_id
     WHERE ${where.sql} ORDER BY ${order} t.last_message_at DESC, t.id DESC LIMIT ?`,
    ...where.params,
    ...params,
    limit,
  )

export function searchAll(term: string, user: CurrentUser): SearchResult {
  const { words, number } = parseSearch(term, user)
  const patterns = words.map(likePattern)
  const all = (test: string) => patterns.map(() => `(${test})`).join(' AND ') || '0'
  const direct = number === null ? [] : findHits(oneOf('t.id', [number]), '', [], 1)
  const others = findHits(filterWhere({ q: term }, user), `(${all(`t.subject LIKE ? ESCAPE '\\'`)}) DESC,`, patterns, HITS)
  const tickets = [...direct, ...others.filter((hit) => hit.id !== number)].slice(0, HITS)
  const excerptOf = excerpts(
    tickets.map((ticket) => ticket.id),
    words,
  )
  return {
    tickets: tickets.map((ticket) => ({ ...ticket, excerpt: excerptOf(ticket.id) })),
    contacts: db.all<PersonRef>(
      `SELECT id, name, email FROM contacts WHERE ${all(`name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\'`)}
       ORDER BY COALESCE(last_seen_at, created_at) DESC LIMIT ?`,
      ...patterns.flatMap((pattern) => [pattern, pattern]),
      PEOPLE,
    ),
    organizations: db.all<{ id: number; name: string }>(
      `SELECT id, name FROM organizations WHERE ${all(`name LIKE ? ESCAPE '\\'`)} ORDER BY name LIMIT ?`,
      ...patterns,
      PEOPLE,
    ),
  }
}
