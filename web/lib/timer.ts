import { persisted } from './store.ts'

export interface RunningTimer {
  ticket: number
  since: number
}

export const timer = persisted<RunningTimer | null>('timer', null)
export const startTimer = (ticket: number) => timer.set({ ticket, since: Date.now() })
export const elapsed = (since: number, now = Date.now()) => Math.max(1, Math.round((now - since) / 60_000))
