import { beforeEach, describe, expect, it } from 'vitest'
import type { BuiltinView } from '../shared/domain.ts'
import type { Address, LiveEvent } from '../shared/types.ts'
import { db } from '../server/db/index.ts'
import type { MailboxRow, MessageRow } from '../server/db/rows.ts'
import type { CurrentUser } from '../server/lib/http.ts'
import { hub } from '../server/lib/hub.ts'
import { storage } from '../server/lib/storage.ts'
import { asActor, SYSTEM } from '../server/services/actor.ts'
import { exportContact, mergeContacts, removeContact, saveContact, upsertContact } from '../server/services/contacts.ts'
import { receiveForm, receiveMail } from '../server/services/inbound.ts'
import {
  addNote,
  cancelMessage,
  loadDraft,
  markBounced,
  markFailed,
  markSent,
  retryMessage,
  saveDraft,
  sendReply,
  startConversation,
} from '../server/services/messages.ts'
import { listNotifications } from '../server/services/notifications.ts'
import { saveOrganization } from '../server/services/organizations.ts'
import { countViews, listTickets, searchAll, ticketDetail } from '../server/services/query.ts'
import {
  getTicket,
  mergeTickets,
  normalizeSubject,
  purgeTickets,
  setFollow,
  setRead,
  splitMessage,
  updateTickets,
} from '../server/services/tickets.ts'
import { addMailbox, addUser, DAY, HOUR, LEA, mail, MIA, openDatabase, openStorage, receive } from './support.ts'

let emily: CurrentUser
let emi: CurrentUser
let mailbox: MailboxRow

const ticket = (id: number) => getTicket(id)!
const message = (id: number) => db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', id)!
const titles = (user: CurrentUser) => listNotifications(user.id).items.map((item) => item.title)
const events = (id: number) =>
  db.all<{ type: string }>('SELECT type FROM events WHERE ticket_id = ? ORDER BY id', id).map((row) => row.type)
const found = (q: string, view?: BuiltinView) =>
  listTickets({ q, view }, 'recent', emily, 0, 50)
    .items.map((item) => item.id)
    .sort()
const open = (patch = {}) => receive(patch, { mailbox }).ticketId
const reply = (id: number, html = '<p>Gern geschehen.</p>', patch = {}) =>
  sendReply(id, { html, to: [MIA], cc: [], bcc: [], attachments: [], ...patch }, emily)

function delivered(id: number, patch = {}) {
  const messageId = reply(id, undefined, patch)
  markSent(messageId)
  return message(messageId)
}

async function upload(name: string, content: string) {
  const id = `datei-${name}`.replace(/\W/g, '-')
  const data = new TextEncoder().encode(content)
  db.insert('attachments', { id, name, mime: 'text/plain', size: data.length, hash: await storage.put(data), created_at: Date.now() })
  return id
}

beforeEach(() => {
  openDatabase()
  emily = addUser('Emily Hartmann', 'owner')
  emi = addUser('Emi Berg')
  mailbox = addMailbox()
  return openStorage()
})

