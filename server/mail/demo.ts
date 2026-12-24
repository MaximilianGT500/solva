import { firstName } from '../../shared/placeholders.ts'
import type { Address, MailboxLog, MailboxStatus } from '../../shared/types.ts'
import { db, parseJson } from '../db/index.ts'
import type { ContactRow, MailboxRow, MessageRow, TicketRow } from '../db/rows.ts'
import { hub } from '../lib/hub.ts'
import { receiveMail, type InboundMail } from '../services/inbound.ts'
import { markSending, markSent } from '../services/messages.ts'
import { htmlToText, textToHtml } from './html.ts'

const TICK = 500
const SEND_TIME = 1000
const REPLY_AFTER = 6000
const REPLY_SPREAD = 4000
const REPLIES_PER_TICKET = 2
const DEMO_ID = 'demo.solva'

const ANSWERS: { pattern: RegExp; texts: string[] }[] = [
  {
    pattern: /(screenshot|bildschirmfoto|foto|bild)[^.!]*\?/i,
    texts: [
      'ein Bild kann ich heute Abend machen, wenn ich wieder am Rechner bin. Die Meldung lautet „Verbindung fehlgeschlagen“, falls das schon hilft.',
    ],
  },
  {
    pattern: /(bestellnummer|kundennummer|rechnungsnummer|nummer)[^.!]*\?/i,
    texts: ['die Nummer ist 48213. Sie steht auch oben rechts auf der Bestätigung, die ich bekommen habe.'],
  },
  {
    pattern: /(wann|termin|anruf|telefon|passt)[^.!]*\?/i,
    texts: ['morgen zwischen 10 und 12 Uhr passt es mir gut. Sie erreichen mich auch gern per E-Mail.'],
  },
  {
    pattern: /\?/,
    texts: [
      'ja, genau so ist es. Ich habe es gerade noch einmal ausprobiert, das Ergebnis ist dasselbe.',
      'danke für die Rückfrage. Ich nutze die aktuelle Version auf einem MacBook, das Problem tritt seit gestern auf.',
    ],
  },
  {
    pattern: /erstatt|gutschrift|rückzahlung|zurück(gezahlt|überwiesen)/i,
    texts: ['vielen Dank, das ging schnell. Ich melde mich, falls das Geld bis Ende nächster Woche nicht da ist.'],
  },
  {
    pattern: /versand|paket|liefer|sendung|unterwegs/i,
    texts: ['prima, dann warte ich auf das Paket. Danke für die schnelle Auskunft.'],
  },
  {
    pattern: /behoben|gelöst|repariert|korrigiert|aktualisiert|wieder erreichbar/i,
    texts: ['es funktioniert wieder. Vielen Dank für die schnelle Hilfe!'],
  },
  {
    pattern: /rechnung|beleg/i,
    texts: ['die Rechnung ist angekommen und jetzt stimmt alles. Danke!'],
  },
]
const THANKS = [
  'vielen Dank für die schnelle Antwort. Das hilft mir weiter.',
  'super, danke für die ausführliche Erklärung. Damit komme ich zurecht.',
  'danke, das war genau die Information, die mir gefehlt hat.',
]
const FRESH: { from: Address; subject: string; text: string; urgent?: boolean }[] = [
  {
    from: { name: 'Lea Brandt', email: 'lea.brandt@example.org' },
    subject: 'Lieferadresse ändern',
    text: 'Guten Tag,\n\nich bin umgezogen und habe gestern noch an die alte Adresse bestellt. Können Sie die Lieferung umleiten? Die neue Adresse ist Lindenweg 4 in 50667 Köln.\n\nViele Grüße\nLea Brandt',
  },
  {
    from: { name: 'Mia Sommer', email: 'mia.sommer@example.com' },
    subject: 'Anmeldung klappt nicht mehr',
    text: 'Hallo,\n\nseit heute früh komme ich nicht mehr in mein Konto. Nach dem Absenden lädt die Seite endlos. Ich brauche die Unterlagen bis heute Nachmittag.\n\nDanke und Grüße\nMia Sommer',
    urgent: true,
  },
  {
    from: { name: 'Emi Vogel', email: 'emi.vogel@example.com' },
    subject: 'Rabatt für gemeinnützige Vereine?',
    text: 'Liebes Team,\n\nwir sind ein kleiner Sportverein und würden gern mit acht Leuten starten. Gibt es einen vergünstigten Tarif?\n\nHerzliche Grüße\nEmi Vogel',
  },
]

const timers = new Set<ReturnType<typeof setTimeout>>()
let poll: ReturnType<typeof setInterval> | null = null
let next = 0
let lastFetch = 0

const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!
const token = () => Math.random().toString(36).slice(2, 12)

function later(ms: number, work: () => void) {
  const timer = setTimeout(() => {
    timers.delete(timer)
    try {
      work()
    } catch (error) {
      console.error(error)
    }
  }, ms)
  timers.add(timer)
}

