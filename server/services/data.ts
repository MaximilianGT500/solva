import { CHANNEL_LABELS, PRIORITY_LABELS, STATUS_LABELS, TYPE_LABELS, type Sort, type TagColor } from '../../shared/domain.ts'
import { zonedParts } from '../../shared/hours.ts'
import type { RuleAction, RuleCondition } from '../../shared/rules.ts'
import { t } from '../../shared/text.ts'
import type { Bootstrap, Macro, MacroActions, Mailbox, SavedView, TagWithCount, TicketFilter } from '../../shared/types.ts'
import { db, parseJson } from '../db/index.ts'
import type { MacroRow, MailboxRow, TagRow, TicketRow } from '../db/rows.ts'
import { csv } from '../lib/csv.ts'
import { HttpError, notFound, type CurrentUser } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { engine } from '../mail/engine.ts'
import { listFields } from './fields.ts'
import { getSettings, hasFixedUrl } from './settings.ts'
import { listMembers, listTeams, refreshAll } from './users.ts'

export const isAdmin = (user: CurrentUser) => user.role !== 'agent'

const NO_SERVER: Mailbox['imap'] = { host: '', port: 0, security: 'tls', user: '' }

function toMailbox(row: MailboxRow & { tickets: number }, admin: boolean): Mailbox {
  const state = row.enabled ? engine.status(row.id) : { status: 'paused' as const, detail: null }
  const server = (kind: 'imap' | 'smtp') =>
    admin
      ? { host: row[`${kind}_host`], port: row[`${kind}_port`], security: row[`${kind}_security`], user: row[`${kind}_user`] }
      : NO_SERVER
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    imap: server('imap'),
    smtp: server('smtp'),
    allowSelfSigned: Boolean(row.allow_self_signed),
    folder: row.folder,
    saveSent: Boolean(row.save_sent),
    trackSent: Boolean(row.track_sent),
    markSeen: Boolean(row.mark_seen),
    enabled: Boolean(row.enabled),
    signature: row.signature,
    autoReply: { enabled: Boolean(row.auto_reply), subject: row.auto_reply_subject, html: row.auto_reply_html },
    defaultAssignee: row.default_assignee,
    defaultTeam: row.default_team,
    status: state.status,
    statusDetail: admin ? state.detail : null,
    progress: ('progress' in state && state.progress) || null,
    lastSyncAt: row.last_sync_at,
    tickets: row.tickets,
    createdAt: row.created_at,
  }
}

export function listMailboxes(admin: boolean): Mailbox[] {
  const counts = new Map(
    db
      .all<{ id: number; count: number }>(
        'SELECT mailbox_id AS id, COUNT(*) AS count FROM tickets WHERE mailbox_id IS NOT NULL GROUP BY mailbox_id',
      )
      .map((row) => [row.id, row.count]),
  )
  return db
    .all<MailboxRow>('SELECT * FROM mailboxes ORDER BY name COLLATE NOCASE, id')
    .map((row) => toMailbox({ ...row, tickets: counts.get(row.id) ?? 0 }, admin))
}

const listTags = () =>
  db.all<TagWithCount>(
    `SELECT t.id, t.name, t.color, COUNT(k.id) AS tickets
     FROM tags t
     LEFT JOIN ticket_tags tt ON tt.tag_id = t.id
     LEFT JOIN tickets k ON k.id = tt.ticket_id AND k.spam = 0 AND k.deleted_at IS NULL AND k.merged_into IS NULL
     GROUP BY t.id ORDER BY t.name COLLATE NOCASE`,
  )

interface ViewRow {
  id: number
  name: string
  filter: string
  sort: Sort
  user_id: number | null
  shared: number
}

const toView = (row: ViewRow, user: CurrentUser): SavedView => ({
  id: row.id,
  name: row.name,
  filter: parseJson<TicketFilter>(row.filter, {}),
  sort: row.sort,
  shared: Boolean(row.shared),
  mine: row.user_id === user.id,
})

const listViews = (user: CurrentUser) =>
  db
    .all<ViewRow>('SELECT * FROM views WHERE user_id = ? OR shared = 1 ORDER BY position, name COLLATE NOCASE', user.id)
    .map((row) => toView(row, user))

