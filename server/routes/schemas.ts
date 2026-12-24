import { z } from 'zod'
import { BUILTIN_VIEWS, CHANNELS, PRIORITIES, SORTS, STATUSES, TICKET_TYPES } from '../../shared/domain.ts'
import { msg, t } from '../../shared/text.ts'
import { db } from '../db/index.ts'
import { addressSchema, HttpError } from '../lib/http.ts'
import { cleanOutgoing } from '../mail/html.ts'

export const id = z.number().int().positive()
export const ids = z.array(id).max(1000)
export const html = z.string().max(500_000)
export const cleanHtml = html.transform(cleanOutgoing)
export const attachmentIds = z.array(z.string().regex(/^[\w-]{8,64}$/)).max(50)
export const addresses = z.array(addressSchema).max(100)
export const password = z.string().min(10).max(200)
export const status = z.enum(STATUSES)
export const priority = z.enum(PRIORITIES)
export const ticketType = z.enum(TICKET_TYPES)
export const sort = z.enum(SORTS)
export const time = z.number().int().positive().max(8.64e15)

export const filter = z
  .object({
    view: z.enum(BUILTIN_VIEWS),
    status: z.array(status),
    priority: z.array(priority),
    type: z.array(ticketType),
    channel: z.array(z.enum(CHANNELS)),
    assignee: z.array(z.union([id, z.enum(['me', 'none'])])).max(100),
    team: z.array(z.union([id, z.literal('none')])).max(100),
    tag: ids,
    mailbox: ids,
    contact: id,
    organization: id,
    sla: z.enum(['breached', 'soon']),
    unread: z.boolean(),
    q: z.string().trim().max(200),
  })
  .partial()

const NAMES = {
  users: msg('Das Teammitglied'),
  teams: msg('Das Team'),
  tags: msg('Das Tag'),
  contacts: msg('Der Kunde'),
  mailboxes: msg('Das Postfach'),
  organizations: msg('Die Organisation'),
}

export function requireKnown(table: keyof typeof NAMES, wanted: unknown[], field = '') {
  const unique = [...new Set(wanted.filter((entry) => typeof entry === 'number'))]
  if (!unique.length) return
  const found = db.value<number>(`SELECT COUNT(*) FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`, unique)
  if (found === unique.length) return
  const message = t('{table} gibt es nicht mehr. Lade die Seite neu.', { table: t(NAMES[table]) })
  throw new HttpError(422, message, field ? { [field]: message } : undefined)
}
