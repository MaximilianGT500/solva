import { t } from '../../shared/text.ts'
import { db } from '../db/index.ts'
import { idParam, notFound } from '../lib/http.ts'
import { asActor } from '../services/actor.ts'
import { cancelMessage, deleteNote, retryMessage, sendNow } from '../services/messages.ts'
import { splitMessage } from '../services/tickets.ts'
import { router } from './context.ts'

export const messages = router()

messages.post('/:id/cancel', (c) => c.json(cancelMessage(idParam(c), c.get('user'))))

messages.post('/:id/send', (c) => {
  sendNow(idParam(c))
  return c.json({ ok: true })
})

messages.post('/:id/retry', (c) => {
  retryMessage(idParam(c))
  return c.json({ ok: true })
})

messages.post('/:id/split', (c) => c.json({ id: splitMessage(idParam(c), asActor(c.get('user'))) }))

messages.get('/:id/headers', (c) => {
  const row = db.get<{ headers: string | null }>('SELECT headers FROM messages WHERE id = ?', idParam(c))
  if (!row) throw notFound(t('Die Nachricht'))
  return c.json({ headers: row.headers ?? '' })
})

messages.delete('/:id', (c) => {
  deleteNote(idParam(c), c.get('user'))
  return c.json({ ok: true })
})
