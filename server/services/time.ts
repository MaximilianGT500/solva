import { t } from '../../shared/text.ts'
import type { TimeEntry } from '../../shared/types.ts'
import { db } from '../db/index.ts'
import { HttpError, notFound, type CurrentUser } from '../lib/http.ts'
import { requireTicket, touch } from './tickets.ts'
import { atomic } from './events.ts'

interface EntryRow {
  id: number
  user_id: number | null
  name: string | null
  minutes: number
  note: string
  created_at: number
}

export const timeOf = (ticketId: number): TimeEntry[] =>
  db
    .all<EntryRow>(
      `SELECT e.id, e.user_id, u.name, e.minutes, e.note, e.created_at FROM time_entries e
       LEFT JOIN users u ON u.id = e.user_id WHERE e.ticket_id = ? ORDER BY e.created_at DESC, e.id DESC`,
      ticketId,
    )
    .map((row) => ({
      id: row.id,
      user: row.user_id === null ? null : { id: row.user_id, name: row.name ?? '' },
      minutes: row.minutes,
      note: row.note,
      createdAt: row.created_at,
    }))

export function addTime(ticketId: number, input: { minutes: number; note: string; at?: number | undefined }, user: CurrentUser): number {
  return atomic(() => {
    const { id } = requireTicket(ticketId)
    const entry = db.insert('time_entries', {
      ticket_id: id,
      user_id: user.id,
      minutes: input.minutes,
      note: input.note,
      created_at: input.at ?? Date.now(),
    })
    touch(id)
    return entry
  })
}

export function removeTime(ticketId: number, entryId: number, user: CurrentUser) {
  atomic(() => {
    const { id } = requireTicket(ticketId)
    const entry = db.get<{ user_id: number | null }>('SELECT user_id FROM time_entries WHERE id = ? AND ticket_id = ?', entryId, id)
    if (!entry) throw notFound(t('Der Zeiteintrag'))
    if (entry.user_id !== user.id && user.role === 'agent') {
      throw new HttpError(403, t('Zeiten von anderen löschen nur Administratoren.'))
    }
    db.run('DELETE FROM time_entries WHERE id = ?', entryId)
    touch(id)
  })
}
