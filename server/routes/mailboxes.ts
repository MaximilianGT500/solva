import { z } from 'zod'
import { msg, t } from '../../shared/text.ts'
import type { Mailbox, MailboxInput, ServerSettings } from '../../shared/types.ts'
import { config } from '../config.ts'
import { db, type Row } from '../db/index.ts'
import type { MailboxRow } from '../db/rows.ts'
import { decrypt, encrypt } from '../lib/crypto.ts'
import { body, email, HttpError, idParam, notFound, text } from '../lib/http.ts'
import { discover } from '../mail/discover.ts'
import { engine, testConnection } from '../mail/engine.ts'
import { audit } from '../services/audit.ts'
import { listMailboxes } from '../services/data.ts'
import { getSettings, saveSettings } from '../services/settings.ts'
import { refreshAll } from '../services/users.ts'
import { admins, router } from './context.ts'
import { cleanHtml, id, requireKnown } from './schemas.ts'

export const mailboxes = router()

mailboxes.use(admins)

const SIGNATURE = msg('<p>Freundliche Grüße</p><p>{{agent.name}}<br>{{postfach.name}}</p>')
const AUTO_SUBJECT = msg('Wir haben Ihre Nachricht erhalten: {{ticket.betreff}}')
const AUTO_REPLY = [
  msg('<p>Guten Tag {{kunde.name}},</p>'),
  msg(
    '<p>vielen Dank für Ihre Nachricht. Ihre Anfrage hat die Nummer {{ticket.nummer}}. Wir melden uns so schnell wie möglich bei Ihnen.</p>',
  ),
  msg('<p>Möchten Sie etwas ergänzen? Antworten Sie einfach auf diese E-Mail.</p>'),
  msg('<p>Freundliche Grüße<br>{{postfach.name}}</p>'),
]

const imap = z.object({
  host: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .refine((value) => /^[a-z0-9_:.[\]-]+$/.test(value), msg('Gib nur den Namen des Servers ein, zum Beispiel imap.example.com.')),
  port: z.number().int().min(1).max(65_535),
  security: z.enum(['tls', 'starttls', 'none']),
  user: text(254),
  password: z.string().max(500).optional(),
})

const smtp = imap.extend({ user: z.string().trim().max(254) })

const connection = {
  name: text(100),
  email,
  imap,
  smtp,
  allowSelfSigned: z.boolean(),
}

const createSchema = z.object({
  ...connection,
  allowSelfSigned: connection.allowSelfSigned.default(false),
  importDays: z.number().int().min(0).max(3650).default(0),
})

const patchSchema = z
  .object({
    ...connection,
    folder: text(500),
    saveSent: z.boolean(),
    trackSent: z.boolean(),
    markSeen: z.boolean(),
    enabled: z.boolean(),
    signature: cleanHtml,
    autoReply: z.object({ enabled: z.boolean(), subject: z.string().trim().max(200), html: cleanHtml }).partial(),
    defaultAssignee: id.nullable(),
    defaultTeam: id.nullable(),
  })
  .partial()

function requireReal(what: string) {
  if (config.demo) {
    throw new HttpError(
      403,
      t('In der Demo kannst du {what}. Installiere Solva auf deinem Server, um dein echtes Konto zu verbinden.', { what }),
    )
  }
}

const find = (key: number) => {
  const row = db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', key)
  if (!row) throw notFound(t('Das Postfach'))
  return row
}

const present = (key: number): Mailbox => listMailboxes(true).find((mailbox) => mailbox.id === key)!

type Kind = 'imap' | 'smtp'

function missingPassword(kind: Kind, message = t('Gib das Passwort ein.')) {
  return new HttpError(422, message, { [`${kind}.password`]: message })
}

function requireSameServer(kind: Kind, value: ServerSettings & { password?: string }, row: MailboxRow) {
  if (value.password || value.host === row[`${kind}_host`]) return
  throw missingPassword(kind, t('Der Server hat sich geändert. Gib das Passwort noch einmal ein.'))
}

function storedPassword(kind: Kind, value: ServerSettings & { password?: string }, row: MailboxRow) {
  requireSameServer(kind, value, row)
  try {
    return decrypt(row[`${kind}_secret`])
  } catch {
    throw missingPassword(kind, t('Das gespeicherte Passwort lässt sich nicht mehr lesen. Gib es neu ein.'))
  }
}

function requireFree(address: string, key = 0) {
  if (db.value('SELECT id FROM mailboxes WHERE email = ? AND id <> ?', address, key)) {
    const message = t('Dieses Postfach ist schon verbunden.')
    throw new HttpError(409, message, { email: message })
  }
}