const toMacro = (row: MacroRow, user: CurrentUser): Macro => ({
  id: row.id,
  title: row.title,
  html: row.html,
  actions: parseJson<MacroActions>(row.actions, {}),
  shared: Boolean(row.shared),
  mine: row.user_id === user.id,
  uses: row.uses,
  updatedAt: row.updated_at,
})

const listMacros = (user: CurrentUser) =>
  db
    .all<MacroRow>('SELECT * FROM macros WHERE user_id = ? OR shared = 1 ORDER BY title COLLATE NOCASE', user.id)
    .map((row) => toMacro(row, user))

export const bootstrap = (user: CurrentUser): Bootstrap => ({
  users: listMembers(),
  teams: listTeams(),
  tags: listTags(),
  mailboxes: listMailboxes(isAdmin(user)),
  views: listViews(user),
  macros: listMacros(user),
  fields: listFields(),
  settings: getSettings(),
  fixedUrl: hasFixedUrl,
})

interface Owned {
  user_id: number | null
  shared: number
}

function requireEditable<T extends Owned>(row: T | undefined, user: CurrentUser, what: string): T {
  if (!row || (row.user_id !== user.id && !row.shared)) throw notFound(what)
  if (row.user_id !== user.id && !isAdmin(user)) {
    throw new HttpError(403, t('{what} gehört jemand anderem. Ändern können das nur die Person selbst und Administratoren.', { what }))
  }
  return row
}

const editableView = (id: number, user: CurrentUser) =>
  requireEditable(db.get<ViewRow>('SELECT * FROM views WHERE id = ?', id), user, t('Die Ansicht'))

const editableMacro = (id: number, user: CurrentUser) =>
  requireEditable(db.get<MacroRow>('SELECT * FROM macros WHERE id = ?', id), user, t('Der Textbaustein'))

export interface ViewInput {
  name: string
  filter: TicketFilter
  sort: Sort
  shared: boolean
}

export function saveView(id: number | null, input: Partial<ViewInput>, user: CurrentUser): SavedView {
  if (id !== null) editableView(id, user)
  const saved =
    id ?? db.insert('views', { name: input.name, filter: input.filter, sort: input.sort, shared: input.shared, user_id: user.id })
  if (id !== null) db.update('views', id, { name: input.name, filter: input.filter, sort: input.sort, shared: input.shared })
  refreshAll()
  return toView(db.get<ViewRow>('SELECT * FROM views WHERE id = ?', saved)!, user)
}

export function removeView(id: number, user: CurrentUser) {
  editableView(id, user)
  db.run('DELETE FROM views WHERE id = ?', id)
  refreshAll()
}

export interface MacroInput {
  title: string
  html: string
  actions: MacroActions
  shared: boolean
}

export function saveMacro(id: number | null, input: Partial<MacroInput>, user: CurrentUser): Macro {
  if (id !== null) editableMacro(id, user)
  const values = { title: input.title, html: input.html, actions: input.actions, shared: input.shared, updated_at: Date.now() }
  const saved = id ?? db.insert('macros', { ...values, user_id: user.id })
  if (id !== null) db.update('macros', id, values)
  refreshAll()
  return toMacro(db.get<MacroRow>('SELECT * FROM macros WHERE id = ?', saved)!, user)
}

export function removeMacro(id: number, user: CurrentUser) {
  editableMacro(id, user)
  db.run('DELETE FROM macros WHERE id = ?', id)
  refreshAll()
}

export function countMacro(id: number, user: CurrentUser) {
  const changed = db.run('UPDATE macros SET uses = uses + 1 WHERE id = ? AND (user_id = ? OR shared = 1)', id, user.id).changes
  if (!changed) throw notFound(t('Der Textbaustein'))
}

const tagById = (id: number) => {
  const found = listTags().find((tag) => tag.id === id)
  if (!found) throw notFound(t('Das Tag'))
  return found
}

function tagsChanged() {
  refreshAll()
  hub.send({ type: 'tickets' })
}

