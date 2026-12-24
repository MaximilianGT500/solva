import type { EventType } from '../../shared/types.ts'
import { db } from '../db/index.ts'
import type { Actor } from './actor.ts'

interface Effect {
  key: string | null
  run: () => void
}

let queue: Effect[] | null = null

const execute = (run: () => void) => {
  try {
    run()
  } catch (error) {
    console.error(error)
  }
}

export function atomic<T>(work: () => T): T {
  if (queue) {
    const mark = queue.length
    try {
      return db.tx(work)
    } catch (error) {
      queue.length = mark
      throw error
    }
  }
  const effects: Effect[] = []
  queue = effects
  let result: T
  try {
    result = db.tx(work)
  } finally {
    queue = null
  }
  for (const effect of effects) execute(effect.run)
  return result
}

export function afterCommit(run: () => void, key: string | null = null) {
  if (!queue) return execute(run)
  if (key && queue.some((effect) => effect.key === key)) return
  queue.push({ key, run })
}

export function addEvent(ticketId: number, type: EventType, actor: Actor, data: Record<string, unknown> = {}, at = Date.now()): void {
  db.insert('events', {
    ticket_id: ticketId,
    type,
    user_id: actor.kind === 'user' ? actor.id : null,
    source: actor.kind,
    source_name: actor.kind === 'system' ? null : actor.name,
    data,
    created_at: at,
  })
}
