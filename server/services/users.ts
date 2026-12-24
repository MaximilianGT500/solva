import { ACTIVE_STATUSES, type Role } from '../../shared/domain.ts'
import { msg, t } from '../../shared/text.ts'
import { DEFAULT_PREFS, type Me, type Prefs, type Team, type TeamMember } from '../../shared/types.ts'
import { getSettings } from './settings.ts'
import { db, parseJson } from '../db/index.ts'
import type { UserRow } from '../db/rows.ts'
import { HttpError, notFound, type CurrentUser } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { audit } from './audit.ts'

const OPEN_TICKETS = `status IN (${ACTIVE_STATUSES.map((status) => `'${status}'`).join(', ')}) AND spam = 0 AND deleted_at IS NULL AND merged_into IS NULL`

export const refreshAll = (scope = 'bootstrap') => hub.send({ type: 'refresh', scope })

export function getUser(id: number) {
  const row = db.get<UserRow>('SELECT * FROM users WHERE id = ?', id)
  if (!row) throw notFound(t('Das Teammitglied'))
  return row
}

const languageOf = (prefs: string) => parseJson<Partial<Prefs>>(prefs, {}).language ?? getSettings().language

export const toCurrent = (row: UserRow, sessionId: string | null): CurrentUser => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  signature: row.signature,
  away: Boolean(row.away),
  twoFactor: Boolean(row.totp_enabled),
  prefs: { ...DEFAULT_PREFS, ...parseJson<Partial<Prefs>>(row.prefs, {}) },
  language: languageOf(row.prefs),
  sessionId,
})

export function toMe({ sessionId: _session, ...me }: CurrentUser): Me {
  return me
}

export interface MePatch {
  name?: string
  signature?: string
  away?: boolean
  prefs?: Partial<Prefs>
}

export function updateMe(user: CurrentUser, patch: MePatch): Me {
  db.update('users', user.id, {
    name: patch.name,
    signature: patch.signature,
    away: patch.away,
    prefs: patch.prefs && { ...user.prefs, ...patch.prefs },
  })
  if (patch.name !== undefined || patch.away !== undefined) refreshAll()
  return toMe(toCurrent(getUser(user.id), user.sessionId))
}

function membership() {
  const teams = new Map<number, number[]>()
  const users = new Map<number, number[]>()
  for (const row of db.all<{ team_id: number; user_id: number }>('SELECT team_id, user_id FROM team_members')) {
    teams.set(row.team_id, [...(teams.get(row.team_id) ?? []), row.user_id])
    users.set(row.user_id, [...(users.get(row.user_id) ?? []), row.team_id])
  }
  return { teams, users }
}

function openBy(column: 'assignee_id' | 'team_id') {
  const rows = db.all<{ id: number; count: number }>(
    `SELECT ${column} AS id, COUNT(*) AS count FROM tickets WHERE ${OPEN_TICKETS} AND ${column} IS NOT NULL GROUP BY ${column}`,
  )
  return new Map(rows.map((row) => [row.id, row.count]))
}

export function listMembers(): TeamMember[] {
  const { users } = membership()
  const open = openBy('assignee_id')
  const online = hub.online()
  return db.all<UserRow>('SELECT * FROM users ORDER BY name COLLATE NOCASE, id').map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    away: Boolean(row.away),
    disabled: Boolean(row.disabled),
    pending: row.password === null,
    twoFactor: Boolean(row.totp_enabled),
    teams: users.get(row.id) ?? [],
    openTickets: open.get(row.id) ?? 0,
    lastSeenAt: online.has(row.id) ? Date.now() : row.last_seen_at,
    createdAt: row.created_at,
  }))
}

const memberById = (id: number) => {
  const found = listMembers().find((member) => member.id === id)
  if (!found) throw notFound(t('Das Teammitglied'))
  return found
}

function requireFreeEmail(email: string, id = 0) {
  if (db.value('SELECT id FROM users WHERE email = ? AND id <> ?', email, id)) {
    const message = t('Diese Adresse gehört schon zu einem Teammitglied.')
    throw new HttpError(409, message, { email: message })
  }
}

const describe = (row: { name: string; email: string }) => `${row.name} (${row.email})`

export function addMember(input: { name: string; email: string; role: Role }, by: CurrentUser) {
  requireFreeEmail(input.email)
  const id = db.insert('users', { ...input, created_at: Date.now() })
  audit(by.id, msg('Teammitglied eingeladen'), describe(input))
  refreshAll()
  return id
}

export interface MemberPatch {
  name?: string
  email?: string
  role?: Role
  disabled?: boolean
  away?: boolean
  teams?: number[]
  twoFactor?: false
}

