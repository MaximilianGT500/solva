import { APP_NAME, PRIORITY_LABELS, STATUS_LABELS, type Channel, type Priority, type Status, type TicketType } from '../../shared/domain.ts'
import { msg, t } from '../../shared/text.ts'
import type { Address, Webhook } from '../../shared/types.ts'
import { db, parseJson } from '../db/index.ts'
import type { WebhookRow } from '../db/rows.ts'
import { hmac, randomToken } from '../lib/crypto.ts'
import { notFound } from '../lib/http.ts'
import { afterCommit } from './events.ts'
import { publicUrl } from './settings.ts'

export type WebhookInput = Pick<Webhook, 'name' | 'url' | 'format' | 'events' | 'enabled'>

interface TicketInfo {
  id: number
  url: string | null
  subject: string
  status: Status
  priority: Priority
  type: TicketType | null
  channel: Channel
  contact: Address
  assignee: Address | null
  team: string | null
  mailbox: Address | null
  tags: string[]
  createdAt: string
}

interface Envelope {
  event: string
  at: string
  ticket: TicketInfo
  data: Record<string, unknown>
}

interface Outcome {
  status: number | null
  error: string | null
  retry: boolean
  wait: number
}

const EVENTS: Record<string, { label: string; color: string }> = {
  'ticket.created': { label: msg('Neues Ticket'), color: '#52a8ff' },
  'message.received': { label: msg('Antwort vom Kunden'), color: '#bf7af0' },
  'message.sent': { label: msg('Antwort vom Team'), color: '#a1a1a1' },
  'ticket.solved': { label: msg('Ticket gelöst'), color: '#62c073' },
  'ticket.assigned': { label: msg('Ticket zugewiesen'), color: '#ffb224' },
  'sla.breached': { label: msg('Frist verpasst'), color: '#ff6166' },
  'survey.answered': { label: msg('Bewertung erhalten'), color: '#0ac7b4' },
}
const TEST = { label: msg('Testnachricht'), color: '#ededed' }
const TIMEOUT = 10_000
const RETRY_DELAYS = [1_000, 5_000]
const LONGEST_WAIT = 10 * 60_000

const queues = new Map<number, Promise<void>>()

export const WEBHOOK_EVENTS: { id: string; label: string }[] = Object.entries(EVENTS).map(([id, { label }]) => ({ id, label }))

const linkTo = (ticketId: number) => (publicUrl() ? `${publicUrl()}/tickets/${ticketId}` : null)
const shorten = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value)

function describe(ticketId: number): TicketInfo | null {
  const row = db.get<Record<keyof TicketInfo, string | null> & { id: number; createdAt: number }>(
    `SELECT t.id, t.subject, t.status, t.priority, t.type, t.channel, t.created_at AS createdAt, g.name AS team,
       json_object('name', c.name, 'email', c.email) AS contact,
       iif(u.id IS NULL, NULL, json_object('name', u.name, 'email', u.email)) AS assignee,
       iif(m.id IS NULL, NULL, json_object('name', m.name, 'email', m.email)) AS mailbox,
       (SELECT json_group_array(name) FROM (
          SELECT name FROM tags WHERE id IN (SELECT tag_id FROM ticket_tags WHERE ticket_id = t.id) ORDER BY name
        )) AS tags
     FROM tickets t
     JOIN contacts c ON c.id = t.contact_id
     LEFT JOIN users u ON u.id = t.assignee_id
     LEFT JOIN teams g ON g.id = t.team_id
     LEFT JOIN mailboxes m ON m.id = t.mailbox_id
     WHERE t.id = ?`,
    ticketId,
  )
  if (!row) return null
  return {
    ...(row as unknown as TicketInfo),
    url: linkTo(ticketId),
    contact: parseJson<Address>(row.contact, { name: '', email: '' }),
    assignee: parseJson<Address | null>(row.assignee, null),
    mailbox: parseJson<Address | null>(row.mailbox, null),
    tags: parseJson<string[]>(row.tags, []),
    createdAt: new Date(row.createdAt).toISOString(),
  }
}