function mailFrom(from: Address, mailbox: MailboxRow, subject: string, text: string, link?: MessageRow): InboundMail {
  const html = textToHtml(text)
  return {
    messageId: `<${DEMO_ID}.${Date.now().toString(36)}.${token()}@example.com>`,
    inReplyTo: link?.message_id ?? null,
    references: link?.message_id ? [...parseJson<string[]>(link.refs, []), link.message_id] : [],
    from,
    replyTo: null,
    to: [{ name: mailbox.name, email: mailbox.email }],
    cc: [],
    subject,
    date: Date.now(),
    html,
    quoted: null,
    original: null,
    remoteImages: 0,
    text,
    headers: `From: ${from.name} <${from.email}>\r\nTo: ${mailbox.email}\r\nSubject: ${subject}\r\nX-Demo: Diese Mail ist simuliert`,
    files: [],
    automatic: false,
    bulk: false,
    spam: false,
    urgent: false,
  }
}

function answerFor(text: string, round: number) {
  if (round) return pick(THANKS)
  return pick(ANSWERS.find(({ pattern }) => pattern.test(text))?.texts ?? THANKS)
}

function simulateReply(messageId: number) {
  const message = db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', messageId)
  if (!message || message.state !== 'sent' || message.automatic || !message.user_id) return
  const ticket = db.get<TicketRow>('SELECT * FROM tickets WHERE id = ?', message.ticket_id)
  const mailbox = db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', message.mailbox_id)
  if (!ticket || !mailbox || ticket.spam || ticket.deleted_at || ticket.merged_into) return
  if (ticket.status === 'solved' || ticket.status === 'closed') return
  const contact = db.get<ContactRow>('SELECT * FROM contacts WHERE id = ?', ticket.contact_id)!
  const recipients = parseJson<Address[]>(message.recipients, [])
  if (!recipients.some(({ email }) => email.toLowerCase() === contact.email.toLowerCase())) return
  const round = db.value<number>('SELECT COUNT(*) FROM messages WHERE ticket_id = ? AND message_id LIKE ?', ticket.id, `<${DEMO_ID}.%`)!
  if (round >= REPLIES_PER_TICKET) return
  const text = `Hallo,\n\n${answerFor(htmlToText(message.html), round)}\n\nViele Grüße\n${firstName(contact.name)}`
  receiveMail(mailFrom({ name: contact.name, email: contact.email }, mailbox, `Re: ${ticket.subject}`, text, message), { mailbox })
}

function deliver({ id }: { id: number }) {
  markSending(id)
  later(SEND_TIME, () => {
    markSent(id)
    later(REPLY_AFTER + Math.random() * REPLY_SPREAD, () => simulateReply(id))
  })
}

const outgoing = (state: 'queued' | 'sending', until: number) =>
  db.all<{ id: number }>(
    `SELECT m.id FROM messages m JOIN mailboxes b ON b.id = m.mailbox_id
     WHERE b.demo = 1 AND m.type = 'outbound' AND m.state = ? AND m.send_at <= ? ORDER BY m.send_at, m.id`,
    state,
    until,
  )

function startDemo() {
  if (poll) return
  for (const { id } of outgoing('sending', Number.MAX_SAFE_INTEGER)) markSent(id)
  poll = setInterval(() => outgoing('queued', Date.now()).forEach(deliver), TICK)
}

function stopDemo() {
  if (poll) clearInterval(poll)
  poll = null
  for (const timer of timers) clearTimeout(timer)
  timers.clear()
}

const isDemo = (id: number) => db.value<number>('SELECT demo FROM mailboxes WHERE id = ?', id) === 1

export const demoEngine = {
  async start() {
    startDemo()
  },
  async stop() {
    stopDemo()
  },
  reload: (id: number) => hub.send({ type: 'mailbox', id }),
  remove: (id: number) => hub.send({ type: 'mailbox', id }),
  syncNow(id: number) {
    const mailbox = db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ? AND demo = 1 AND enabled = 1', id)
    if (!mailbox) return
    later(SEND_TIME, () => {
      const mail = FRESH[next]
      if (mail) {
        next++
        receiveMail({ ...mailFrom(mail.from, mailbox, mail.subject, mail.text), urgent: mail.urgent ?? false }, { mailbox })
      }
      lastFetch = Date.now()
      db.update('mailboxes', id, { last_sync_at: lastFetch })
      hub.send({ type: 'mailbox', id })
    })
  },
  status: (id: number): { status: MailboxStatus; detail: string | null } => ({
    status: isDemo(id) ? 'connected' : 'paused',
    detail: null,
  }),
  logs(id: number): MailboxLog[] {
    if (!isDemo(id)) return []
    const at = db.value<number>('SELECT created_at FROM mailboxes WHERE id = ?', id) ?? Date.now()
    return [
      ...(lastFetch ? [{ at: lastFetch, level: 'info' as const, text: 'Abruf abgeschlossen.' }] : []),
      { at, level: 'info', text: 'Demo-Postfach: Versand und Antworten sind simuliert, es wird keine echte Mail verschickt.' },
    ]
  },
}