function requireAllowed(row: UserRow, patch: MemberPatch, by: CurrentUser) {
  const self = row.id === by.id
  const role = patch.role !== undefined && patch.role !== row.role
  if (row.role === 'owner' && (role || patch.disabled)) {
    throw new HttpError(403, t('Der Inhaber behält immer vollen Zugriff.'))
  }
  if (role && patch.role === 'owner') throw new HttpError(403, t('Es gibt nur einen Inhaber.'))
  if (self && (role || patch.disabled)) {
    throw new HttpError(403, t('Du kannst dir den Zugriff nicht selbst entziehen. Bitte einen anderen Administrator darum.'))
  }
  if (self && patch.twoFactor === false) {
    throw new HttpError(403, t('Schalte deine Zwei-Faktor-Anmeldung in deinem Profil aus.'))
  }
  const personal = (patch.email !== undefined && patch.email !== row.email) || patch.twoFactor === false
  if (row.role === 'owner' && !self && personal) {
    throw new HttpError(403, t('Die Zugangsdaten des Inhabers kann nur der Inhaber selbst ändern.'))
  }
}

export function updateMember(id: number, patch: MemberPatch, by: CurrentUser): TeamMember {
  const row = getUser(id)
  requireAllowed(row, patch, by)
  if (patch.email !== undefined) requireFreeEmail(patch.email, id)
  db.tx(() => {
    db.update('users', id, {
      name: patch.name,
      email: patch.email,
      role: patch.role,
      disabled: patch.disabled,
      away: patch.away,
    })
    if (patch.twoFactor === false) {
      db.update('users', id, { totp_enabled: false, totp_secret: null, totp_last: 0, recovery: [] })
    }
    if (patch.disabled) db.run('DELETE FROM sessions WHERE user_id = ?', id)
    if (patch.disabled || (patch.email !== undefined && patch.email !== row.email)) {
      db.run('DELETE FROM tokens WHERE user_id = ?', id)
    }
    if (patch.teams) {
      db.run('DELETE FROM team_members WHERE user_id = ?', id)
      for (const team of new Set(patch.teams)) db.insert('team_members', { team_id: team, user_id: id })
    }
  })
  const action =
    patch.disabled === undefined || patch.disabled === Boolean(row.disabled)
      ? t('Teammitglied geändert')
      : patch.disabled
        ? t('Teammitglied deaktiviert')
        : t('Teammitglied aktiviert')
  audit(by.id, action, describe(getUser(id)))
  refreshAll()
  return memberById(id)
}

export function removeMember(id: number, by: CurrentUser) {
  const row = getUser(id)
  if (row.role === 'owner') throw new HttpError(403, t('Der Inhaber kann nicht entfernt werden.'))
  if (id === by.id) throw new HttpError(403, t('Du kannst dich nicht selbst entfernen.'))
  db.tx(() => {
    db.run('UPDATE views SET user_id = NULL WHERE user_id = ? AND shared = 1', id)
    db.run('UPDATE macros SET user_id = NULL WHERE user_id = ? AND shared = 1', id)
    db.run('DELETE FROM users WHERE id = ?', id)
  })
  audit(by.id, msg('Teammitglied entfernt'), describe(row))
  refreshAll()
  hub.send({ type: 'tickets' })
}

export function listTeams(): Team[] {
  const { teams } = membership()
  const open = openBy('team_id')
  return db.all<{ id: number; name: string }>('SELECT id, name FROM teams ORDER BY name').map((row) => ({
    ...row,
    members: teams.get(row.id) ?? [],
    openTickets: open.get(row.id) ?? 0,
  }))
}

export function saveTeam(id: number | null, input: { name?: string; members?: number[] }, by: CurrentUser): Team {
  const known = id === null ? null : db.get<{ name: string }>('SELECT name FROM teams WHERE id = ?', id)
  if (known === undefined) throw notFound(t('Das Team'))
  if (input.name !== undefined && db.value('SELECT id FROM teams WHERE name = ? AND id <> ?', input.name, id ?? 0)) {
    const message = t('Ein Team mit diesem Namen gibt es schon.')
    throw new HttpError(409, message, { name: message })
  }
  const saved = db.tx(() => {
    const team = id ?? db.insert('teams', { name: input.name })
    if (id !== null) db.update('teams', id, { name: input.name })
    if (input.members) {
      db.run('DELETE FROM team_members WHERE team_id = ?', team)
      for (const user of new Set(input.members)) db.insert('team_members', { team_id: team, user_id: user })
    }
    return team
  })
  audit(by.id, id === null ? msg('Team angelegt') : msg('Team geändert'), input.name ?? known?.name ?? '')
  refreshAll()
  return listTeams().find((team) => team.id === saved)!
}

export function removeTeam(id: number, by: CurrentUser) {
  const name = db.value<string>('SELECT name FROM teams WHERE id = ?', id)
  if (name === undefined) throw notFound(t('Das Team'))
  db.run('DELETE FROM teams WHERE id = ?', id)
  audit(by.id, msg('Team gelöscht'), name)
  refreshAll()
  hub.send({ type: 'tickets' })
}