describe('Zuordnung eingehender Mails', () => {
  it('legt für eine neue Mail Ticket und Kunde an', () => {
    const id = open({ subject: 'AW: Re: Frage zur Rechnung [#77]' })
    expect(id).toBe(1001)
    expect(ticket(id)).toMatchObject({ subject: 'Frage zur Rechnung', status: 'new', last_from: 'contact', message_count: 1 })
    expect(ticket(id).waiting_since).not.toBeNull()
    expect(titles(emily)).toEqual(['Neues Ticket von Mia Sommer'])
  })

  it('erkennt Antworten an der Message-ID', () => {
    const id = open()
    const sent = delivered(id)
    const direct = receive({ inReplyTo: sent.message_id }, { mailbox })
    const chain = receive({ references: ['<fremd@example.org>', sent.message_id!] }, { mailbox })
    expect([direct.ticketId, chain.ticketId]).toEqual([id, id])
    expect(direct.created).toBe(false)
  })

  it('nutzt die Ticketnummer in der Referenz nur für Beteiligte', () => {
    const id = open()
    const references = [`<solva.${id}.verloren@example.com>`]
    expect(receive({ references }, { mailbox }).ticketId).toBe(id)
    expect(receive({ references, from: LEA }, { mailbox }).ticketId).not.toBe(id)
  })

  it('nutzt die Ticketnummer im Betreff nur für Beteiligte', () => {
    const id = open({ cc: [LEA] })
    const subject = `Re: Frage [#${id}]`
    expect(receive({ subject }, { mailbox }).ticketId).toBe(id)
    expect(receive({ subject, from: LEA }, { mailbox }).ticketId).toBe(id)
    const stranger: Address = { name: 'Emi Fremd', email: 'emi@fremd.example.org' }
    expect(receive({ subject, from: stranger }, { mailbox }).ticketId).not.toBe(id)
  })

  it('verwirft doppelte Mails', () => {
    const first = mail()
    expect(receiveMail(first, { mailbox })).not.toBeNull()
    expect(receiveMail(first, { mailbox })).toBeNull()
  })

  it('eröffnet zu geschlossenen Tickets ein Folgeticket', () => {
    const id = open()
    const { message_id: inReplyTo } = delivered(id, { status: 'closed' })
    expect(receive({ inReplyTo, automatic: true }, { mailbox }).ticketId).toBe(id)
    const next = receive({ inReplyTo }, { mailbox })
    expect(next.created).toBe(true)
    expect(ticket(next.ticketId).follow_up_of).toBe(id)
    expect(ticket(id).status).toBe('closed')
  })

  it('öffnet ruhende Tickets bei einer Antwort wieder', () => {
    for (const status of ['pending', 'hold', 'solved'] as const) {
      const id = open()
      const { message_id: inReplyTo } = delivered(id, { status })
      receive({ inReplyTo, automatic: true }, { mailbox })
      expect(ticket(id).status).toBe(status)
      receive({ inReplyTo }, { mailbox })
      expect(ticket(id)).toMatchObject({ status: 'open', reopen_count: status === 'solved' ? 1 : 0, solved_at: null })
    }
    const id = open()
    const { message_id: inReplyTo } = delivered(id)
    updateTickets([id], { snoozedUntil: Date.now() + DAY }, asActor(emily))
    receive({ inReplyTo }, { mailbox })
    expect(ticket(id).snoozed_until).toBeNull()
  })

  it('legt nach dem Papierkorb ein neues Ticket an', () => {
    const id = open()
    const { message_id: inReplyTo } = delivered(id)
    updateTickets([id], { trashed: true }, asActor(emily))
    expect(receive({ inReplyTo }, { mailbox }).ticketId).not.toBe(id)
  })

  it('legt Spam und blockierte Kunden still ab', () => {
    const spam = open({ spam: true, from: LEA })
    saveContact(upsertContact(MIA).id, { blocked: true }, emily)
    const blocked = open()
    expect([ticket(spam).spam, ticket(blocked).spam]).toEqual([1, 1])
    expect(titles(emily)).toEqual([])
  })

  it('nimmt die Antwortadresse, wenn der Absender niemand ist', () => {
    const id = open({ from: { name: 'Webseite', email: 'noreply@formular.example.org' }, replyTo: LEA })
    expect(ticketDetail(id, emily).contact).toMatchObject(LEA)
    const own = open({ from: { name: 'Shop', email: 'shop@example.com' }, replyTo: { name: '', email: 'mia.lang@example.org' } })
    expect(ticketDetail(own, emily).contact.name).toBe('Mia Lang')
  })

  it('beachtet Reply-To bei der Antwort', () => {
    const headers = 'From: Mia Sommer <mia@kunde.example.org>\r\nReply-To: "Mia"\r\n <mia.privat@example.org>\r\nTo: x@example.com'
    const id = open({ headers })
    expect(ticketDetail(id, emily).replyTo).toEqual({ name: 'Mia Sommer', email: 'mia.privat@example.org' })
    reply(id, undefined, { to: [{ name: '', email: 'mia.privat@example.org' }] })
    expect(ticket(id).waiting_since).toBeNull()
  })

  it('hängt Mails aus dem Gesendet-Ordner nur an bekannte Tickets', () => {
    const first = mail()
    const { ticketId } = receiveMail(first, { mailbox })!
    const sent = { from: { name: 'Support', email: mailbox.email }, to: [MIA] }
    expect(receiveMail(mail(sent), { mailbox, outgoing: true })).toBeNull()
    receiveMail(mail({ ...sent, inReplyTo: first.messageId }), { mailbox, outgoing: true })
    expect(ticket(ticketId)).toMatchObject({ status: 'open', last_from: 'team', waiting_since: null, reply_count: 1 })
  })

  it('leitet beim Import den Status aus der letzten Nachricht ab', () => {
    const imported = { mailbox, imported: true }
    const old = receive({ date: Date.now() - 30 * DAY }, imported).ticketId
    const first = mail({ date: Date.now() - 3 * DAY })
    const waiting = receiveMail(first, imported)!.ticketId
    expect([ticket(old).status, ticket(waiting).status]).toEqual(['solved', 'open'])
    const answer = { inReplyTo: first.messageId, from: { name: '', email: mailbox.email }, to: [MIA], date: Date.now() - 2 * DAY }
    receiveMail(mail(answer), { ...imported, outgoing: true })
    expect(ticket(waiting).status).toBe('pending')
    expect(titles(emily)).toEqual([])
    expect(ticketDetail(waiting, emily).unread).toBe(false)
    receive({ inReplyTo: first.messageId }, { mailbox })
    expect(ticketDetail(waiting, emily).unread).toBe(true)
  })
})

