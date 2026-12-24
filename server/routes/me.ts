import { languageIds } from '../../shared/text.ts'
import { z } from 'zod'
import { body, text } from '../lib/http.ts'
import {
  changePassword,
  disableTwoFactor,
  enableTwoFactor,
  endOtherSessions,
  endSession,
  listSessions,
  startTwoFactor,
} from '../services/auth.ts'
import { updateMe } from '../services/users.ts'
import { peopleOnly, router } from './context.ts'
import { cleanHtml, password } from './schemas.ts'

export const me = router()

const profileSchema = z.object({
  name: text(100).optional(),
  signature: cleanHtml.optional(),
  away: z.boolean().optional(),
  prefs: z
    .object({
      desktop: z.boolean(),
      sound: z.boolean(),
      notifyNew: z.boolean(),
      undoSeconds: z.number().int().min(0).max(60),
      afterSend: z.enum(['stay', 'next', 'list']),
      language: z.enum(languageIds),
    })
    .partial()
    .optional(),
})

me.patch('/', async (c) => c.json(updateMe(c.get('user'), await body(c, profileSchema))))

me.use(peopleOnly)

const secret = z.string().min(1).max(200)

me.post('/password', async (c) => {
  const input = await body(c, z.object({ current: secret, next: password }))
  await changePassword(c.get('user'), input.current, input.next)
  return c.json({ ok: true })
})

me.post('/2fa/start', (c) => c.json(startTwoFactor(c.get('user'))))

me.post('/2fa/enable', async (c) => {
  const { code } = await body(c, z.object({ code: text(20) }))
  return c.json({ recovery: enableTwoFactor(c.get('user'), code) })
})

me.post('/2fa/disable', async (c) => {
  const input = await body(c, z.object({ password: secret }))
  await disableTwoFactor(c.get('user'), input.password)
  return c.json({ ok: true })
})

me.get('/sessions', (c) => c.json(listSessions(c.get('user'))))

me.delete('/sessions', (c) => {
  endOtherSessions(c.get('user'))
  return c.json({ ok: true })
})

me.delete('/sessions/:id', (c) => {
  endSession(c.get('user'), c.req.param('id'))
  return c.json({ ok: true })
})
