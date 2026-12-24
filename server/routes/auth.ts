import { z } from 'zod'
import { db } from '../db/index.ts'
import type { UserRow } from '../db/rows.ts'
import { body, email, text } from '../lib/http.ts'
import { limit } from '../lib/limit.ts'
import { appState, closeSession, demoLogin, issueToken, login, readToken, redeemToken, setup } from '../services/auth.ts'
import { getSettings } from '../services/settings.ts'
import { clientOf, knownOrigin, maybeUser, router, signedIn, signedOut, tokenLink } from './context.ts'
import { mailReset } from './mails.ts'
import { password } from './schemas.ts'

export const auth = router()

auth.get('/state', (c) => c.json(appState(maybeUser(c))))

const setupSchema = z.object({ workspace: text(80), name: text(100), email, password })

auth.post('/setup', async (c) => {
  const token = await setup(await body(c, setupSchema), clientOf(c))
  return c.json(appState(signedIn(c, token)))
})

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().min(1).max(200),
  code: z.string().trim().max(40).optional(),
})

auth.post('/login', async (c) => {
  const token = await login(await body(c, loginSchema), clientOf(c))
  return c.json(token ? appState(signedIn(c, token)) : { twoFactor: true })
})

auth.post('/demo', (c) => c.json(appState(signedIn(c, demoLogin(clientOf(c))))))

auth.post('/logout', (c) => {
  const session = maybeUser(c)?.sessionId
  if (session) closeSession(session)
  signedOut(c)
  return c.json({ ok: true })
})

auth.post('/forgot', async (c) => {
  const input = await body(c, z.object({ email }))
  const { ip } = clientOf(c)
  if (ip) limit(`forgot:${ip}`, 10, 60 * 60_000)
  limit(`forgot:${input.email}`, 3, 60 * 60_000)
  const user = db.get<UserRow>('SELECT * FROM users WHERE email = ? AND disabled = 0', input.email)
  const origin = knownOrigin()
  if (user && origin) void mailReset(user, tokenLink(origin, issueToken('reset', user.id)))
  return c.json({ ok: true })
})

auth.get('/token/:token', (c) => {
  const { kind, user } = readToken(c.req.param('token'))
  return c.json({ kind, name: user.name, email: user.email, workspace: getSettings().workspace })
})

auth.post('/token/:token', async (c) => {
  const input = await body(c, z.object({ password, name: text(100).optional() }))
  const token = await redeemToken(c.req.param('token'), input, clientOf(c))
  return c.json(appState(token ? signedIn(c, token) : null))
})
