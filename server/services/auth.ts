import { language, msg, t } from '../../shared/text.ts'
import type { ApiKey, AppState, SessionInfo } from '../../shared/types.ts'
import { config } from '../config.ts'
import { db, parseJson } from '../db/index.ts'
import type { UserRow } from '../db/rows.ts'
import { base32, decrypt, encrypt, hashPassword, randomToken, sha256, totpSecret, totpVerify, verifyPassword } from '../lib/crypto.ts'
import { HttpError, notFound, type CurrentUser } from '../lib/http.ts'
import { clearLimit, limit } from '../lib/limit.ts'
import { audit } from './audit.ts'
import { installDefaults } from './defaults.ts'
import { getSettings, saveSettings } from './settings.ts'
import { getUser, refreshAll, toCurrent, toMe } from './users.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const RENEW_AFTER = 10 * MINUTE
export const SESSION_LIFETIME = 30 * DAY
export const LOCAL_SESSION = 'local'

export interface Client {
  ip: string
  agent: string
}

interface SessionRow {
  id: string
  user_id: number
  agent: string
  ip: string
  created_at: number
  last_seen_at: number
  expires_at: number
}

const hasUsers = () => db.value<number>('SELECT EXISTS (SELECT 1 FROM users)') === 1

export function appState(user: CurrentUser | null): AppState {
  return {
    setup: !hasUsers(),
    demo: config.demo,
    workspace: getSettings().workspace,
    me: user && toMe(user),
    canReset: db.value<number>('SELECT EXISTS (SELECT 1 FROM mailboxes WHERE enabled = 1)') === 1,
  }
}

export function userById(id: number, sessionId: string | null): CurrentUser | null {
  const row = db.get<UserRow>('SELECT * FROM users WHERE id = ? AND disabled = 0', id)
  return row ? toCurrent(row, sessionId) : null
}

function openSession(userId: number, client: Client) {
  const token = randomToken(32)
  const now = Date.now()
  db.insert('sessions', {
    id: sha256(token),
    user_id: userId,
    agent: client.agent.slice(0, 300),
    ip: client.ip,
    created_at: now,
    last_seen_at: now,
    expires_at: now + SESSION_LIFETIME,
  })
  db.update('users', userId, { last_seen_at: now })
  return token
}

const activeSession = (id: string) => db.get<SessionRow>('SELECT * FROM sessions WHERE id = ? AND expires_at > ?', id, Date.now())

export function userBySession(token: string, ip: string): { user: CurrentUser; renewed: boolean } | null {
  const session = activeSession(sha256(token))
  const user = session && userById(session.user_id, session.id)
  if (!user) return null
  const now = Date.now()
  const renewed = now - session.last_seen_at >= RENEW_AFTER
  if (renewed) {
    db.update('sessions', session.id, { last_seen_at: now, expires_at: now + SESSION_LIFETIME, ip: ip || undefined })
    db.update('users', user.id, { last_seen_at: now })
  }
  return { user, renewed }
}

export function isSignedIn(user: CurrentUser) {
  if (!userById(user.id, null)) return false
  return !user.sessionId || user.sessionId === LOCAL_SESSION || Boolean(activeSession(user.sessionId))
}

export const closeSession = (id: string) => db.run('DELETE FROM sessions WHERE id = ?', id)

const closeOthers = (userId: number, keep: string | null) => db.run('DELETE FROM sessions WHERE user_id = ? AND id IS NOT ?', userId, keep)

const loginLimit = (...who: string[]) => `login:${who.join(':')}`

export async function login(input: { email: string; password: string; code?: string }, client: Client) {
  if (client.ip) limit(loginLimit(client.ip), 50, 15 * MINUTE)
  limit(loginLimit(input.email, client.ip), 10, 15 * MINUTE)
  limit(loginLimit(input.email), 60, 15 * MINUTE)
  const row = db.get<UserRow>('SELECT * FROM users WHERE email = ?', input.email)
  const valid = await verifyPassword(input.password, row?.password ?? null)
  if (!row || !valid) throw new HttpError(401, t('E-Mail-Adresse oder Passwort stimmt nicht.'))
  if (row.disabled) throw new HttpError(403, t('Dein Zugang ist deaktiviert. Wende dich an einen Administrator.'))
  if (row.totp_enabled) {
    if (!input.code) return null
    if (!redeemCode(row.id, input.code)) throw new HttpError(401, t('Der Code stimmt nicht oder wurde schon benutzt.'))
  }
  clearLimit(loginLimit(input.email, client.ip))
  clearLimit(loginLimit(input.email))
  return openSession(row.id, client)
}