describe('Automatische Antwort', () => {
  const answers = () => db.value<number>(`SELECT COUNT(*) FROM messages WHERE automatic = 1 AND type = 'outbound'`)

  beforeEach(() => {
    mailbox = addMailbox({
      email: 'hilfe@example.com',
      auto_reply: 1,
      auto_reply_html: '<p>Guten Tag {{kunde.vorname}}, wir bearbeiten {{ticket.nummer}}.</p>',
    })
  })

  it('schreibt höchstens dreimal pro Stunde an dieselbe Adresse', () => {
    const id = open()
    const sent = db.get<MessageRow>(`SELECT * FROM messages WHERE ticket_id = ? AND type = 'outbound'`, id)!
    expect(sent.html).toBe(`<p>Guten Tag Mia, wir bearbeiten #${id}.</p>`)
    expect(ticket(id)).toMatchObject({ last_from: 'contact', reply_count: 0, first_response_at: null })
    for (let round = 0; round < 4; round++) open()
    expect(answers()).toBe(3)
  })

  it('schweigt bei Automaten, Rundmails, Spam und No-Reply', () => {
    open({ automatic: true })
    open({ bulk: true })
    open({ spam: true })
    open({ from: { name: '', email: 'no-reply@example.org' } })
    open({ from: { name: '', email: 'support@example.com' } })
    expect(answers()).toBe(0)
  })
})

