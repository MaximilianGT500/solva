import { z } from 'zod'
import { body } from '../lib/http.ts'
import { listNotifications, markNotificationsRead } from '../services/notifications.ts'
import { router } from './context.ts'
import { ids } from './schemas.ts'

export const notifications = router()

notifications.get('/', (c) => c.json(listNotifications(c.get('user').id)))

notifications.post('/read', async (c) => {
  const input = await body(c, z.object({ ids: ids.optional() }))
  markNotificationsRead(c.get('user').id, input.ids)
  return c.json({ ok: true })
})