export async function setup(input: { workspace: string; name: string; email: string; password: string }, client: Client) {
  const taken = new HttpError(409, t('Solva ist schon eingerichtet. Melde dich an.'))
  if (hasUsers()) throw taken
  const password = await hashPassword(input.password)
  const id = db.tx(() => {
    if (hasUsers()) throw taken
    const owner = db.insert('users', {
      name: input.name,
      email: input.email,
      password,
      role: 'owner',
      prefs: { language: language() },
      created_at: Date.now(),
    })
    installDefaults(owner)
    audit(owner, msg('Solva eingerichtet'), input.workspace)
    return owner
  })
  saveSettings({ workspace: input.workspace, language: language() })
  return openSession(id, client)
}

export function demoLogin(client: Client) {
  const id = config.demo ? db.value<number>('SELECT id FROM users ORDER BY id LIMIT 1') : undefined
  if (!id) throw notFound(t('Die Demo'))
  return openSession(id, client)
}

async function requirePassword(user: CurrentUser, password: string, field: string) {
  limit(`password:${user.id}`, 10, 15 * MINUTE)
  if (!(await verifyPassword(password, getUser(user.id).password))) {
    const message = t('Das Passwort stimmt nicht.')
    throw new HttpError(422, message, { [field]: message })
  }
  clearLimit(`password:${user.id}`)
}

export async function changePassword(user: CurrentUser, current: string, next: string) {
  await requirePassword(user, current, 'current')
  const password = await hashPassword(next)
  db.tx(() => {
    db.update('users', user.id, { password })
    db.run('DELETE FROM tokens WHERE user_id = ?', user.id)
    closeOthers(user.id, user.sessionId)
    audit(user.id, msg('Passwort geändert'))
  })
}

export async function overridePassword(userId: number, next: string, keepTwoFactor: boolean) {
  const password = await hashPassword(next)
  db.tx(() => {
    db.update('users', userId, { password })
    if (!keepTwoFactor) disableCodes(userId)
    db.run('DELETE FROM tokens WHERE user_id = ?', userId)
    closeOthers(userId, null)
    audit(userId, msg('Passwort über die Konsole gesetzt'))
  })
}

const disableCodes = (userId: number) => db.update('users', userId, { totp_enabled: false, totp_secret: null, totp_last: 0, recovery: [] })