describe('Antworten', () => {
  it('stellt die Mail mit Verzögerung in die Warteschlange', () => {
    const first = mail()
    const { ticketId } = receiveMail(first, { mailbox })!
    const sent = message(reply(ticketId, '<p>Hallo {{kunde.vorname}},</p><p>{{agent.name}}</p><script>x()</script>'))
    expect(sent.html).toBe('<p>Hallo Mia,</p><p>Emily Hartmann</p>')
    expect(sent).toMatchObject({
      state: 'queued',
      subject: 'Re: Frage zur Rechnung',
      in_reply_to: first.messageId,
      from_name: 'Emily Hartmann (Support)',
    })
    expect(sent.message_id).toMatch(new RegExp(`^<solva\\.${ticketId}\\.[\\w-]+@example\\.com>$`))
    expect(sent.send_at! - sent.created_at).toBe(emily.prefs.undoSeconds * 1000)
    expect(ticket(ticketId)).toMatchObject({ status: 'open', assignee_id: emily.id, waiting_since: null, reply_count: 1 })
  })

  it('macht eine Antwort vollständig rückgängig', async () => {
    const id = open()
    const file = await upload('plan.txt', 'Plan')
    const before = events(id)
    const messageId = reply(id, '<p>Zurückgeholt</p>', { status: 'solved', attachments: [file], cc: [LEA] })
    expect(ticket(id)).toMatchObject({ status: 'solved', assignee_id: emily.id, attachment_count: 1 })
    const draft = cancelMessage(messageId, emily)
    expect(draft).toMatchObject({ mode: 'reply', html: '<p>Zurückgeholt</p>', to: [MIA], cc: [LEA] })
    expect(draft.attachments.map((entry) => entry.id)).toEqual([file])
    expect(ticket(id)).toMatchObject({ status: 'new', assignee_id: null, solved_at: null, attachment_count: 0, message_count: 1 })
    expect(ticket(id).waiting_since).not.toBeNull()
    expect(events(id)).toEqual(before)
    expect(found('zurückgeholt')).toEqual([])
    markSent(reply(id))
    expect(() => cancelMessage(db.value<number>('SELECT MAX(id) FROM messages')!, emily)).toThrow('schon unterwegs')
  })

  it('verliert beim Zurückholen keinen begonnenen Text', () => {
    const id = open()
    const messageId = reply(id, '<p>Antwort</p>')
    saveDraft(id, emily.id, { mode: 'note', html: '<p>Intern</p>', to: [], cc: [], bcc: [], attachments: [] })
    expect(cancelMessage(messageId, emily)).toMatchObject({ mode: 'note', html: '<p>Antwort</p><p>Intern</p>' })
  })

  it('plant Wiederholungen und meldet das endgültige Scheitern', () => {
    const id = open()
    const messageId = reply(id)
    const waits = [1, 5, 15, 60, 180].map((minutes) => {
      markFailed(messageId, 'Zeitüberschreitung', false)
      const { state, send_at } = message(messageId)
      return state === 'queued' && Math.round((send_at! - Date.now()) / 60_000) === minutes
    })
    expect(waits).toEqual([true, true, true, true, true])
    markFailed(messageId, 'Zeitüberschreitung', false)
    expect(message(messageId).state).toBe('failed')
    expect(ticket(id).waiting_since).not.toBeNull()
    expect(titles(emily)[0]).toBe('Nachricht an Mia Sommer nicht verschickt')
    expect(listTickets({}, 'recent', emily, 0, 10).items[0]!.failed).toBe(true)
    retryMessage(messageId)
    markSent(messageId)
    expect(listTickets({}, 'recent', emily, 0, 10).items[0]!.failed).toBe(false)
  })

  it('öffnet das Ticket, wenn eine Mail zurückkommt', () => {
    const id = open()
    const sent = delivered(id, { status: 'solved' })
    expect(markBounced(sent.message_id!.slice(1, -1), MIA.email, 'Adresse unbekannt')).toBe(true)
    expect(markBounced(sent.message_id!, MIA.email, 'Adresse unbekannt')).toBe(true)
    expect(message(sent.id)).toMatchObject({ state: 'bounced', error: 'Adresse unbekannt' })
    expect(ticket(id).status).toBe('open')
    expect(events(id).filter((type) => type === 'bounce')).toHaveLength(1)
    expect(titles(emily)[0]).toBe(`Nachricht an ${MIA.email} kam zurück`)
    expect(markBounced('<unbekannt@example.com>', MIA.email, '')).toBe(false)
  })

  it('zählt eine Weiterleitung nicht als Antwort an den Kunden', () => {
    const id = open()
    reply(id, undefined, { to: [LEA] })
    expect(ticket(id)).toMatchObject({ reply_count: 0, first_response_at: null })
    expect(ticket(id).waiting_since).not.toBeNull()
  })

  it('kopiert Anhänge fremder Nachrichten und bindet Bilder ein', async () => {
    const file = await upload('bild.txt', 'Bild')
    const id = open()
    reply(id, `<p>Hier</p><img src="/api/attachments/${file}">`)
    const second = message(reply(id, `<p>Noch einmal</p><img src="/api/attachments/${file}">`))
    expect(second.html).not.toContain(file)
    const row = db.get<{ inline: number; id: string }>('SELECT id, inline FROM attachments WHERE message_id = ?', second.id)!
    expect(second.html).toContain(row.id)
    expect(row.inline).toBe(1)
    expect(ticket(id).attachment_count).toBe(0)
  })

  it('legt Tickets im Team an, mit und ohne Mail', () => {
    const base = { mailboxId: mailbox.id, to: MIA, cc: [], bcc: [], subject: 'Rückruf', html: '<p>Hallo</p>', attachments: [] }
    const mailed = startConversation({ ...base, send: true, assigneeId: emi.id }, emily)
    const called = startConversation({ ...base, send: false }, emily)
    const [first] = db.all<MessageRow>('SELECT * FROM messages WHERE ticket_id = ?', mailed)
    expect(first).toMatchObject({ type: 'outbound', subject: 'Rückruf', state: 'queued', in_reply_to: null })
    expect(titles(emi)).toEqual(['Emily Hartmann hat dir ein Ticket zugewiesen'])
    expect(ticket(called)).toMatchObject({ channel: 'agent', last_from: 'note', assignee_id: emily.id })
    expect(titles(emily)).toEqual([])
  })
})