function details({ event, ticket, data }: Envelope) {
  const rows = [
    [t('Kunde'), ticket.contact.name || ticket.contact.email],
    [t('Status'), STATUS_LABELS[ticket.status]],
    [t('Priorität'), PRIORITY_LABELS[ticket.priority]],
  ]
  if (ticket.assignee) rows.push([t('Zugewiesen an'), ticket.assignee.name])
  if (event === 'sla.breached') rows.push([t('Frist'), data.kind === 'solve' ? t('Lösung') : t('Antwort')])
  if (event === 'survey.answered') rows.push([t('Bewertung'), data.score === 'bad' ? t('Nicht gut') : t('Gut')])
  if (typeof data.comment === 'string' && data.comment) rows.push([t('Kommentar'), data.comment])
  return rows as [string, string][]
}

function toDiscord(envelope: Envelope) {
  const { event, ticket, at } = envelope
  const { label: text, color } = EVENTS[event] ?? TEST
  const label = t(text)
  const plain = (value: string) => value.replace(/[\\*_~`|[\]<>]/g, '\\$&')
  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        author: { name: label },
        title: shorten(`#${ticket.id} ${ticket.subject}`, 256),
        url: ticket.url ?? undefined,
        color: Number.parseInt(color.slice(1), 16),
        fields: details(envelope).map(([name, value]) => ({ name, value: shorten(plain(value), 1024), inline: true })),
        timestamp: at,
      },
    ],
  }
}

function toSlack(envelope: Envelope) {
  const { event, ticket, at } = envelope
  const { label: text, color } = EVENTS[event] ?? TEST
  const label = t(text)
  const plain = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const title = plain(shorten(`#${ticket.id} ${ticket.subject}`, 256))
  return {
    attachments: [
      {
        fallback: `${label}: ${title}`,
        pretext: label,
        title,
        title_link: ticket.url ?? undefined,
        color,
        fields: details(envelope).map(([name, value]) => ({ title: name, value: plain(shorten(value, 1024)), short: true })),
        ts: Math.floor(Date.parse(at) / 1000),
      },
    ],
  }
}

function refusal(status: number) {
  if (status < 400) return t('Die Adresse leitet weiter ({status}). Trage das Ziel direkt ein.', { status })
  if (status === 401 || status === 403) return t('Der Server lehnt den Aufruf ab ({status}). Prüfe die Adresse.', { status })
  if (status === 404 || status === 410) return t('Diese Adresse gibt es nicht ({status}). Prüfe, ob der Webhook noch besteht.', { status })
  if (status === 429) return t('Der Server nimmt gerade keine weiteren Aufrufe an (429).')
  if (status >= 500) return t('Der Server meldet einen Fehler ({status}).', { status })
  return t('Der Server hat die Nachricht nicht angenommen ({status}).', { status })
}

function failure(error: unknown) {
  const { name, cause } = error as Error & { cause?: { code?: string } }
  const code = cause?.code ?? ''
  if (name === 'TimeoutError') return t('Der Server hat nicht innerhalb von 10 Sekunden geantwortet.')
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return t('Der Servername wurde nicht gefunden. Prüfe die Adresse.')
  if (code === 'ECONNREFUSED') return t('Der Server nimmt keine Verbindung an. Prüfe Adresse und Port.')
  if (/CERT|SIGNED|TLS|SSL/.test(code)) return t('Das Zertifikat des Servers ist ungültig.')
  return t('Der Server ist nicht erreichbar.')
}

async function requestedWait(response: Response) {
  const answer = (await response.json().catch(() => null)) as { retry_after?: number } | null
  const seconds = Number(answer?.retry_after ?? response.headers.get('retry-after'))
  return seconds > 0 ? Math.ceil(seconds * 1000) : 0
}

