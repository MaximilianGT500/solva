import type { SearchResult } from '../../shared/types.ts'
import { searchAll } from '../services/query.ts'
import { router } from './context.ts'

export const search = router()

const NOTHING: SearchResult = { tickets: [], contacts: [], organizations: [] }

search.get('/', (c) => {
  const term = (c.req.query('q') ?? '').trim().slice(0, 200)
  return c.json(term ? searchAll(term, c.get('user')) : NOTHING)
})
