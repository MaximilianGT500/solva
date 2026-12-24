import { DEFAULT_PREFS, type Notification, type Prefs } from '../../shared/types.ts'
import { db, parseJson } from '../db/index.ts'
import type { NotificationRow } from '../db/rows.ts'
import { hub } from '../lib/hub.ts'
import { speak } from '../lib/language.ts'
import { afterCommit } from './events.ts'
import { getSettings } from './settings.ts'

export interface NotificationInput {
  type: Notification['type']
  title: string
  body?: string
  ticketId?: number | null
}

const LIST_SIZE = 50

const toNotification = (row: NotificationRow): Notification => ({
  id: row.id,
  type: row.type as Notification['type'],
  title: row.title,
  body: row.body,
  ticketId: row.ticket_id,
  read: row.read_at !== null,
  createdAt: row.created_at,
})

export const newTicketWatchers = () =>
  db
    .all<{ id: number; prefs: string }>('SELECT id, prefs FROM users WHERE disabled = 0')
    .filter((user) => ({ ...DEFAULT_PREFS, ...parseJson<Partial<Prefs>>(user.prefs, {}) }).notifyNew)
    .map((user) => user.id)

const refresh = (userId: number) =>
  afterCommit(() => hub.send({ type: 'refresh', scope: 'notifications' }, [userId]), `notifications:${userId}`)

export function notify(userIds: number[], describe: () => NotificationInput): void {
  const users = db.all<{ id: number; prefs: string }>(
    'SELECT id, prefs FROM users WHERE disabled = 0 AND id IN (SELECT value FROM json_each(?))',
    [...new Set(userIds)],
  )
  for (const user of users) {
    const input = speak(parseJson<Partial<Prefs>>(user.prefs, {}).language ?? getSettings().language, describe)
    const row = {
      user_id: user.id,
      ticket_id: input.ticketId ?? null,
      type: input.type,
      title: input.title,
      body: input.body ?? '',
      read_at: null,
      created_at: Date.now(),
    }
    const notification = toNotification({ id: db.insert('notifications', row), ...row })
    afterCommit(() => hub.send({ type: 'notification', notification }, [user.id]))
  }
}

export function listNotifications(userId: number): { items: Notification[]; unread: number } {
  const rows = db.all<NotificationRow>(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    userId,
    LIST_SIZE,
  )
  const unread = db.value<number>('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL', userId)
  return { items: rows.map(toNotification), unread: unread ?? 0 }
}

export function markNotificationsRead(userId: number, ids?: number[]): void {
  const { changes } = ids
    ? db.run(
        `UPDATE notifications SET read_at = ?
         WHERE user_id = ? AND read_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
        Date.now(),
        userId,
        ids,
      )
    : db.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', Date.now(), userId)
  if (changes) refresh(userId)
}

export function markTicketNotificationsRead(userId: number, ticketId: number) {
  const { changes } = db.run(
    'UPDATE notifications SET read_at = ? WHERE user_id = ? AND ticket_id = ? AND read_at IS NULL',
    Date.now(),
    userId,
    ticketId,
  )
  if (changes) refresh(userId)
}