async function post(hook: WebhookRow, envelope: Envelope): Promise<Outcome> {
  const formats = { json: envelope, discord: toDiscord(envelope), slack: toSlack(envelope) }
  const body = JSON.stringify(formats[hook.format])
  const headers: Record<string, string> = { 'content-type': 'application/json', 'user-agent': APP_NAME }
  if (hook.format === 'json') {
    headers['x-solva-event'] = envelope.event
    headers['x-solva-signature'] = `sha256=${hmac(hook.secret, body)}`
  }
  try {
    const signal = AbortSignal.timeout(TIMEOUT)
    const response = await fetch(hook.url, { method: 'POST', headers, body, signal, redirect: 'manual' })
    const { status, ok } = response
    const wait = status === 429 ? await requestedWait(response) : 0
    if (status !== 429) await response.body?.cancel()
    const temporary = status === 408 || status === 429 || status >= 500
    return { status, error: ok ? null : refusal(status), retry: temporary && wait <= LONGEST_WAIT, wait }
  } catch (error) {
    return { status: null, error: failure(error), retry: true, wait: 0 }
  }
}

const remember = (id: number, { status, error }: Outcome) =>
  db.update('webhooks', id, { last_status: status, last_error: error, last_at: Date.now() })

async function deliver(id: number, envelope: Envelope) {
  for (const delay of [...RETRY_DELAYS, null]) {
    const hook = db.get<WebhookRow>('SELECT * FROM webhooks WHERE id = ? AND enabled = 1', id)
    if (!hook) return
    const outcome = await post(hook, envelope)
    remember(id, outcome)
    if (!outcome.retry || delay === null) return
    await new Promise((done) => setTimeout(done, Math.max(delay, outcome.wait)))
  }
}

function enqueue(id: number, envelope: Envelope) {
  const turn = (queues.get(id) ?? Promise.resolve())
    .then(() => deliver(id, envelope))
    .catch((error: unknown) => console.error('Webhook konnte nicht zugestellt werden:', error))
    .finally(() => {
      if (queues.get(id) === turn) queues.delete(id)
    })
  queues.set(id, turn)
}

export function fireWebhooks(event: string, ticketId: number, extra: Record<string, unknown> = {}): void {
  const hooks = db
    .all<WebhookRow>('SELECT * FROM webhooks WHERE enabled = 1')
    .filter((hook) => parseJson<string[]>(hook.events, []).includes(event))
  if (!hooks.length) return
  const at = new Date().toISOString()
  afterCommit(() => {
    const ticket = describe(ticketId)
    if (ticket) for (const { id } of hooks) enqueue(id, { event, at, ticket, data: extra })
  })
}

const toWebhook = (row: WebhookRow): Webhook => ({
  id: row.id,
  name: row.name,
  url: row.url,
  format: row.format,
  events: parseJson<string[]>(row.events, []),
  secret: row.secret,
  enabled: Boolean(row.enabled),
  lastStatus: row.last_status,
  lastError: row.last_error,
  lastAt: row.last_at,
})

function webhookById(id: number) {
  const row = db.get<WebhookRow>('SELECT * FROM webhooks WHERE id = ?', id)
  if (!row) throw notFound(t('Der Webhook'))
  return row
}

export function listWebhooks(): Webhook[] {
  return db.all<WebhookRow>('SELECT * FROM webhooks ORDER BY name COLLATE NOCASE, id').map(toWebhook)
}

export function saveWebhook(id: number | null, input: WebhookInput): Webhook {
  const { name, url, format, events, enabled } = input
  const row = { name, url, format, events, enabled }
  if (id !== null) db.update('webhooks', webhookById(id).id, row)
  return toWebhook(webhookById(id ?? db.insert('webhooks', { ...row, secret: randomToken() })))
}

export function removeWebhook(id: number): void {
  db.run('DELETE FROM webhooks WHERE id = ?', webhookById(id).id)
}

export async function testWebhook(id: number): Promise<Webhook> {
  const at = new Date().toISOString()
  const ticket: TicketInfo = {
    id: 1042,
    url: publicUrl() || null,
    subject: t('Testnachricht von {APP_NAME}', { APP_NAME }),
    status: 'new',
    priority: 'normal',
    type: null,
    channel: 'email',
    contact: { name: t('Mia Sommer'), email: 'mia@example.com' },
    assignee: null,
    team: null,
    mailbox: null,
    tags: [],
    createdAt: at,
  }
  remember(id, await post(webhookById(id), { event: 'test', at, ticket, data: {} }))
  return toWebhook(webhookById(id))
}