export function saveTag(id: number | null, input: { name?: string; color?: TagColor }): TagWithCount {
  if (id !== null) tagById(id)
  if (input.name !== undefined && db.value('SELECT id FROM tags WHERE name = ? AND id <> ?', input.name, id ?? 0)) {
    const message = t('Ein Tag mit diesem Namen gibt es schon.')
    throw new HttpError(409, message, { name: message })
  }
  const saved = id ?? db.insert('tags', { name: input.name, color: input.color })
  if (id !== null) db.update('tags', id, { name: input.name, color: input.color })
  tagsChanged()
  return tagById(saved)
}

const isTagRef = (entry: RuleCondition | RuleAction) =>
  'field' in entry ? entry.field === 'tag' : entry.type === 'addTag' || entry.type === 'removeTag'

const swapIds = (ids: number[] | undefined, from: number, to: number | null) =>
  ids && [...new Set(ids.flatMap((id) => (id === from ? (to === null ? [] : [to]) : [id])))]

function replaceTag(from: number, to: number | null) {
  for (const row of db.all<{ id: number; actions: string }>('SELECT id, actions FROM macros')) {
    const actions = parseJson<MacroActions>(row.actions, {})
    if (actions.addTags?.includes(from))
      db.update('macros', row.id, { actions: { ...actions, addTags: swapIds(actions.addTags, from, to) } })
  }
  for (const row of db.all<{ id: number; filter: string }>('SELECT id, filter FROM views')) {
    const filter = parseJson<TicketFilter>(row.filter, {})
    if (filter.tag?.includes(from)) db.update('views', row.id, { filter: { ...filter, tag: swapIds(filter.tag, from, to) } })
  }
  if (to === null) return
  for (const row of db.all<{ id: number; conditions: string; actions: string }>('SELECT id, conditions, actions FROM rules')) {
    const swap = <T extends RuleCondition | RuleAction>(list: T[]) =>
      list.map((entry) => (isTagRef(entry) && entry.value === from ? { ...entry, value: to } : entry))
    db.update('rules', row.id, {
      conditions: swap(parseJson<RuleCondition[]>(row.conditions, [])),
      actions: swap(parseJson<RuleAction[]>(row.actions, [])),
    })
  }
}

function requireUnusedInRules(id: number, name: string) {
  for (const row of db.all<{ name: string; conditions: string; actions: string }>('SELECT name, conditions, actions FROM rules')) {
    const entries = [...parseJson<RuleCondition[]>(row.conditions, []), ...parseJson<RuleAction[]>(row.actions, [])]
    if (entries.some((entry) => isTagRef(entry) && entry.value === id)) {
      throw new HttpError(409, t('Die Regel „{name}“ benutzt das Tag „{name2}“. Ändere zuerst die Regel.', { name: row.name, name2: name }))
    }
  }
}

export function removeTag(id: number) {
  const { name } = tagById(id)
  requireUnusedInRules(id, name)
  db.tx(() => {
    replaceTag(id, null)
    db.run('DELETE FROM tags WHERE id = ?', id)
  })
  tagsChanged()
}

export function mergeTag(id: number, into: number): TagWithCount {
  tagById(id)
  tagById(into)
  if (id === into) throw new HttpError(422, t('Wähle ein anderes Tag als Ziel.'))
  db.tx(() => {
    db.run('INSERT OR IGNORE INTO ticket_tags (ticket_id, tag_id) SELECT ticket_id, ? FROM ticket_tags WHERE tag_id = ?', into, id)
    replaceTag(id, into)
    db.run('DELETE FROM tags WHERE id = ?', id)
  })
  tagsChanged()
  return tagById(into)
}