describe('Tickets ändern', () => {
  it('schreibt nur echte Änderungen und benachrichtigt neu Zugewiesene', () => {
    const [one, two, three] = [open(), open(), open()]
    const seen: LiveEvent[] = []
    const stop = hub.subscribe(emily.id, (event) => seen.push(event))
    expect(updateTickets([one, two, one], { assignee: emi.id }, asActor(emily))).toEqual([one, two])
    expect(updateTickets([one, two], { assignee: emi.id, priority: 'normal' }, asActor(emily))).toEqual([])
    stop()
    expect(ticket(one).status).toBe('open')
    expect(events(one)).toEqual(['created', 'assignee', 'status'])
    expect(titles(emi)[0]).toBe('Emily Hartmann hat dir 2 Tickets zugewiesen')
    expect(seen.filter((event) => event.type === 'ticket').map((event) => event.id)).toEqual([one, two])
    updateTickets([three], { assignee: emily.id }, asActor(emily))
    expect(titles(emily)[0]).not.toContain('zugewiesen')
  })

  it('führt Tickets zusammen und ordnet spätere Antworten dem Ziel zu', () => {
    const target = open({ subject: 'Lieferung verspätet' })
    const other = mail({ from: LEA, subject: 'Paket fehlt', text: 'Wo bleibt das Päckchen?' })
    const source = receiveMail(other, { mailbox })!.ticketId
    const sent = delivered(source, { to: [LEA] })
    receive({ from: LEA, inReplyTo: sent.message_id }, { mailbox })
    updateTickets([target], { status: 'pending' }, asActor(emily))
    mergeTickets([source], target, asActor(emily))
    expect(ticket(source)).toMatchObject({ merged_into: target, status: 'closed', message_count: 0 })
    expect(ticket(target)).toMatchObject({ message_count: 4, status: 'open' })
    expect(ticketDetail(target, emily).cc).toEqual([MIA])
    expect(found('päckchen')).toEqual([target])
    expect(found('lieferung päckchen')).toEqual([target])
    expect(listTickets({}, 'recent', emily, 0, 10).total).toBe(1)
    expect(receive({ from: LEA, inReplyTo: sent.message_id }, { mailbox }).ticketId).toBe(target)
    expect(receive({ from: LEA, subject: `Nachtrag [#${source}]` }, { mailbox }).ticketId).toBe(target)
  })

  it('verschiebt eine Nachricht in ein eigenes Ticket', () => {
    const id = open()
    const second = receive({ subject: `Garantie [#${id}]`, text: 'Außerdem ein Garantiefall' }, { mailbox })
    const next = splitMessage(second.messageId, asActor(emily))
    expect(ticket(next)).toMatchObject({ subject: 'Garantie', message_count: 1 })
    expect(ticket(id).message_count).toBe(1)
    expect(found('garantiefall')).toEqual([next])
    expect(events(next)).toContain('split')
    expect(() => splitMessage(second.messageId, asActor(emily))).toThrow('einzige Nachricht')
  })

  it('löscht endgültig samt Suchindex und nur unbenutzten Dateien', async () => {
    const shared = await upload('a.txt', 'gleich')
    const twin = await upload('b.txt', 'gleich')
    const single = await upload('c.txt', 'allein')
    const [one, two] = [open(), open()]
    reply(one, undefined, { attachments: [shared, single] })
    reply(two, undefined, { attachments: [twin] })
    const hash = (id: string) => db.value<string>('SELECT hash FROM attachments WHERE id = ?', id)!
    const [kept, dropped] = [hash(shared), hash(single)]
    expect(await purgeTickets([one])).toBe(1)
    await expect(storage.get(kept)).resolves.toBeDefined()
    await expect(storage.get(dropped)).rejects.toThrow()
    expect(db.value('SELECT COUNT(*) FROM search WHERE ticket_id = ?', one)).toBe(0)
    await removeContact(ticket(two).contact_id, emily)
    await expect(storage.get(kept)).rejects.toThrow()
    expect(getTicket(two)).toBeUndefined()
  })

  it('normalisiert Betreffzeilen', () => {
    expect(normalizeSubject('AW: WG: Re[2]: Fwd: Test [#1042]')).toBe('Test')
    expect(normalizeSubject('[#9] Antw: Test')).toBe('Test')
    expect(normalizeSubject('Re: ')).toBe('(Kein Betreff)')
    expect(normalizeSubject('Rechnung: Mai')).toBe('Rechnung: Mai')
  })
})

