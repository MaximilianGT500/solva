import { matchLanguage, t } from '../../shared/text.ts'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { config } from '../config.ts'
import { HttpError, type CurrentUser, type Env } from '../lib/http.ts'
import { speak } from '../lib/language.ts'
import { LOCAL_SESSION, SESSION_LIFETIME, userById, userByKey, userBySession, type Client } from '../services/auth.ts'
import { isAdmin } from '../services/data.ts'
import { getInternal, publicUrl, setInternal } from '../services/settings.ts'

export interface AppEnv extends Env {
  Bindings: Env['Bindings'] & { ip?: string }
}

export type Ctx = Context<AppEnv>
export type Guard = MiddlewareHandler<AppEnv>

export const router = () => new Hono<AppEnv>()

const COOKIE = 'solva_session'
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

export const clientOf = (c: Ctx): Client => ({ ip: c.env?.ip ?? '', agent: c.req.header('user-agent') ?? '' })

const forwarded = (c: Ctx, name: string) => (config.trustProxy && c.req.header(name)?.split(',')[0]?.trim()) || undefined

const hostOf = (c: Ctx) => forwarded(c, 'x-forwarded-host') ?? c.req.header('host') ?? new URL(c.req.url).host

function originMatches(c: Ctx, origin: string) {
  if (origin === publicUrl()) return true
  try {
    return new URL(origin).host === hostOf(c).toLowerCase()
  } catch {
    return false
  }
}

function sameOrigin(c: Ctx) {
  const site = c.req.header('sec-fetch-site')
  if (site) return site === 'same-origin' || site === 'none'
  const origin = c.req.header('origin')
  return origin ? originMatches(c, origin) : null
}

function requestOrigin(c: Ctx) {
  const origin = c.req.header('origin')
  if (origin && originMatches(c, origin)) return origin
  const scheme = forwarded(c, 'x-forwarded-proto') ?? new URL(c.req.url).protocol.slice(0, -1)
  return `${scheme}://${hostOf(c)}`
}

const ORIGIN = 'origin'

export const tokenLink = (origin: string, token: string) => `${origin}/einladung/${token}`
export const linkOrigin = (c: Ctx) => publicUrl() || requestOrigin(c)
export const knownOrigin = () => publicUrl() || getInternal(ORIGIN)

function sendCookie(c: Ctx, token: string) {
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: requestOrigin(c).startsWith('https://'),
    maxAge: SESSION_LIFETIME / 1000,
  })
}

export function signedIn(c: Ctx, token: string) {
  sendCookie(c, token)
  const { user } = userBySession(token, clientOf(c).ip)!
  if (isAdmin(user)) setInternal(ORIGIN, requestOrigin(c))
  return user
}

export const signedOut = (c: Ctx) => deleteCookie(c, COOKIE)

export const authenticate: Guard = async (c, next) => {
  const local = c.env?.trustedUser
  const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1]
  if (local) {
    const user = userById(local, LOCAL_SESSION)
    if (user) c.set('user', user)
  } else if (bearer) {
    const user = userByKey(bearer)
    if (!user) throw new HttpError(401, t('Der API-Schlüssel ist ungültig.'))
    c.set('user', user)
  } else {
    const token = getCookie(c, COOKIE)
    const trusted = sameOrigin(c)
    if (!SAFE.has(c.req.method) && (token ? !trusted : trusted === false)) {
      throw new HttpError(403, t('Diese Anfrage kommt von einer fremden Seite und wurde abgelehnt.'))
    }
    const session = token ? userBySession(token, clientOf(c).ip) : null
    if (token && session?.renewed) sendCookie(c, token)
    if (session) c.set('user', session.user)
  }
  await next()
}

export const inTheirLanguage: Guard = (c, next) => {
  const wanted = matchLanguage((c.req.header('accept-language') ?? '').split(','))
  return wanted ? speak(wanted, next) : next()
}

export const maybeUser = (c: Ctx) => (c.get('user') as CurrentUser | undefined) ?? null

export const members: Guard = async (c, next) => {
  if (!maybeUser(c)) throw new HttpError(401, t('Melde dich an, um weiterzumachen.'))
  await next()
}

export const admins: Guard = async (c, next) => {
  if (!isAdmin(c.get('user'))) throw new HttpError(403, t('Dafür brauchst du Administratorrechte.'))
  await next()
}

export const peopleOnly: Guard = async (c, next) => {
  if (!c.get('user').sessionId) throw new HttpError(403, t('Das geht nur in der App, nicht mit einem API-Schlüssel.'))
  await next()
}

export function paging(c: Ctx, fallback = 50, most = 100) {
  const read = (name: string, standard: number) => {
    const value = Number(c.req.query(name) ?? standard)
    return Number.isInteger(value) && value >= 0 ? value : standard
  }
  return { offset: read('offset', 0), limit: Math.min(Math.max(read('limit', fallback), 1), most) }
}

export function sendFile(c: Ctx, content: string, name: string, type: string) {
  c.header('Content-Type', type)
  c.header('Content-Disposition', disposition('attachment', name))
  return c.body(content)
}

export function disposition(kind: 'inline' | 'attachment', name: string) {
  const plain = name.replace(/[^\x20-\x7e]|["\\%]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
  return `${kind}; filename="${plain}"; filename*=UTF-8''${encoded}`
}

export const today = () => new Date().toISOString().slice(0, 10)