export function startTwoFactor(user: CurrentUser) {
  if (user.twoFactor) throw new HttpError(409, t('Die Zwei-Faktor-Anmeldung ist schon aktiv. Schalte sie zuerst aus.'))
  const secret = totpSecret()
  db.update('users', user.id, { totp_secret: encrypt(secret) })
  const issuer = getSettings().workspace
  const label = encodeURIComponent(`${issuer}:${user.email}`)
  return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}` }
}

function storedSecret(row: UserRow) {
  try {
    return row.totp_secret && decrypt(row.totp_secret)
  } catch {
    return null
  }
}

function verifyCode(row: UserRow, code: string) {
  const secret = storedSecret(row)
  const step = secret ? totpVerify(secret, code, row.totp_last) : null
  if (step !== null) db.update('users', row.id, { totp_last: step })
  return step !== null
}

const cleanCode = (code: string) => code.replace(/[\s-]/g, '').toUpperCase()

function redeemCode(userId: number, code: string) {
  const row = getUser(userId)
  const clean = cleanCode(code)
  if (/^\d{6}$/.test(clean)) return verifyCode(row, clean)
  const left = parseJson<string[]>(row.recovery, [])
  const hash = sha256(clean)
  if (!left.includes(hash)) return false
  db.update('users', userId, { recovery: left.filter((entry) => entry !== hash) })
  return true
}

const recoveryCode = () => {
  const text = base32(crypto.getRandomValues(new Uint8Array(8))).slice(0, 12)
  return text.replace(/(.{4})(?=.)/g, '$1-')
}

export function enableTwoFactor(user: CurrentUser, code: string) {
  limit(`code:${user.id}`, 10, 15 * MINUTE)
  const row = getUser(user.id)
  if (row.totp_enabled) throw new HttpError(409, t('Die Zwei-Faktor-Anmeldung ist schon aktiv.'))
  if (!row.totp_secret) throw new HttpError(409, t('Starte die Einrichtung noch einmal.'))
  if (!verifyCode(row, code)) {
    const message = t('Der Code stimmt nicht. Prüfe die Uhrzeit auf deinem Handy.')
    throw new HttpError(422, message, { code: message })
  }
  clearLimit(`code:${user.id}`)
  const recovery = Array.from({ length: 10 }, recoveryCode)
  db.update('users', user.id, { totp_enabled: true, recovery: recovery.map((entry) => sha256(cleanCode(entry))) })
  audit(user.id, msg('Zwei-Faktor-Anmeldung aktiviert'))
  refreshAll()
  return recovery
}

export async function disableTwoFactor(user: CurrentUser, password: string) {
  await requirePassword(user, password, 'password')
  disableCodes(user.id)
  audit(user.id, msg('Zwei-Faktor-Anmeldung ausgeschaltet'))
  refreshAll()
}

export type TokenKind = 'invite' | 'reset'

export function issueToken(kind: TokenKind, userId: number) {
  const token = randomToken()
  if (kind === 'invite') db.run('DELETE FROM tokens WHERE user_id = ? AND kind = ?', userId, kind)
  db.insert('tokens', {
    id: sha256(token),
    kind,
    user_id: userId,
    expires_at: Date.now() + (kind === 'invite' ? 7 * DAY : HOUR),
  })
  return token
}

export function readToken(token: string): { kind: TokenKind; user: UserRow } {
  const row = db.get<{ kind: TokenKind; user_id: number }>(
    'SELECT kind, user_id FROM tokens WHERE id = ? AND expires_at > ?',
    sha256(token),
    Date.now(),
  )
  const user = row && db.get<UserRow>('SELECT * FROM users WHERE id = ? AND disabled = 0', row.user_id)
  if (!user) throw new HttpError(404, t('Dieser Link ist ungültig oder abgelaufen. Lass dir einen neuen schicken.'))
  return { kind: row.kind, user }
}

export async function redeemToken(token: string, input: { password: string; name?: string }, client: Client) {
  readToken(token)
  const password = await hashPassword(input.password)
  const user = db.tx(() => {
    const found = readToken(token)
    db.run('DELETE FROM tokens WHERE user_id = ?', found.user.id)
    closeOthers(found.user.id, null)
    db.update('users', found.user.id, { password, name: found.kind === 'invite' ? input.name : undefined })
    audit(found.user.id, found.kind === 'invite' ? msg('Einladung angenommen') : msg('Passwort zurückgesetzt'))
    return found.user
  })
  clearLimit(loginLimit(user.email, client.ip))
  clearLimit(loginLimit(user.email))
  refreshAll()
  return user.totp_enabled ? null : openSession(user.id, client)
}

const BROWSERS: [RegExp, string][] = [
  [/Edg(?:e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Macintosh|Mac OS X/, 'Mac'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
]

function describeDevice(agent: string) {
  const match = (list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(agent))?.[1]
  return [match(BROWSERS), match(SYSTEMS)].filter(Boolean).join(t(' auf ')) || t('Unbekanntes Gerät')
}

export function listSessions(user: CurrentUser): SessionInfo[] {
  return db
    .all<SessionRow>(
      'SELECT * FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY id = ? DESC, last_seen_at DESC',
      user.id,
      Date.now(),
      user.sessionId,
    )
    .map((row) => ({
      id: row.id,
      current: row.id === user.sessionId,
      device: describeDevice(row.agent),
      ip: row.ip,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
    }))
}

export function endSession(user: CurrentUser, id: string) {
  if (!db.run('DELETE FROM sessions WHERE id = ? AND user_id = ?', id, user.id).changes) throw notFound(t('Die Sitzung'))
}

export const endOtherSessions = (user: CurrentUser) => closeOthers(user.id, user.sessionId)

export function userByKey(secret: string): CurrentUser | null {
  const key = db.get<{ id: number; user_id: number; last_used_at: number | null }>(
    'SELECT id, user_id, last_used_at FROM api_keys WHERE hash = ?',
    sha256(secret),
  )
  const user = key && userById(key.user_id, null)
  if (!user) return null
  const now = Date.now()
  if (now - (key.last_used_at ?? 0) >= MINUTE) db.update('api_keys', key.id, { last_used_at: now })
  return user
}

export const listKeys = () =>
  db.all<ApiKey>(
    `SELECT k.id, k.name, k.prefix, u.name AS user, k.created_at AS createdAt, k.last_used_at AS lastUsedAt
     FROM api_keys k JOIN users u ON u.id = k.user_id ORDER BY k.id DESC`,
  )

export function createKey(name: string, user: CurrentUser) {
  const secret = `sk_${randomToken()}`
  const id = db.insert('api_keys', {
    name,
    hash: sha256(secret),
    prefix: secret.slice(0, 10),
    user_id: user.id,
    created_at: Date.now(),
  })
  audit(user.id, msg('API-Schlüssel erstellt'), name)
  return { key: listKeys().find((key) => key.id === id)!, secret }
}

export function removeKey(id: number, user: CurrentUser) {
  const name = db.value<string>('SELECT name FROM api_keys WHERE id = ?', id)
  if (name === undefined) throw notFound(t('Der Schlüssel'))
  db.run('DELETE FROM api_keys WHERE id = ?', id)
  audit(user.id, msg('API-Schlüssel gelöscht'), name)
}
