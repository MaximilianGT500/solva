import { msg } from '../../shared/text.ts'
import { z } from 'zod'
import { check } from '../lib/http.ts'
import { buildReport, reportCsv } from '../services/reports.ts'
import { router, sendFile, today, type Ctx } from './context.ts'

export const reports = router()

const DAY = 86_400_000
const number = z.coerce.number().int().positive()
const schema = z
  .object({
    from: number.optional(),
    to: number.optional(),
    mailbox: number.optional(),
    assignee: number.optional(),
    team: number.optional(),
  })
  .transform(({ to = Date.now(), from = to - 30 * DAY, ...rest }) => ({ from, to, ...rest }))
  .refine(({ from, to }) => from < to, { error: msg('Der Beginn muss vor dem Ende liegen.'), path: ['from'] })
  .refine(({ from, to }) => to - from <= 1100 * DAY, { error: msg('Wähle höchstens drei Jahre.'), path: ['from'] })

const options = (c: Ctx) => {
  const given = Object.entries(c.req.query()).filter(([, value]) => value !== '')
  return check(schema, Object.fromEntries(given))
}

reports.get('/', (c) => c.json(buildReport(options(c))))

reports.get('/export', (c) => sendFile(c, reportCsv(options(c)), `bericht-${today()}.csv`, 'text/csv; charset=utf-8'))
