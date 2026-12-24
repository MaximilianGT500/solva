import { beforeEach, describe, expect, it } from 'vitest'
import type {
  AppState,
  Article,
  AttachmentInfo,
  Bootstrap,
  HelpArticle,
  HelpHit,
  HelpInfo,
  Report,
  TicketDetail,
  TicketPage,
} from '../shared/types.ts'
import { createApp } from '../server/app.ts'
import { db } from '../server/db/index.ts'
import { totpCode } from '../server/lib/crypto.ts'
import { hub } from '../server/lib/hub.ts'
import { saveSettings } from '../server/services/settings.ts'
import { addMailbox, openDatabase, openStorage, receive } from './support.ts'

const ORIGIN = 'http://localhost'
const PASSWORD = 'sehr-geheim-1'
const OWNER = { workspace: 'Musterfirma', name: 'Emily Hartmann', email: 'emily@example.com', password: PASSWORD }

const app = createApp()
let serial = 0

class Client {
  cookie = ''
  ip = `10.0.0.${++serial}`

  async send(method: string, path: string, body?: unknown, headers: Record<string, string> = { origin: ORIGIN }) {
    const form = body instanceof FormData
    const response = await app.request(
      `/api${path}`,
      {
        method,
        headers: {
          ...headers,
          ...(this.cookie ? { cookie: this.cookie } : {}),
          ...(body === undefined || form ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
      },
      { ip: this.ip },
    )
    const cookie = response.headers.get('set-cookie')?.split(';')[0]
    if (cookie) this.cookie = cookie
    return response
  }

  async json<T>(method: string, path: string, body?: unknown) {
    const response = await this.send(method, path, body)
    return { status: response.status, data: (await response.json()) as T & { error?: string; fields?: Record<string, string> } }
  }
}

async function owner(patch: Partial<typeof OWNER> = {}) {
  const client = new Client()
  expect((await client.json<AppState>('POST', '/auth/setup', { ...OWNER, ...patch })).status).toBe(200)
  return client
}

async function agent(boss: Client) {
  const { data } = await boss.json<{ link: string }>('POST', '/team', { name: 'Lea Winter', email: 'lea@example.com' })
  const client = new Client()
  const state = await client.json<AppState>('POST', `/auth/token/${data.link.split('/').at(-1)}`, { password: PASSWORD })
  expect(state.data.me).toMatchObject({ name: 'Lea Winter', role: 'agent' })
  return client
}

const ticketInput = { to: { name: 'Mia Sommer', email: 'MIA@example.org' }, subject: 'Anruf', html: '<p>Rückruf</p>', send: false }

beforeEach(() => {
  openDatabase()
  return openStorage()
})

describe('Anmeldung', () => {
  it('lässt die Einrichtung nur einmal zu', async () => {
    const client = await owner()
    expect((await client.json<AppState>('GET', '/auth/state')).data).toMatchObject({ setup: false, me: { role: 'owner' } })
    expect((await new Client().json('POST', '/auth/setup', { ...OWNER, email: 'lea@example.com' })).status).toBe(409)
    expect(db.value('SELECT COUNT(*) FROM users')).toBe(1)
  })

  it('sperrt nach zehn falschen Passwörtern', async () => {
    await owner()
    const attacker = new Client()
    const login = (client: Client, email: string, password: string) => client.json('POST', '/auth/login', { email, password })
    for (let round = 0; round < 10; round++) expect((await login(attacker, OWNER.email, 'falsch')).status).toBe(401)
    expect((await login(attacker, OWNER.email, PASSWORD)).status).toBe(429)
    expect((await login(attacker, 'mia@example.com', 'falsch')).data.error).toBe('E-Mail-Adresse oder Passwort stimmt nicht.')
    expect((await login(new Client(), OWNER.email, PASSWORD)).status).toBe(200)
  })

  it('verlangt den zweiten Faktor und nimmt jeden Code nur einmal', async () => {
    const boss = await owner({ email: 'emi@example.com' })
    const { data } = await boss.json<{ secret: string }>('POST', '/me/2fa/start')
    const step = Math.floor(Date.now() / 30_000)
    const enabled = await boss.json<{ recovery: string[] }>('POST', '/me/2fa/enable', { code: totpCode(data.secret, step) })
    expect(enabled.data.recovery).toHaveLength(10)
    const login = (code?: string) =>
      new Client().json<{ twoFactor?: boolean; me?: object }>('POST', '/auth/login', { email: 'emi@example.com', password: PASSWORD, code })
    expect((await login()).data).toEqual({ twoFactor: true })
    expect((await login(totpCode(data.secret, step))).status).toBe(401)
    expect((await login(totpCode(data.secret, step + 1))).data.me).toBeTruthy()
    expect((await login(enabled.data.recovery[0])).status).toBe(200)
    expect((await login(enabled.data.recovery[0])).status).toBe(401)
  })

  it('weist fremde Seiten ab', async () => {
    const boss = await owner()
    const foreign: Record<string, string>[] = [
      { origin: 'https://boese.example.org' },
      { 'sec-fetch-site': 'cross-site', origin: ORIGIN },
      { 'sec-fetch-site': 'same-site' },
      {},
    ]
    for (const headers of foreign) {
      expect((await boss.send('POST', '/tags', { name: 'Fremd' }, headers)).status, JSON.stringify(headers)).toBe(403)
    }
    expect((await boss.send('POST', '/tags', { name: 'Eigen' }, { 'sec-fetch-site': 'same-origin' })).status).toBe(200)
    expect((await boss.send('GET', '/bootstrap', undefined, { 'sec-fetch-site': 'cross-site' })).status).toBe(200)
  })
})

describe('Rechte', () => {
  it('trennt Administration und Tagesgeschäft', async () => {
    const boss = await owner()
    const lea = await agent(boss)
    addMailbox()
    const closed: [string, string][] = [
      ['GET', '/rules'],
      ['POST', '/rules/preview'],
      ['GET', '/sla'],
      ['GET', '/webhooks'],
      ['GET', '/keys'],
      ['GET', '/audit'],
      ['GET', '/data/backup'],
      ['POST', '/team'],
      ['PATCH', '/team/1'],
      ['POST', '/teams'],
      ['PATCH', '/settings'],
      ['POST', '/mailboxes'],
      ['PATCH', '/mailboxes/1'],
      ['GET', '/mailboxes/1/logs'],
      ['DELETE', '/tickets'],
      ['DELETE', '/contacts/1'],
    ]
    for (const [method, path] of closed) {
      const body = method === 'GET' ? undefined : {}
      expect((await lea.send(method, path, body)).status, `${method} ${path}`).toBe(403)
      expect((await new Client().send(method, path, body)).status, `${method} ${path}`).toBe(401)
    }
    const data = (await lea.json<Bootstrap>('GET', '/bootstrap')).data
    expect(data.mailboxes[0]!.imap).toMatchObject({ host: '', user: '' })
    expect(JSON.stringify((await boss.json('GET', '/bootstrap')).data)).not.toMatch(/imap_secret|smtp_secret|totp|scrypt/)
    expect((await lea.json('POST', '/tickets', ticketInput)).status).toBe(200)
  })

  it('nimmt API-Schlüssel an, aber nicht für das eigene Konto', async () => {
    const boss = await owner()
    const { data } = await boss.json<{ secret: string; key: { id: number } }>('POST', '/keys', { name: 'Shop' })
    const headers = { authorization: `Bearer ${data.secret}` }
    const robot = new Client()
    const created = await robot.send('POST', '/tickets', ticketInput, headers)
    const { id } = (await created.json()) as { id: number }
    const detail = (await (await robot.send('GET', `/tickets/${id}`, undefined, headers)).json()) as TicketDetail
    expect(detail).toMatchObject({ channel: 'api', contact: { email: 'mia@example.org' } })
    expect((await robot.send('GET', '/keys', undefined, headers)).status).toBe(403)
    expect((await robot.send('POST', '/me/2fa/start', {}, headers)).status).toBe(403)
    expect((await boss.json('DELETE', `/keys/${data.key.id}`)).status).toBe(200)
    expect((await robot.send('GET', '/tickets', undefined, headers)).status).toBe(401)
  })
})

describe('Tickets über die API', () => {
  it('führt durch einen Vorgang', async () => {
    const boss = await owner()
    const mailbox = addMailbox()
    const { ticketId } = receive({}, { mailbox })
    const page = (await boss.json<TicketPage>('GET', '/tickets?view=unassigned&unread=1')).data
    expect(page).toMatchObject({ total: 1, items: [{ id: ticketId, unread: true }] })
    expect((await boss.json<TicketDetail>('GET', `/tickets/${ticketId}`)).data.unread).toBe(false)
    expect((await boss.json<TicketPage>('GET', '/tickets?unread=1')).data.total).toBe(0)
    const to = [{ name: '', email: 'mia@kunde.example.org' }]
    const reply = await boss.json<{ messageId: number }>('POST', `/tickets/${ticketId}/reply`, { html: '<p>Hallo</p>', to })
    expect(reply.status).toBe(200)
    expect((await boss.json('POST', `/messages/${reply.data.messageId}/cancel`)).data).toMatchObject({ html: '<p>Hallo</p>' })
    expect((await boss.json('POST', `/tickets/${ticketId}/reply`, { html: '<p> </p>', to })).status).toBe(422)
    expect((await boss.json('PATCH', '/tickets', { ids: [ticketId], patch: { assignee: 'me', status: 'pending' } })).data).toEqual({
      ids: [ticketId],
    })
    expect((await boss.json('PATCH', '/tickets', { ids: [ticketId], patch: { assignee: 99 } })).status).toBe(422)
    expect((await boss.json('DELETE', '/tickets', { ids: [ticketId] })).status).toBe(409)
    await boss.json('PATCH', '/tickets', { ids: [ticketId], patch: { trashed: true } })
    expect((await boss.json('DELETE', '/tickets', { ids: [ticketId] })).data).toEqual({ count: 1 })
    expect((await boss.json('GET', `/tickets/${ticketId}`)).status).toBe(404)
  })

  it('speichert Anhänge und liefert gefährliche Typen nur als Download', async () => {
    const boss = await owner()
    const form = new FormData()
    form.append('file', new File(['Hallo Welt'], '../böse\u202e/plan.txt', { type: 'text/plain' }))
    form.append('file', new File(['<script>alert(1)</script>'], 'seite.html', { type: 'text/html' }))
    const { data } = await boss.json<AttachmentInfo[]>('POST', '/attachments', form)
    const [text, page] = data as unknown as [AttachmentInfo, AttachmentInfo]
    expect(text.name).not.toMatch(/[/\u202e]/)
    const shown = await boss.send('GET', `/attachments/${text.id}`)
    expect(await shown.text()).toBe('Hallo Welt')
    expect(shown.headers.get('content-disposition')).toMatch(/^inline/)
    const forced = await boss.send('GET', `/attachments/${page.id}`)
    expect(forced.headers.get('content-disposition')).toMatch(/^attachment/)
    expect(forced.headers.get('content-type')).toBe('application/octet-stream')
    expect(forced.headers.get('content-security-policy')).toContain('sandbox')
    const part = await boss.send('GET', `/attachments/${text.id}`, undefined, { range: 'bytes=0-4' })
    expect([part.status, await part.text()]).toEqual([206, 'Hallo'])
    expect((await new Client().send('GET', `/attachments/${text.id}`)).status).toBe(401)
  })

  it('verwaltet Kunden samt Import und Export', async () => {
    const boss = await owner()
    const rows = [{ email: 'mia@example.org', name: 'Sommer, Mia' }, { email: 'kaputt' }]
    expect((await boss.json('POST', '/contacts/import', { rows })).data).toEqual({ created: 1, updated: 0, skipped: 1 })
    const taken = await boss.json('POST', '/contacts', { email: 'mia@example.org' })
    expect(taken).toMatchObject({ status: 409, data: { fields: { email: expect.stringContaining('Mia Sommer') } } })
    expect((await boss.send('GET', '/contacts/export')).headers.get('content-type')).toContain('text/csv')
    expect((await boss.json('GET', '/contacts/1/export')).data).toMatchObject({ contact: { email: 'mia@example.org' }, tickets: [] })
    expect((await boss.json('POST', '/organizations', { name: 'Kunde', domains: ['example.org'] })).data).toMatchObject({ contacts: 1 })
    expect((await boss.json('DELETE', '/contacts/1')).data).toEqual({ ok: true })
    expect((await boss.json('GET', '/contacts/1')).status).toBe(404)
  })

  it('meldet den Live-Strom nach dem Trennen ab', async () => {
    const boss = await owner()
    const stream = await boss.send('GET', '/stream')
    const reader = stream.body!.getReader()
    const { value } = await reader.read()
    expect(new TextDecoder().decode(value)).toContain('retry')
    expect(hub.online().size).toBe(1)
    await reader.cancel()
    expect(hub.online().size).toBe(0)
  })
})

describe('Kontaktformular', () => {
  const send = (fields: Record<string, string>) => {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, value)
    return new Client().json('POST', '/public/form', form)
  }
  const fields = { name: 'Mia Sommer', email: 'mia@example.org', subject: 'Frage', message: 'Hallo' }

  it('nimmt Anfragen an und lässt Bots ins Leere laufen', async () => {
    await owner()
    expect((await send(fields)).status).toBe(403)
    const mailbox = addMailbox()
    saveSettings({ form: { enabled: true, mailboxId: mailbox.id, title: 'Kontakt', intro: '', success: 'Danke' } })
    expect((await send({ ...fields, website: 'https://example.org' })).status).toBe(200)
    expect(db.value('SELECT COUNT(*) FROM tickets')).toBe(0)
    expect((await send(fields)).status).toBe(200)
    expect(db.value('SELECT channel FROM tickets')).toBe('form')
    expect((await send({ ...fields, email: 'falsch' })).data.fields).toHaveProperty('email')
  })
})

describe('Eigene Felder', () => {
  const contact = { name: 'Mia Sommer', email: 'mia@example.org', subject: 'Frage', message: 'Hallo' }
  const submit = (extra: Record<string, string>) => {
    const form = new FormData()
    for (const [key, value] of Object.entries({ ...contact, ...extra })) form.append(key, value)
    return new Client().json('POST', '/public/form', form)
  }

  it('prüft Werte, schreibt den Verlauf und findet sie über die Suche', async () => {
    const boss = await owner()
    const text = await boss.json<{ id: number }>('POST', '/fields', { name: 'Vertragsnummer', type: 'text' })
    const choice = await boss.json<{ id: number }>('POST', '/fields', { name: 'Produkt', type: 'select', options: ['Domain', 'Server'] })
    const amount = await boss.json<{ id: number }>('POST', '/fields', { name: 'Betrag', type: 'number' })
    expect((await boss.json('POST', '/fields', { name: 'vertragsnummer', type: 'text' })).status).toBe(409)
    expect((await boss.json('POST', '/fields', { name: 'Leer', type: 'select' })).status).toBe(422)
    const { ticketId } = receive({}, { mailbox: addMailbox() })
    const patch = (fields: Record<string, string | null>) => boss.json('PATCH', '/tickets', { ids: [ticketId], patch: { fields } })
    expect((await patch({ [choice.data.id]: 'Auto' })).status).toBe(422)
    expect((await patch({ [amount.data.id]: 'viel' })).status).toBe(422)
    expect((await patch({ 99: 'x' })).status).toBe(422)
    expect((await patch({ [text.data.id]: 'V-20417', [choice.data.id]: 'Server', [amount.data.id]: '12,50' })).status).toBe(200)
    const detail = (await boss.json<TicketDetail>('GET', `/tickets/${ticketId}`)).data
    expect(detail.fields).toEqual({ [text.data.id]: 'V-20417', [choice.data.id]: 'Server', [amount.data.id]: '12.5' })
    expect(detail.timeline.filter((entry) => entry.kind === 'event' && entry.type === 'field')).toHaveLength(3)
    expect((await boss.json<TicketPage>('GET', '/tickets?view=all&q=20417')).data.total).toBe(1)
    await patch({ [text.data.id]: null })
    expect((await boss.json<TicketPage>('GET', '/tickets?view=all&q=20417')).data.total).toBe(0)
    const csv = await (await boss.send('GET', '/tickets/export?view=all')).text()
    expect(csv).toContain('Produkt')
    expect(csv).toContain('Server')
    expect((await boss.json('DELETE', `/fields/${choice.data.id}`)).status).toBe(200)
    expect((await boss.json<TicketDetail>('GET', `/tickets/${ticketId}`)).data.fields).not.toHaveProperty(String(choice.data.id))
  })

  it('dürfen nur von der Verwaltung angelegt werden', async () => {
    const boss = await owner()
    const lea = await agent(boss)
    expect((await lea.json('POST', '/fields', { name: 'Neu', type: 'text' })).status).toBe(403)
    expect((await lea.json('GET', '/fields')).status).toBe(200)
  })

  it('werden im Kontaktformular abgefragt', async () => {
    const boss = await owner()
    const { data } = await boss.json<{ id: number }>('POST', '/fields', {
      name: 'Kundennummer',
      type: 'text',
      inForm: true,
      required: true,
    })
    await boss.json('POST', '/fields', { name: 'Intern', type: 'text' })
    saveSettings({ form: { enabled: true, mailboxId: addMailbox().id, title: 'Kontakt', intro: '', success: 'Danke' } })
    const info = await new Client().json<{ fields: { name: string }[] }>('GET', '/public/form')
    expect(info.data.fields.map((field) => field.name)).toEqual(['Kundennummer'])
    expect((await submit({})).data.fields).toHaveProperty(`field_${data.id}`)
    expect((await submit({ [`field_${data.id}`]: 'K-77' })).status).toBe(200)
    expect(db.value('SELECT value FROM ticket_fields')).toBe('K-77')
  })
})

describe('Zeiterfassung', () => {
  it('sammelt Zeiten am Ticket und im Bericht', async () => {
    const boss = await owner()
    const lea = await agent(boss)
    const mailbox = addMailbox()
    const first = receive({}, { mailbox }).ticketId
    const second = receive({ subject: 'Noch etwas' }, { mailbox }).ticketId
    expect((await boss.json('POST', `/tickets/${first}/time`, { minutes: 0 })).status).toBe(422)
    const own = await boss.json<{ id: number }>('POST', `/tickets/${first}/time`, { minutes: 25, note: 'Telefonat' })
    await lea.json('POST', `/tickets/${second}/time`, { minutes: 10 })
    expect((await lea.json('DELETE', `/tickets/${first}/time/${own.data.id}`)).status).toBe(403)
    expect((await boss.json('DELETE', `/tickets/${second}/time/${own.data.id}`)).status).toBe(404)
    const range = `from=${Date.now() - 86_400_000}&to=${Date.now() + 86_400_000}`
    const report = (await boss.json<Report>('GET', `/reports?${range}`)).data
    expect(report.minutes.value).toBe(35)
    expect(report.agents.find((entry) => entry.name === 'Lea Winter')?.minutes).toBe(10)
    await boss.json('POST', `/tickets/${second}/merge`, { into: first })
    const { time } = (await boss.json<TicketDetail>('GET', `/tickets/${first}`)).data
    expect(time.reduce((sum, entry) => sum + entry.minutes, 0)).toBe(35)
    expect((await boss.json('DELETE', `/tickets/${first}/time/${own.data.id}`)).status).toBe(200)
  })
})

describe('Hilfecenter', () => {
  const visitor = () => new Client()

  it('zeigt nur veröffentlichte Artikel und nur, wenn es eingeschaltet ist', async () => {
    const boss = await owner()
    const article = { title: 'Rechnung herunterladen', category: 'Rechnungen', html: '<p>Im Kundenbereich.</p><script>1</script>' }
    const draft = (await boss.json<Article>('POST', '/articles', article)).data
    expect(draft).toMatchObject({ slug: 'rechnung-herunterladen', published: false })
    expect(draft.html).not.toContain('script')
    expect((await visitor().json('GET', '/public/help/articles/rechnung-herunterladen')).status).toBe(404)
    saveSettings({ help: { enabled: true, title: 'Hilfe', intro: '' } })
    expect((await visitor().json('GET', '/public/help/articles/rechnung-herunterladen')).status).toBe(404)
    await boss.json('PATCH', `/articles/${draft.id}`, { published: true })
    expect((await visitor().json<HelpInfo>('GET', '/public/help')).data.articles).toHaveLength(1)
    expect((await visitor().json<HelpHit[]>('GET', '/public/help/search?q=Rechnungen')).data).toHaveLength(1)
    expect((await visitor().json<HelpHit[]>('GET', '/public/help/search?q=Passwort')).data).toHaveLength(0)
    await visitor().json('GET', '/public/help/articles/rechnung-herunterladen')
    await visitor().json('POST', '/public/help/articles/rechnung-herunterladen/vote', { helpful: true })
    expect((await boss.json<Article>('GET', `/articles/${draft.id}`)).data).toMatchObject({ views: 1, helpful: 1, unhelpful: 0 })
    expect((await visitor().json('GET', '/articles')).status).toBe(401)
  })

  it('gibt Bilder nur frei, solange ein veröffentlichter Artikel sie zeigt', async () => {
    const close = openStorage()
    const boss = await owner()
    saveSettings({ help: { enabled: true, title: 'Hilfe', intro: '' } })
    const form = new FormData()
    form.append('file', new File([new Uint8Array([137, 80, 78, 71])], 'bild.png', { type: 'image/png' }))
    const [file] = (await boss.json<AttachmentInfo[]>('POST', '/attachments', form)).data
    const html = `<p>Text <img src="/api/attachments/${file!.id}" alt=""></p>`
    const { id } = (await boss.json<Article>('POST', '/articles', { title: 'Bild', html })).data
    expect((await visitor().send('GET', `/public/files/${file!.id}`)).status).toBe(404)
    await boss.json('PATCH', `/articles/${id}`, { published: true })
    expect((await visitor().json<HelpArticle>('GET', '/public/help/articles/bild')).data.html).toContain(`/api/public/files/${file!.id}`)
    expect((await visitor().send('GET', `/public/files/${file!.id}`)).status).toBe(200)
    expect((await visitor().send('GET', '/public/files/gibt-es-nicht')).status).toBe(404)
    close()
  })

  it('vergibt eindeutige Adressen', async () => {
    const boss = await owner()
    const slugs = []
    for (const title of ['Über Größe & Maß', 'Über Größe & Maß', '???'])
      slugs.push((await boss.json<Article>('POST', '/articles', { title })).data.slug)
    expect(slugs).toEqual(['ueber-groesse-mass', 'ueber-groesse-mass-2', 'artikel'])
  })
})