function moment(time: number | null) {
  if (time === null) return ''
  const { year, month, day, hour, minute } = zonedParts(time, getSettings().hours.timezone)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${two(day)}.${two(month)}.${year} ${two(hour)}:${two(minute)}`
}

interface TicketExportRow extends TicketRow {
  contact: string
  email: string
  organization: string | null
  mailbox: string | null
  assignee: string | null
  team: string | null
  tags: string | null
  minutes: number | null
  fields: string
}

export function ticketsCsv(ids: number[]) {
  const names = new Map(db.all<TagRow>('SELECT * FROM tags').map((tag) => [tag.id, tag.name]))
  const fields = listFields()
  const rows = db.all<TicketExportRow>(
    `SELECT t.*, c.name AS contact, c.email, o.name AS organization, m.name AS mailbox, u.name AS assignee, g.name AS team,
       (SELECT group_concat(tag_id) FROM ticket_tags WHERE ticket_id = t.id) AS tags,
       (SELECT SUM(minutes) FROM time_entries WHERE ticket_id = t.id) AS minutes,
       (SELECT json_group_object(field_id, value) FROM ticket_fields WHERE ticket_id = t.id) AS fields
     FROM tickets t
     JOIN contacts c ON c.id = t.contact_id
     LEFT JOIN organizations o ON o.id = c.organization_id
     LEFT JOIN mailboxes m ON m.id = t.mailbox_id
     LEFT JOIN users u ON u.id = t.assignee_id
     LEFT JOIN teams g ON g.id = t.team_id
     WHERE t.id IN (SELECT value FROM json_each(?)) ORDER BY t.id DESC`,
    ids,
  )
  return csv([
    [
      t('Nummer'),
      t('Betreff'),
      t('Status'),
      t('Priorität'),
      t('Typ'),
      t('Kanal'),
      t('Kunde'),
      'E-Mail',
      t('Organisation'),
      t('Postfach'),
      t('Zugewiesen an'),
      t('Team'),
      t('Tags'),
      t('Nachrichten'),
      t('Erstellt'),
      t('Erste Antwort'),
      t('Gelöst'),
      t('Letzte Nachricht'),
      t('Zeit in Minuten'),
      ...fields.map((field) => field.name),
    ],
    ...rows.map((row) => [
      row.id,
      row.subject,
      STATUS_LABELS[row.status],
      PRIORITY_LABELS[row.priority],
      row.type && TYPE_LABELS[row.type],
      CHANNEL_LABELS[row.channel],
      row.contact,
      row.email,
      row.organization,
      row.mailbox,
      row.assignee,
      row.team,
      (row.tags ?? '')
        .split(',')
        .flatMap((id) => names.get(Number(id)) ?? [])
        .join(', '),
      row.message_count,
      moment(row.created_at),
      moment(row.first_response_at),
      moment(row.solved_at),
      moment(row.last_message_at),
      row.minutes,
      ...fields.map((field) => parseJson<Record<string, string>>(row.fields, {})[field.id] ?? ''),
    ]),
  ])
}

interface ContactExportRow {
  name: string
  email: string
  phone: string
  title: string
  notes: string
  organization: string | null
  blocked: number
  tickets: number
  created_at: number
}

export function contactsCsv() {
  const rows = db.all<ContactExportRow>(
    `SELECT c.name, c.email, c.phone, c.title, c.notes, c.blocked, c.created_at, o.name AS organization,
       (SELECT COUNT(*) FROM tickets t WHERE t.contact_id = c.id AND t.merged_into IS NULL) AS tickets
     FROM contacts c LEFT JOIN organizations o ON o.id = c.organization_id
     ORDER BY c.name COLLATE NOCASE, c.id`,
  )
  return csv([
    [t('Name'), 'E-Mail', t('Telefon'), t('Position'), t('Organisation'), t('Notizen'), t('Blockiert'), t('Tickets'), t('Angelegt')],
    ...rows.map((row) => [
      row.name,
      row.email,
      row.phone,
      row.title,
      row.organization,
      row.notes,
      row.blocked ? t('Ja') : t('Nein'),
      row.tickets,
      moment(row.created_at),
    ]),
  ])
}

export interface Backup {
  stream: ReadableStream<Uint8Array>
  size: number
}

let makeBackup: (() => Promise<Backup>) | null = null

export const provideBackup = (source: () => Promise<Backup>) => {
  makeBackup = source
}

export function createBackup() {
  if (!makeBackup) throw new HttpError(404, t('Sicherungen gibt es nur auf deinem eigenen Server.'))
  return makeBackup()
}
