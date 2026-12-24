import { t } from '../../shared/text.ts'
import { z } from 'zod'
import { body, idParam, notFound } from '../lib/http.ts'
import { listOrganizations, organizationSummary, removeOrganization, saveOrganization } from '../services/organizations.ts'
import { router } from './context.ts'

export const organizations = router()

const schema = z.object({
  name: z.string().trim().min(1).max(200),
  domains: z.array(z.string().trim().max(253)).max(50),
  notes: z.string().trim().max(5000),
})

organizations.get('/', (c) => c.json(listOrganizations(c.req.query('q'))))

organizations.post('/', async (c) => c.json(saveOrganization(null, await body(c, schema.partial().required({ name: true })))))

organizations.get('/:id', (c) => {
  const found = organizationSummary(idParam(c))
  if (!found) throw notFound(t('Die Organisation'))
  return c.json(found)
})

organizations.patch('/:id', async (c) => c.json(saveOrganization(idParam(c), await body(c, schema.partial()))))

organizations.delete('/:id', (c) => {
  removeOrganization(idParam(c))
  return c.json({ ok: true })
})
