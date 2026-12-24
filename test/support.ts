import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_PREFS, type Address, type Prefs } from '../shared/types.ts'
import type { Role } from '../shared/domain.ts'
import { db } from '../server/db/index.ts'
import type { MailboxRow } from '../server/db/rows.ts'
import { sqlite } from '../server/db/sqlite.ts'
import type { CurrentUser } from '../server/lib/http.ts'
import { storage } from '../server/lib/storage.ts'
import type { InboundMail, ReceiveOptions } from '../server/services/inbound.ts'
import { receiveMail } from '../server/services/inbound.ts'
import { forgetSettings } from '../server/services/settings.ts'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export const MIA: Address = { name: 'Mia Sommer', email: 'mia@kunde.example.org' }
export const LEA: Address = { name: 'Lea Winter', email: 'lea@winter.example.org' }

export function openDatabase() {
  db.open(sqlite(':memory:'))
  forgetSettings()
}

export function openStorage() {
  const folder = mkdtempSync(join(tmpdir(), 'solva-test-'))
  storage.use(folder)
  return () => rmSync(folder, { recursive: true, force: true })
}

export function addUser(name: string, role: Role = 'agent', prefs: Partial<Prefs> = {}): CurrentUser {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`
  const id = db.insert('users', { name, email, role, prefs, password: 'gesetzt', created_at: Date.now() })
  return {
    id,
    name,
    email,
    role,
    signature: '',
    away: false,
    twoFactor: false,
    language: 'de',
    prefs: { ...DEFAULT_PREFS, ...prefs },
    sessionId: 'sitzung',
  }
}

export function addMailbox(patch: Partial<MailboxRow> = {}): MailboxRow {
  const server = { host: 'mail.example.com', port: 993, security: 'tls', user: 'support', secret: 'x' }
  const row = Object.fromEntries(
    ['imap', 'smtp'].flatMap((kind) => Object.entries(server).map(([key, value]) => [`${kind}_${key}`, value])),
  )
  const id = db.insert('mailboxes', { name: 'Support', email: 'support@example.com', ...row, created_at: Date.now(), ...patch })
  return db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', id)!
}

let serial = 0

export function mail(patch: Partial<InboundMail> = {}): InboundMail {
  const text = patch.text ?? 'Guten Tag, ich habe eine Frage.'
  return {
    messageId: `<mail-${++serial}@kunde.example.org>`,
    inReplyTo: null,
    references: [],
    from: MIA,
    replyTo: null,
    to: [{ name: 'Support', email: 'support@example.com' }],
    cc: [],
    subject: 'Frage zur Rechnung',
    date: Date.now(),
    html: `<p>${text}</p>`,
    quoted: null,
    original: null,
    remoteImages: 0,
    text,
    headers: '',
    files: [],
    automatic: false,
    bulk: false,
    spam: false,
    urgent: false,
    ...patch,
  }
}

export function receive(patch: Partial<InboundMail>, options: ReceiveOptions) {
  const result = receiveMail(mail(patch), options)
  if (!result) throw new Error('Mail wurde verworfen')
  return result
}
