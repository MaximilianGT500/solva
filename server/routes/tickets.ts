import { msg, t } from '../../shared/text.ts'
import { z } from 'zod'
import { db } from '../db/index.ts'
import { addressSchema, body, HttpError, idParam } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { htmlToText } from '../mail/html.ts'
import { asActor } from '../services/actor.ts'
import { ticketsCsv } from '../services/data.ts'
import { addNote, clearDraft, firstMessage, saveDraft, sendReply, startConversation } from '../services/messages.ts'
import { countViews, listTickets, parseFilter, ticketDetail, ticketIds } from '../services/query.ts'
import { cleanValues } from '../services/fields.ts'
import { addTime, removeTime } from '../services/time.ts'
import { mergeTickets, purgeTickets, setFollow, setRead, updateTickets } from '../services/tickets.ts'
import { admins, paging, router, sendFile, today } from './context.ts'
import { addresses, attachmentIds, html, id, ids, priority, requireKnown, status, ticketType, time } from './schemas.ts'

export const tickets = router()

const filled = (input: { html: string; attachments: string[] }) =>
  input.attachments.length > 0 || /<img\b/i.test(input.html) || htmlToText(input.html).trim() !== ''

const EMPTY = { error: msg('Schreib zuerst eine Nachricht.'), path: ['html'] }

const later = time.refine((value) => value > Date.now(), msg('Wähle einen Zeitpunkt in der Zukunft.'))

tickets.get('/', (c) => {
  const { filter, sort } = parseFilter(c.req.query())
  const { offset, limit } = paging(c)
  return c.json(listTickets(filter, sort, c.get('user'), offset, limit))
})

tickets.get('/counts', (c) => c.json(countViews(c.get('user'))))

tickets.get('/export', (c) => {
  const { filter } = parseFilter(c.req.query())
  return sendFile(c, ticketsCsv(ticketIds(filter, c.get('user'))), `tickets-${today()}.csv`, 'text/csv; charset=utf-8')
})

const values = z.record(z.string().regex(/^\d+$/), z.string().max(2000).nullable())

const startSchema = z
  .object({
    mailboxId: id.nullish().transform((value) => value ?? null),
    to: addressSchema,
    cc: addresses.default([]),
    bcc: addresses.default([]),
    subject: z.string().trim().min(1).max(500),
    html,
    attachments: attachmentIds.default([]),
    status: status.optional(),
    priority: priority.optional(),
    type: ticketType.nullish(),
    assigneeId: id.nullish(),
    teamId: id.nullish(),
    tags: ids.optional(),
    fields: values.optional(),
    send: z.boolean().default(true),
    sendAt: later.nullish(),
  })
  .refine(filled, EMPTY)

tickets.post('/', async (c) => {
  const input = await body(c, startSchema)
  requireKnown('mailboxes', [input.mailboxId], 'mailboxId')
  requireKnown('users', [input.assigneeId])
  requireKnown('teams', [input.teamId])
  requireKnown('tags', input.tags ?? [])
  const ticketId = startConversation({ ...input, fields: input.fields && cleanValues(input.fields) }, c.get('user'))
  return c.json({ id: ticketId, messageId: firstMessage(ticketId) })
})

const patchSchema = z.object({
  ids: ids.min(1),
  patch: z
    .object({
      status,
      priority,
      type: ticketType.nullable(),
      assignee: z.union([id, z.literal('me')]).nullable(),
      team: id.nullable(),
      addTags: ids,
      removeTags: ids,
      tags: ids,
      subject: z.string().trim().min(1).max(500),
      contactId: id,
      cc: addresses,
      snoozedUntil: later.nullable(),
      spam: z.boolean(),
      trashed: z.boolean(),
      fields: values,
    })
    .partial(),
})