describe('Listen und Suche', () => {
  it('zählt die Ansichten richtig', () => {
    const me = asActor(emily)
    const [mine, fresh, pending, snoozed, solved, spam, trash] = Array.from({ length: 7 }, () => open()) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ]
    updateTickets([mine], { assignee: emily.id }, me)
    updateTickets([pending], { status: 'pending', assignee: emi.id }, me)
    updateTickets([snoozed], { snoozedUntil: Date.now() + DAY, assignee: emily.id }, me)
    updateTickets([solved], { status: 'solved' }, me)
    updateTickets([spam], { spam: true }, me)
    updateTickets([trash], { trashed: true }, me)
    const view = db.insert('views', { name: 'Wartend', filter: { status: ['pending'] }, user_id: emily.id })
    const counts = countViews(emily)
    expect(counts.builtin).toEqual({
      mine: 1,
      unassigned: 1,
      open: 2,
      pending: 1,
      hold: 0,
      snoozed: 1,
      solved: 1,
      all: 5,
      spam: 1,
      trash: 1,
    })
    expect(counts.custom).toEqual({ [view]: 1 })
    expect(counts.unread).toBe(3)
    for (const [name, total] of Object.entries(counts.builtin)) {
      expect(listTickets({ view: name as BuiltinView }, 'recent', emily, 0, 10).total, name).toBe(total)
    }
    expect(listTickets({ view: 'unassigned' }, 'recent', emily, 0, 10).items[0]!.id).toBe(fresh)
  })

  it('blättert und sortiert', () => {
    const ids = Array.from({ length: 5 }, (_, index) => open({ date: Date.now() - index * HOUR }))
    updateTickets([ids[3]!], { priority: 'urgent' }, SYSTEM)
    const page = listTickets({}, 'recent', emily, 0, 2)
    expect(page).toMatchObject({ total: 5, nextOffset: 2 })
    expect(page.items.map((item) => item.id)).toEqual([ids[0], ids[1]])
    expect(listTickets({}, 'recent', emily, 4, 2).nextOffset).toBeNull()
    expect(listTickets({}, 'oldest', emily, 0, 1).items[0]!.id).toBe(ids[4])
    expect(listTickets({}, 'priority', emily, 0, 1).items[0]!.id).toBe(ids[3])
  })

  it('findet Umlaute, ß und Wortanfänge', () => {
    const id = open({ subject: 'Lieferung in die Hauptstraße', text: 'Das Gerät ist über Nacht ausgefallen.' })
    for (const q of ['hauptstrasse', 'HAUPTSTRASSE', 'gerät', 'gerat', 'über ausge', 'mia', 'kunde.example.org', '"über nacht"']) {
      expect(found(q), q).toEqual([id])
    }
    for (const q of ['"', '***', 'a"b', 'NEAR(', '-', 'AND OR', "';--", 'gerät*^:']) expect(() => found(q), q).not.toThrow()
    updateTickets([id], { subject: 'Umzug' }, asActor(emily))
    expect(found('umzug')).toEqual([id])
    expect(found('hauptstrasse')).toEqual([])
  })

  it('versteht Operatoren', () => {
    const tag = db.insert('tags', { name: 'Rückgabe', color: 'blue' })
    const one = open({ subject: 'Drucker defekt', urgent: true })
    const two = open({ from: LEA, subject: 'Drucker bestellen' })
    updateTickets([one], { assignee: emi.id, addTags: [tag] }, asActor(emily))
    const cases: Record<string, number[]> = {
      'status:offen': [one],
      'status:neu drucker': [two],
      'prio:hoch': [one],
      'tag:rückgabe': [one],
      'von:lea': [two],
      'zugewiesen:niemand': [two],
      'zugewiesen:emi': [one],
      'zugewiesen:ich': [],
      'postfach:support status:neu': [two],
      'hat:anhang': [],
      [`#${two}`]: [two],
      [`${two}`]: [two],
      'status:neu status:offen': [one, two],
      'unbekannt:drucker': [],
    }
    for (const [q, expected] of Object.entries(cases)) expect(found(q), q).toEqual(expected)
  })

  it('liefert Fundstellen als Klartext mit Markierung', () => {
    const id = open({ subject: 'Anfrage', text: `${'Vorspann mit vielen Worten. '.repeat(8)}Bitte die Größe der RECHNUNG prüfen.` })
    const { tickets, contacts } = searchAll('rechnung', emily)
    expect(tickets[0]).toMatchObject({ id, contact: 'Mia Sommer' })
    expect(tickets[0]!.excerpt).toContain('Größe der \u0001RECHNUNG\u0002 prüfen.')
    expect(tickets[0]!.excerpt.startsWith('… ')).toBe(true)
    expect(contacts).toEqual([])
    expect(searchAll('mia', emily).contacts).toMatchObject([MIA])
  })

  it('merkt sich Gelesenes je Person', () => {
    const id = open()
    const unread = (user: CurrentUser) => listTickets({ unread: true }, 'recent', user, 0, 10).total
    expect([unread(emily), unread(emi)]).toEqual([1, 1])
    setRead(id, emily.id, true)
    expect([unread(emily), unread(emi)]).toEqual([0, 1])
    receive({ subject: `Nachtrag [#${id}]`, date: Date.now() - HOUR }, { mailbox })
    expect(unread(emily)).toBe(1)
    updateTickets([id], { status: 'solved' }, SYSTEM)
    expect([unread(emily), unread(emi)]).toEqual([1, 0])
    setRead(id, emily.id, true)
    setRead(id, emily.id, false)
    expect(unread(emily)).toBe(1)
  })

  it('benachrichtigt bei Antworten Zugewiesene und Folgende', () => {
    const id = open()
    updateTickets([id], { assignee: emi.id }, SYSTEM)
    setFollow(id, emily.id, true)
    receive({ subject: `Nachtrag [#${id}]` }, { mailbox })
    expect(listNotifications(emi.id).items[0]).toMatchObject({
      type: 'reply',
      title: 'Mia Sommer hat geantwortet',
      body: 'Frage zur Rechnung',
    })
    expect(titles(emily)[0]).toBe('Mia Sommer hat geantwortet')
    addNote(id, { html: '<p>Schau mal</p>', mentions: [emily.id, emi.id] }, asActor(emily))
    expect(titles(emi)[0]).toBe('Emily Hartmann hat dich erwähnt')
    expect(titles(emily)[0]).toBe('Mia Sommer hat geantwortet')
  })
})

