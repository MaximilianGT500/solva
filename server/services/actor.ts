import type { CurrentUser } from '../lib/http.ts'

export type Actor =
  | { kind: 'user'; id: number; name: string }
  | { kind: 'contact'; id: number; name: string }
  | { kind: 'rule'; id: number; name: string }
  | { kind: 'system' }

export const SYSTEM: Actor = { kind: 'system' }

export const asActor = (user: CurrentUser): Actor => ({ kind: 'user', id: user.id, name: user.name })
