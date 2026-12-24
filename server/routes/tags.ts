import { z } from 'zod'
import { TAG_COLORS } from '../../shared/domain.ts'
import { msg } from '../../shared/text.ts'
import { body, idParam } from '../lib/http.ts'
import { mergeTag, removeTag, saveTag } from '../services/data.ts'
import { router } from './context.ts'
import { id } from './schemas.ts'

export const tags = router()

const name = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => !/[,;]/.test(value), msg('Der Name darf kein Komma und kein Semikolon enthalten.'))
const color = z.enum(TAG_COLORS)

tags.post('/', async (c) => c.json(saveTag(null, await body(c, z.object({ name, color: color.default('gray') })))))

tags.patch('/:id', async (c) => {
  const input = await body(c, z.object({ name, color }).partial())
  return c.json(saveTag(idParam(c), input))
})

tags.delete('/:id', (c) => {
  removeTag(idParam(c))
  return c.json({ ok: true })
})

tags.post('/:id/merge', async (c) => {
  const { into } = await body(c, z.object({ into: id }))
  return c.json(mergeTag(idParam(c), into))
})