tickets.patch('/', async (c) => {
  const user = c.get('user')
  const input = await body(c, patchSchema)
  const { assignee, fields, ...rest } = input.patch
  requireKnown('users', [assignee])
  requireKnown('teams', [rest.team])
  requireKnown('contacts', [rest.contactId])
  requireKnown('tags', [...(rest.tags ?? []), ...(rest.addTags ?? [])])
  const patch = {
    ...rest,
    ...(fields ? { fields: cleanValues(fields) } : {}),
    ...(assignee === undefined ? {} : { assignee: assignee === 'me' ? user.id : assignee }),
  }
  return c.json({ ids: updateTickets(input.ids, patch, asActor(user)) })
})

tickets.delete('/', admins, async (c) => {
  const input = await body(c, z.object({ ids: ids.min(1) }))
  const trashed = db.all<{ id: number }>(
    'SELECT id FROM tickets WHERE deleted_at IS NOT NULL AND id IN (SELECT value FROM json_each(?))',
    input.ids,
  )
  if (!trashed.length) throw new HttpError(409, t('Endgültig löschen geht nur aus dem Papierkorb.'))
  return c.json({ count: await purgeTickets(trashed.map((row) => row.id)) })
})

tickets.get('/:id', (c) => {
  const user = c.get('user')
  const detail = ticketDetail(idParam(c), user)
  if (!user.sessionId) return c.json(detail)
  setRead(detail.id, user.id, true)
  return c.json({ ...detail, unread: false })
})

const replySchema = z
  .object({
    html,
    to: addresses.min(1),
    cc: addresses.default([]),
    bcc: addresses.default([]),
    attachments: attachmentIds.default([]),
    status: status.optional(),
    sendAt: later.nullish(),
  })
  .refine(filled, EMPTY)

tickets.post('/:id/reply', async (c) => {
  const input = await body(c, replySchema)
  return c.json({ messageId: sendReply(idParam(c), input, c.get('user')) })
})

const noteSchema = z.object({ html, attachments: attachmentIds.default([]), mentions: ids.default([]) }).refine(filled, EMPTY)

tickets.post('/:id/note', async (c) => {
  const input = await body(c, noteSchema)
  return c.json({ messageId: addNote(idParam(c), input, asActor(c.get('user'))) })
})

const draftSchema = z.object({
  mode: z.enum(['reply', 'note', 'forward']),
  html,
  to: addresses.default([]),
  cc: addresses.default([]),
  bcc: addresses.default([]),
  attachments: attachmentIds.default([]),
})

tickets.put('/:id/draft', async (c) => {
  saveDraft(idParam(c), c.get('user').id, await body(c, draftSchema))
  return c.json({ ok: true })
})

tickets.delete('/:id/draft', (c) => {
  clearDraft(idParam(c), c.get('user').id)
  return c.json({ ok: true })
})

tickets.post('/:id/time', async (c) => {
  const input = await body(
    c,
    z.object({
      minutes: z
        .number()
        .int()
        .min(1)
        .max(60 * 24 * 31),
      note: z.string().trim().max(500).default(''),
      at: time.optional(),
    }),
  )
  return c.json({ id: addTime(idParam(c), input, c.get('user')) })
})

tickets.delete('/:id/time/:entry', (c) => {
  removeTime(idParam(c), Number(c.req.param('entry')), c.get('user'))
  return c.json({ ok: true })
})

tickets.post('/:id/read', async (c) => {
  const { read } = await body(c, z.object({ read: z.boolean() }))
  setRead(idParam(c), c.get('user').id, read)
  return c.json({ ok: true })
})

tickets.post('/:id/follow', async (c) => {
  const { follow } = await body(c, z.object({ follow: z.boolean() }))
  setFollow(idParam(c), c.get('user').id, follow)
  return c.json({ ok: true })
})

tickets.post('/:id/presence', async (c) => {
  const { state } = await body(c, z.object({ state: z.enum(['viewing', 'typing', 'left']) }))
  hub.see(idParam(c), c.get('user'), state)
  return c.json({ ok: true })
})

tickets.post('/:id/merge', async (c) => {
  const source = idParam(c)
  const { into } = await body(c, z.object({ into: id }))
  mergeTickets([source], into, asActor(c.get('user')))
  return c.json({ id: into })
})
