import { msg, t } from '../../shared/text.ts'
import { z } from 'zod'
import { body, idParam, notFound, text } from '../lib/http.ts'
import { audit } from '../services/audit.ts'
import { listWebhooks, removeWebhook, saveWebhook, testWebhook, WEBHOOK_EVENTS } from '../services/webhooks.ts'
import { admins, router } from './context.ts'

export const webhooks = router()

webhooks.use(admins)

const schema = z.object({
  name: text(80),
  url: z.url({ protocol: /^https?$/ }).max(2000),
  format: z.enum(['json', 'discord', 'slack']).default('json'),
  events: z
    .array(z.string())
    .max(50)
    .refine((list) => list.length > 0, msg('Wähle mindestens ein Ereignis.'))
    .refine((list) => list.every((event) => WEBHOOK_EVENTS.some((known) => known.id === event)), msg('Dieses Ereignis gibt es nicht.')),
  enabled: z.boolean().default(true),
})

const find = (id: number) => {
  const webhook = listWebhooks().find((entry) => entry.id === id)
  if (!webhook) throw notFound(t('Der Webhook'))
  return webhook
}

webhooks.get('/', (c) => c.json(listWebhooks()))

webhooks.post('/', async (c) => {
  const webhook = saveWebhook(null, await body(c, schema))
  audit(c.get('user').id, msg('Webhook angelegt'), webhook.name)
  return c.json(webhook)
})

webhooks.patch('/:id', async (c) => {
  const { id, name, url, format, events, enabled } = find(idParam(c))
  const current = { name, url, format, events, enabled }
  const webhook = saveWebhook(
    id,
    await body(
      c,
      z.preprocess((patch) => ({ ...current, ...(patch as object) }), schema),
    ),
  )
  audit(c.get('user').id, msg('Webhook geändert'), webhook.name)
  return c.json(webhook)
})

webhooks.delete('/:id', (c) => {
  const webhook = find(idParam(c))
  removeWebhook(webhook.id)
  audit(c.get('user').id, msg('Webhook gelöscht'), webhook.name)
  return c.json({ ok: true })
})

webhooks.post('/:id/test', async (c) => c.json(await testWebhook(find(idParam(c)).id)))