describe('Kunden und Entwürfe', () => {
  it('ordnet Organisationen über die Domain zu', () => {
    const id = open()
    const organization = saveOrganization(null, { name: 'Kunde AG', domains: ['https://www.example.org/start'] })
    expect(organization).toMatchObject({ domains: ['example.org'], contacts: 1, tickets: 1, openTickets: 1 })
    expect(ticketDetail(id, emily).contact.organization?.name).toBe('Kunde AG')
    expect(upsertContact({ name: '', email: 'emi.lang@example.org' })).toMatchObject({ name: 'Emi Lang', organization_id: organization.id })
    expect(() => saveOrganization(null, { name: 'Zwei', domains: ['gmail.com'] })).toThrow('Mailanbieter')
    expect(() => saveOrganization(null, { name: 'Zwei', domains: ['example.org'] })).toThrow('gehört schon zu')
  })

  it('führt Kunden zusammen und kennt danach beide Adressen', () => {
    const one = open()
    const two = open({ from: LEA, cc: [MIA] })
    const [mia, lea] = [ticket(one).contact_id, ticket(two).contact_id]
    mergeContacts(lea, mia, emily)
    expect(ticketDetail(two, emily)).toMatchObject({ contact: { email: MIA.email, aliases: [LEA.email], ticketCount: 2 }, cc: [] })
    expect(found('von:mia')).toEqual([one, two])
    expect(found('von:lea@winter')).toEqual([one, two])
    expect(ticket(open({ from: LEA })).contact_id).toBe(mia)
    expect(receive({ from: { name: '', email: LEA.email }, subject: `Nachtrag [#${one}]` }, { mailbox }).ticketId).toBe(one)
    expect(ticketDetail(one, emily)).toMatchObject({ replyTo: { email: LEA.email }, cc: [] })
    reply(one, undefined, { to: [LEA] })
    expect(ticket(one).waiting_since).toBeNull()
    expect(exportContact(mia)).toMatchObject({ contact: { email: MIA.email, otherAddresses: [LEA.email] } })
  })

  it('tauscht und gibt weitere Adressen frei', () => {
    const [mia, lea, emi] = [MIA, LEA, { name: 'Emi Lang', email: 'emi@example.org' }].map((person) => upsertContact(person).id) as [
      number,
      number,
      number,
    ]
    mergeContacts(lea, mia, emily)
    const taken = 'ist als weitere Adresse bei Mia Sommer hinterlegt'
    expect(() => saveContact(null, { email: LEA.email }, emily)).toThrow(taken)
    expect(() => saveContact(emi, { email: LEA.email }, emily)).toThrow(taken)
    expect(() => saveContact(emi, { aliases: [MIA.email] }, emily)).toThrow('gehört schon zu Mia Sommer')
    expect(saveContact(mia, { email: LEA.email }, emily)).toMatchObject({ email: LEA.email, aliases: [MIA.email] })
    expect(saveContact(mia, { aliases: [] }, emily).aliases).toEqual([])
    expect(saveContact(null, { name: 'Mia Neu', email: MIA.email }, emily)).toMatchObject({ name: 'Mia Neu', aliases: [] })
  })

  it('dreht vertauschte Namen und erkennt Formularanfragen', () => {
    expect(upsertContact({ name: '"Sommer, Emi"', email: 'emi@example.org' }).name).toBe('Emi Sommer')
    const id = receiveForm({ name: 'Lea Winter', email: LEA.email, subject: '', text: 'Hallo\nWelt', files: [] })
    expect(ticket(id)).toMatchObject({ channel: 'form', subject: '(Kein Betreff)', mailbox_id: mailbox.id, snippet: 'Hallo Welt' })
  })

  it('speichert Entwürfe je Person und räumt leere weg', () => {
    const id = open()
    const draft = { mode: 'reply' as const, html: '<p>Entwurf</p>', to: [MIA], cc: [], bcc: [], attachments: [] }
    saveDraft(id, emily.id, draft)
    expect(listTickets({}, 'recent', emily, 0, 1).items[0]!.draft).toBe(true)
    expect(listTickets({}, 'recent', emi, 0, 1).items[0]!.draft).toBe(false)
    saveDraft(id, emily.id, { ...draft, html: '<p></p>' })
    expect(loadDraft(id, emily.id)).toBeNull()
  })
})
