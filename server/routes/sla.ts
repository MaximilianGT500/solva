import { z } from 'zod'
import { PRIORITIES, type Priority } from '../../shared/domain.ts'
import { msg, t } from '../../shared/text.ts'
import { body, idParam, notFound, text } from '../lib/http.ts'
import { audit } from '../services/audit.ts'
import { listPolicies, removePolicy, savePolicy } from '../services/sla.ts'
import { admins, router } from './context.ts'
import { ids, requireKnown } from './schemas.ts'

export const sla = router()

sla.use(admins)

const minutes = z.number().int().min(1).max(525_600).nullable()
const targets = z.object({ reply: minutes, next: minutes, solve: minutes })

const schema = z.object({
  name: text(80),
  enabled: z.boolean().default(true),
  mailboxIds: ids.default([]),
  organizationIds: ids.default([]),
  targets: z.object(Object.fromEntries(PRIORITIES.map((priority) => [priority, targets])) as Record<Priority, typeof targets>),
})

function requireTargets(input: z.infer<typeof schema>) {
  requireKnown('mailboxes', input.mailboxIds, 'mailboxIds')
  requireKnown('organizations', input.organizationIds, 'organizationIds')
}

const find = (id: number) => {
  const policy = listPolicies().find((entry) => entry.id === id)
  if (!policy) throw notFound(t('Die SLA-Richtlinie'))
  return policy
}

sla.get('/', (c) => c.json(listPolicies()))

sla.post('/', async (c) => {
  const input = await body(c, schema)
  requireTargets(input)
  const policy = savePolicy(null, input)
  audit(c.get('user').id, msg('SLA-Richtlinie angelegt'), policy.name)
  return c.json(policy)
})

sla.patch('/:id', async (c) => {
  const { id, ...current } = find(idParam(c))
  const input = await body(
    c,
    z.preprocess((patch) => ({ ...current, ...(patch as object) }), schema),
  )
  requireTargets(input)
  const policy = savePolicy(id, input)
  audit(c.get('user').id, msg('SLA-Richtlinie geändert'), policy.name)
  return c.json(policy)
})

sla.delete('/:id', (c) => {
  const policy = find(idParam(c))
  removePolicy(policy.id)
  audit(c.get('user').id, msg('SLA-Richtlinie gelöscht'), policy.name)
  return c.json({ ok: true })
})
