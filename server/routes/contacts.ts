import { z } from 'zod'
import { body, email, idParam } from '../lib/http.ts'
import {
  contactSummary,
  exportContact,
  importContacts,
  listContacts,
  mergeContacts,
  removeContact,
  saveContact,
} from '../services/contacts.ts'
import { contactsCsv } from '../services/data.ts'
import { admins, paging, router, sendFile, today } from './context.ts'
import { id, requireKnown } from './schemas.ts'

export const contacts = router()

const line = (max: number) => z.string().trim().max(max)

const schema = z.object({
  name: line(200),
  email,
  phone: line(60),
  title: line(120),
  notes: line(5000),
  organizationId: id.nullable(),
  blocked: z.boolean(),
  aliases: z.array(email).max(20),
})

const importSchema = z.object({
  rows: z
    .array(
      z.object({
        email: line(320),
        name: line(200).optional(),
        phone: line(60).optional(),
        title: line(120).optional(),
        notes: line(5000).optional(),
        organization: line(200).optional(),
      }),
    )
    .min(1)
    .max(10_000),
})

const positive = (value: string | undefined) => {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : undefined
}

contacts.get('/', (c) => {
  const { q, organization, sort } = c.req.query()
  return c.json(
    listContacts({
      q,
      organization: positive(organization),
      sort: sort === 'name' ? 'name' : 'recent',
      ...paging(c),
    }),
  )
})

contacts.post('/', async (c) => {
  const input = await body(c, schema.partial().required({ email: true }))
  return c.json(saveContact(null, input, c.get('user')))
})

contacts.get('/export', (c) => sendFile(c, contactsCsv(), `kunden-${today()}.csv`, 'text/csv; charset=utf-8'))

contacts.post('/import', async (c) => c.json(importContacts((await body(c, importSchema)).rows)))

contacts.get('/:id', (c) => c.json(contactSummary(idParam(c))))

contacts.patch('/:id', async (c) => {
  const input = await body(c, schema.partial())
  requireKnown('organizations', [input.organizationId], 'organizationId')
  return c.json(saveContact(idParam(c), input, c.get('user')))
})

contacts.delete('/:id', admins, async (c) => {
  await removeContact(idParam(c), c.get('user'))
  return c.json({ ok: true })
})

contacts.post('/:id/merge', async (c) => {
  const { into } = await body(c, z.object({ into: id }))
  mergeContacts(idParam(c), into, c.get('user'))
  return c.json(contactSummary(into))
})

contacts.get('/:id/export', (c) => {
  const contact = idParam(c)
  const content = JSON.stringify(exportContact(contact), null, 2)
  return sendFile(c, content, `kunde-${contact}-${today()}.json`, 'application/json; charset=utf-8')
})
