import { z } from 'zod'
import { ROLES } from '../../shared/domain.ts'
import { t } from '../../shared/text.ts'
import { body, email, HttpError, idParam, text } from '../lib/http.ts'
import { issueToken } from '../services/auth.ts'
import { addMember, getUser, removeMember, removeTeam, saveTeam, updateMember } from '../services/users.ts'
import { admins, linkOrigin, router, tokenLink, type Ctx } from './context.ts'
import { mailInvitation, mailReset } from './mails.ts'
import { ids, requireKnown } from './schemas.ts'

export const team = router()
export const teams = router()

team.use(admins)
teams.use(admins)

async function invite(c: Ctx, userId: number) {
  const user = getUser(userId)
  if (user.disabled) throw new HttpError(409, t('Dieser Zugang ist deaktiviert. Aktiviere ihn zuerst.'))
  if (user.role === 'owner') throw new HttpError(403, t('Den Zugang des Inhabers kann nur der Inhaber selbst zurücksetzen.'))
  const pending = user.password === null
  const link = tokenLink(linkOrigin(c), issueToken(pending ? 'invite' : 'reset', userId))
  const mailed = await (pending ? mailInvitation(user, link, c.get('user').name) : mailReset(user, link))
  return { link, mailed }
}

team.post('/', async (c) => {
  const input = await body(c, z.object({ name: text(100), email, role: z.enum(['admin', 'agent']).default('agent') }))
  const id = addMember(input, c.get('user'))
  return c.json({ id, ...(await invite(c, id)) })
})

const memberSchema = z
  .object({
    name: text(100),
    email,
    role: z.enum(ROLES),
    disabled: z.boolean(),
    away: z.boolean(),
    teams: ids,
    twoFactor: z.literal(false),
  })
  .partial()

team.patch('/:id', async (c) => {
  const input = await body(c, memberSchema)
  requireKnown('teams', input.teams ?? [])
  return c.json(updateMember(idParam(c), input, c.get('user')))
})

team.delete('/:id', (c) => {
  removeMember(idParam(c), c.get('user'))
  return c.json({ ok: true })
})

team.post('/:id/invite', async (c) => c.json(await invite(c, idParam(c))))

const teamSchema = z.object({ name: text(60), members: ids })

teams.post('/', async (c) => {
  const input = await body(c, teamSchema.extend({ members: ids.default([]) }))
  requireKnown('users', input.members)
  return c.json(saveTeam(null, input, c.get('user')))
})

teams.patch('/:id', async (c) => {
  const input = await body(c, teamSchema.partial())
  requireKnown('users', input.members ?? [])
  return c.json(saveTeam(idParam(c), input, c.get('user')))
})

teams.delete('/:id', (c) => {
  removeTeam(idParam(c), c.get('user'))
  return c.json({ ok: true })
})
