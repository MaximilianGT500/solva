import type { LiveEvent, Presence } from '../../shared/types.ts'

type Listener = (event: LiveEvent) => void

interface Seen extends Presence {
  at: number
}

const STALE = 45_000
const listeners = new Map<Listener, number>()
const rooms = new Map<number, Map<number, Seen>>()

const present = (ticketId: number): Presence[] =>
  [...(rooms.get(ticketId)?.values() ?? [])].map(({ id, name, state }) => ({ id, name, state }))

export const hub = {
  subscribe(userId: number, listener: Listener) {
    listeners.set(listener, userId)
    return () => {
      listeners.delete(listener)
      if ([...listeners.values()].includes(userId)) return
      for (const [ticketId, room] of rooms) {
        if (room.delete(userId)) hub.send({ type: 'presence', id: ticketId, users: present(ticketId) })
      }
    }
  },
  send(event: LiveEvent, userIds?: number[]) {
    for (const [listener, userId] of listeners) {
      if (!userIds || userIds.includes(userId)) listener(event)
    }
  },
  online: () => new Set(listeners.values()),
  presence: present,
  see(ticketId: number, user: { id: number; name: string }, state: Presence['state'] | 'left') {
    const room = rooms.get(ticketId) ?? new Map<number, Seen>()
    const before = room.get(user.id)?.state
    if (state === 'left') room.delete(user.id)
    else room.set(user.id, { id: user.id, name: user.name, state, at: Date.now() })
    if (room.size) rooms.set(ticketId, room)
    else rooms.delete(ticketId)
    if (before !== (state === 'left' ? undefined : state)) {
      hub.send({ type: 'presence', id: ticketId, users: present(ticketId) })
    }
  },
  prune() {
    const limit = Date.now() - STALE
    for (const [ticketId, room] of rooms) {
      let changed = false
      for (const [userId, seen] of room) {
        if (seen.at < limit) changed = room.delete(userId) || changed
      }
      if (!room.size) rooms.delete(ticketId)
      if (changed) hub.send({ type: 'presence', id: ticketId, users: present(ticketId) })
    }
  },
}
