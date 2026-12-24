import { z } from 'zod'
import { body, idParam, text } from '../lib/http.ts'
import { countMacro, removeMacro, saveMacro } from '../services/data.ts'
import { router } from './context.ts'
import { cleanHtml, id, ids, priority, requireKnown, status, ticketType } from './schemas.ts'

export const macros = router()

const fields = {
  title: text(120),
  html: cleanHtml,
  actions: z.object({ status, priority, type: ticketType, assign: z.union([id, z.literal('me')]), addTags: ids }).partial(),
  shared: z.boolean(),
}

const changes = z.object(fields).partial()
const complete = z.object({ ...fields, actions: fields.actions.default({}), shared: fields.shared.default(true) })

function requireTargets(input: z.infer<typeof changes>) {
  requireKnown('users', [input.actions?.assign])
  requireKnown('tags', input.actions?.addTags ?? [])
}

macros.post('/', async (c) => {
  const input = await body(c, complete)
  requireTargets(input)
  return c.json(saveMacro(null, input, c.get('user')))
})

macros.patch('/:id', async (c) => {
  const input = await body(c, changes)
  requireTargets(input)
  return c.json(saveMacro(idParam(c), input, c.get('user')))
})

macros.delete('/:id', (c) => {
  removeMacro(idParam(c), c.get('user'))
  return c.json({ ok: true })
})

macros.post('/:id/use', (c) => {
  countMacro(idParam(c), c.get('user'))
  return c.json({ ok: true })
})
