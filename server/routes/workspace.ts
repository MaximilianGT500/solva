import { msg } from '../../shared/text.ts'
import { audit, auditLog } from '../services/audit.ts'
import { bootstrap, createBackup } from '../services/data.ts'
import { admins, disposition, paging, router, today } from './context.ts'

export const workspace = router()

workspace.get('/bootstrap', (c) => c.json(bootstrap(c.get('user'))))

workspace.get('/audit', admins, (c) => c.json(auditLog(paging(c).offset)))

workspace.get('/data/backup', admins, async (c) => {
  const { stream, size } = await createBackup()
  audit(c.get('user').id, msg('Sicherung heruntergeladen'))
  c.header('Content-Type', 'application/vnd.sqlite3')
  c.header('Content-Length', String(size))
  c.header('Content-Disposition', disposition('attachment', `solva-${today()}.sqlite`))
  return c.body(stream)
})
