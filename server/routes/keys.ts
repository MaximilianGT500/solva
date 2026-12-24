import { z } from 'zod'
import { body, idParam, text } from '../lib/http.ts'
import { createKey, listKeys, removeKey } from '../services/auth.ts'
import { admins, peopleOnly, router } from './context.ts'

export const keys = router()

keys.use(admins, peopleOnly)

keys.get('/', (c) => c.json(listKeys()))

keys.post('/', async (c) => {
  const { name } = await body(c, z.object({ name: text(80) }))
  return c.json(createKey(name, c.get('user')))
})

keys.delete('/:id', (c) => {
  removeKey(idParam(c), c.get('user'))
  return c.json({ ok: true })
})