mailboxes.post('/discover', async (c) => {
  const input = await body(c, z.object({ email }))
  return c.json(await discover(input.email))
})

mailboxes.post('/test', async (c) => {
  requireReal(t('keine Verbindung testen'))
  const input = await body(c, createSchema.extend({ id: id.optional() }))
  const { id: known, ...rest } = input
  const row = known === undefined ? null : find(known)
  const reading = input.imap.password || (row && storedPassword('imap', input.imap, row))
  if (!reading) throw missingPassword('imap')
  const sending = input.smtp.password || (row ? storedPassword('smtp', input.smtp, row) : reading)
  const complete: MailboxInput = {
    ...rest,
    imap: { ...input.imap, password: reading },
    smtp: { ...input.smtp, password: sending },
  }
  return c.json(await testConnection(complete))
})

const serverRow = (kind: Kind, value: ServerSettings & { password?: string }): Row => ({
  [`${kind}_host`]: value.host,
  [`${kind}_port`]: value.port,
  [`${kind}_security`]: value.security,
  [`${kind}_user`]: value.user,
  [`${kind}_secret`]: value.password ? encrypt(value.password) : undefined,
})

mailboxes.post('/', async (c) => {
  requireReal(t('kein weiteres Postfach verbinden'))
  const input = await body(c, createSchema)
  const password = input.imap.password
  if (!password) throw missingPassword('imap')
  requireFree(input.email)
  const saved = db.insert('mailboxes', {
    name: input.name,
    email: input.email,
    ...serverRow('imap', input.imap),
    ...serverRow('smtp', { ...input.smtp, password: input.smtp.password || password }),
    allow_self_signed: input.allowSelfSigned,
    import_days: input.importDays,
    signature: t(SIGNATURE),
    auto_reply_subject: t(AUTO_SUBJECT),
    auto_reply_html: AUTO_REPLY.map((part) => t(part)).join(''),
    created_at: Date.now(),
  })
  audit(c.get('user').id, msg('Postfach verbunden'), input.email)
  engine.reload(saved)
  refreshAll()
  return c.json(present(saved))
})

mailboxes.patch('/:id', async (c) => {
  const row = find(idParam(c))
  const input = await body(c, patchSchema)
  if (input.imap || input.smtp || input.email) requireReal(t('keine Zugangsdaten ändern'))
  if (input.email) requireFree(input.email, row.id)
  if (input.imap) requireSameServer('imap', input.imap, row)
  if (input.smtp) requireSameServer('smtp', input.smtp, row)
  requireKnown('users', [input.defaultAssignee], 'defaultAssignee')
  requireKnown('teams', [input.defaultTeam], 'defaultTeam')
  const moved = input.imap && (input.imap.host !== row.imap_host || input.imap.user !== row.imap_user)
  const refiled = input.folder !== undefined && input.folder !== row.folder
  db.update('mailboxes', row.id, {
    name: input.name,
    email: input.email,
    ...(input.imap && serverRow('imap', input.imap)),
    ...(input.smtp && serverRow('smtp', input.smtp)),
    ...((moved || refiled) && { uid_validity: null, last_uid: 0 }),
    ...(moved && { sent_validity: null, sent_uid: 0 }),
    allow_self_signed: input.allowSelfSigned,
    folder: input.folder,
    save_sent: input.saveSent,
    track_sent: input.trackSent,
    mark_seen: input.markSeen,
    enabled: input.enabled,
    signature: input.signature,
    auto_reply: input.autoReply?.enabled,
    auto_reply_subject: input.autoReply?.subject,
    auto_reply_html: input.autoReply?.html,
    default_assignee: input.defaultAssignee,
    default_team: input.defaultTeam,
  })
  audit(c.get('user').id, msg('Postfach geändert'), input.email ?? row.email)
  engine.reload(row.id)
  refreshAll()
  return c.json(present(row.id))
})

mailboxes.delete('/:id', (c) => {
  const row = find(idParam(c))
  requireReal(t('kein Postfach entfernen'))
  engine.remove(row.id)
  db.run('DELETE FROM mailboxes WHERE id = ?', row.id)
  const { form } = getSettings()
  if (form.mailboxId === row.id) saveSettings({ form: { ...form, enabled: false, mailboxId: null } })
  audit(c.get('user').id, msg('Postfach entfernt'), row.email)
  refreshAll()
  return c.json({ ok: true })
})

mailboxes.post('/:id/sync', (c) => {
  engine.syncNow(find(idParam(c)).id)
  return c.json({ ok: true })
})

mailboxes.get('/:id/logs', (c) => c.json(engine.logs(find(idParam(c)).id)))
