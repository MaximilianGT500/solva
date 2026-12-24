import { z } from 'zod'
import { FIELD_TYPES } from '../../shared/domain.ts'
import { msg } from '../../shared/text.ts'
import { db } from '../db/index.ts'
import { body, idParam, text } from '../lib/http.ts'
import { audit } from '../services/audit.ts'
import { createField, listFields, removeField, sortFields, updateField } from '../services/fields.ts'
import { refreshAll } from '../services/users.ts'
import { admins, router } from './context.ts'
import { ids } from './schemas.ts'

export const fields = router()

const shape = {
  name: text(60),
  options: z.array(text(100)).max(100),
  inForm: z.boolean(),
  required: z.boolean(),
}

const created = z.object({
  ...shape,
  type: z.enum(FIELD_TYPES),
  options: shape.options.default([]),
  inForm: shape.inForm.default(false),
  required: shape.required.default(false),
})

fields.get('/', (c) => c.json(listFields()))

fields.post('/', admins, async (c) => {
  const input = await body(c, created)
  const id = createField(input)
  audit(c.get('user').id, msg('Feld angelegt'), input.name)
  refreshAll()
  return c.json({ id })
})

fields.put('/order', admins, async (c) => {
  sortFields((await body(c, z.object({ ids }))).ids)
  refreshAll()
  return c.json({ ok: true })
})

fields.patch('/:id', admins, async (c) => {
  updateField(idParam(c), await body(c, z.object(shape).partial()))
  refreshAll()
  return c.json({ ok: true })
})

fields.delete('/:id', admins, (c) => {
  const id = idParam(c)
  const name = db.value<string>('SELECT name FROM fields WHERE id = ?', id) ?? ''
  removeField(id)
  audit(c.get('user').id, msg('Feld gelöscht'), name)
  refreshAll()
  return c.json({ ok: true })
})
