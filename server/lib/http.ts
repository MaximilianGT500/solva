import type { Context } from 'hono'
import { z } from 'zod'
import type { Role } from '../../shared/domain.ts'
import { t, type Language } from '../../shared/text.ts'
import type { Prefs } from '../../shared/types.ts'

export interface CurrentUser {
  id: number
  name: string
  email: string
  role: Role
  signature: string
  away: boolean
  twoFactor: boolean
  prefs: Prefs
  language: Language
  sessionId: string | null
}

export interface Env {
  Variables: { user: CurrentUser }
  Bindings: { trustedUser?: number }
}

export class HttpError extends Error {
  status: 400 | 401 | 403 | 404 | 409 | 413 | 422 | 429 | 500
  fields: Record<string, string> | undefined

  constructor(status: HttpError['status'], message: string, fields?: Record<string, string>) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

export const notFound = (what: string) => new HttpError(404, t('{what} wurde nicht gefunden.', { what }))

const describe = (issue: z.core.$ZodIssue) => {
  if (issue.code === 'invalid_format' && issue.format === 'email') return t('Gib eine gültige E-Mail-Adresse ein.')
  if (issue.code === 'invalid_format' && issue.format === 'url') return t('Gib eine gültige Adresse mit https:// ein.')
  if (issue.code === 'too_small' && issue.origin === 'string') {
    return Number(issue.minimum) <= 1 ? t('Bitte ausfüllen.') : t('Mindestens {minimum} Zeichen.', { minimum: Number(issue.minimum) })
  }
  if (issue.code === 'too_big' && issue.origin === 'string') return t('Höchstens {maximum} Zeichen.', { maximum: Number(issue.maximum) })
  if (issue.code === 'custom') return t(issue.message)
  return t('Dieser Wert passt nicht.')
}

export function check<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const fields: Record<string, string> = {}
  for (const issue of result.error.issues) {
    const path = issue.path.join('.')
    fields[path] ??= describe(issue)
  }
  const [path, message] = Object.entries(fields)[0] ?? ['', t('Bitte prüfe deine Eingaben.')]
  throw new HttpError(422, path ? `${message}` : t('Bitte prüfe deine Eingaben.'), fields)
}

export async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let value: unknown
  try {
    value = await c.req.json()
  } catch {
    throw new HttpError(400, t('Die Anfrage enthält kein gültiges JSON.'))
  }
  return check(schema, value)
}

export function idParam(c: Context, name = 'id') {
  const value = Number(c.req.param(name))
  if (!Number.isInteger(value) || value < 1) throw notFound(t('Der Eintrag'))
  return value
}

export const email = z.string().trim().toLowerCase().pipe(z.email())
export const text = (max = 200) => z.string().trim().min(1).max(max)
export const addressSchema = z.object({ name: z.string().trim().max(200).default(''), email })
