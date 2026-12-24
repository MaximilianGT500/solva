import { z } from 'zod'
import { body, idParam, text } from '../lib/http.ts'
import { removeView, saveView } from '../services/data.ts'
import { router } from './context.ts'
import { filter, sort } from './schemas.ts'

export const views = router()

const fields = { name: text(80), filter, sort, shared: z.boolean() }

views.post('/', async (c) => {
  const input = await body(c, z.object({ ...fields, sort: sort.default('recent'), shared: fields.shared.default(false) }))
  return c.json(saveView(null, input, c.get('user')))
})

views.patch('/:id', async (c) => {
  const input = await body(c, z.object(fields).partial())
  return c.json(saveView(idParam(c), input, c.get('user')))
})

views.delete('/:id', (c) => {
  removeView(idParam(c), c.get('user'))
  return c.json({ ok: true })
})
