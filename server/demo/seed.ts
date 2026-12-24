import { addExtras } from './extras.ts'
import { DEMO_PASSWORD, type Priority, type TagColor } from '../../shared/domain.ts'
import { addWorkingMinutes, DEFAULT_HOURS, germanHolidays, zonedParts } from '../../shared/hours.ts'
import type { Address, TicketFilter } from '../../shared/types.ts'
import { db } from '../db/index.ts'
import type { TicketRow } from '../db/rows.ts'
import { encrypt, hashPassword, randomToken } from '../lib/crypto.ts'
import { storage } from '../lib/storage.ts'
import { escapeHtml, textToHtml } from '../mail/html.ts'
import { SYSTEM, type Actor } from '../services/actor.ts'
import { installDefaults } from '../services/defaults.ts'
import { addEvent } from '../services/events.ts'
import { getSettings, saveSettings } from '../services/settings.ts'
import { slaOnCreate } from '../services/sla.ts'
import { createTicket, getTicket, insertMessage, recomputeTicket } from '../services/tickets.ts'
import { demoFiles, type DemoFile } from './files.ts'
import { comments, templates } from './history.ts'
import { letterOriginal, letterText } from './letter.ts'
import { boxes, customer, customers, organizations, team } from './people.ts'
import { stories, type Colleague, type Line, type Story } from './stories.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const COLLEAGUES: Colleague[] = ['Emily', 'Mia', 'Lea', 'Emi']

const extraTags: [string, TagColor][] = [
  ['E-Mail', 'purple'],
  ['Domain', 'teal'],
  ['Konto', 'gray'],
  ['Kündigung', 'red'],
  ['Dringend', 'red'],
  ['Beschwerde', 'pink'],
  ['Vertrieb', 'green'],
  ['Umzug', 'blue'],
  ['Datenschutz', 'gray'],
  ['Bewerbung', 'gray'],
  ['Lob', 'green'],
]

const views: { name: string; filter: TicketFilter; sort: string; shared: boolean }[] = [
  { name: 'Dringend und offen', filter: { status: ['new', 'open'], priority: ['urgent', 'high'] }, sort: 'sla', shared: true },
  { name: 'Rechnungsfragen', filter: { mailbox: [2], status: ['new', 'open', 'pending'] }, sort: 'recent', shared: true },
]

const signature = (area: string) => `<p>{{agent.name}}<br>${area}, Polarhafen</p><p>Webhosting aus dem Norden</p>`

function generator(seed: number) {
  let state = seed
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
  return {
    next,
    pick: <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!,
    between: (low: number, high: number) => low + next() * (high - low),
    normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
  }
}

type Random = ReturnType<typeof generator>

interface World {
  now: number
  random: Random
  tags: Map<string, number>
  files: Map<DemoFile, { name: string; mime: string; size: number; hash: string }>
  policy: number
}

const userId = (name: Colleague) => COLLEAGUES.indexOf(name) + 1
const userActor = (id: number): Actor => ({ kind: 'user', id, name: team[id - 1]!.name })
const customerActor = (index: number): Actor => ({ kind: 'contact', id: index + 1, name: customers[index]!.name })
const customerAddress = (index: number): Address => ({ name: customers[index]!.name, email: customers[index]!.email })
const named = (id: number) => ({ id, name: team[id - 1]!.name })

function mention(text: string) {
  return team.reduce(
    (html, person, index) => html.replaceAll(`@${person.name}`, `<span data-mention="${index + 1}">@${person.name}</span>`),
    text,
  )
}

const written = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' })

function quote(author: Address, at: number, html: string) {
  return `<p>Am ${written.format(at)} schrieb ${escapeHtml(author.name)} &lt;${author.email}&gt;:</p><blockquote>${html}</blockquote>`
}

interface Post {
  ticketId: number
  by: { user: number } | { customer: number }
  box: number
  at: number
  html: string
  note?: boolean
  attachments?: string[]
  previous?: { author: Address; at: number; html: string } | null
  subject: string
  extra?: Partial<Parameters<typeof insertMessage>[0]>
}

function post({ ticketId, by, box, at, html, note, attachments, previous, subject, extra }: Post) {
  const inbound = 'customer' in by
  const mailbox = boxes[box]!
  const mail: Address = { name: mailbox.name, email: mailbox.email }
  const other = db.get<{ name: string; email: string }>(
    'SELECT c.name, c.email FROM tickets t JOIN contacts c ON c.id = t.contact_id WHERE t.id = ?',
    ticketId,
  )!
  const from: Address = inbound
    ? customerAddress(by.customer)
    : { name: team[by.user - 1]!.name, email: note ? team[by.user - 1]!.email : mailbox.email }
  insertMessage({
    ticketId,
    type: inbound ? 'inbound' : note ? 'note' : 'outbound',
    userId: inbound ? null : by.user,
    contactId: inbound ? by.customer + 1 : null,
    mailboxId: note ? null : box + 1,
    from,
    to: note ? [] : inbound ? [mail] : [other],
    subject: note ? '' : previous ? `Re: ${subject}` : subject,
    html,
    quoted: inbound && previous ? quote(previous.author, previous.at, previous.html) : null,
    messageId: note ? null : `<demo.${ticketId}.${at}@${inbound ? 'mail.example.org' : 'example.com'}>`,
    headers: inbound
      ? `From: ${from.name} <${from.email}>\nTo: ${mail.name} <${mail.email}>\nSubject: ${subject}\nDate: ${new Date(at).toUTCString()}\nMessage-ID: <demo.${ticketId}.${at}@mail.example.org>\nDKIM-Signature: v=1; a=rsa-sha256; d=example.org\nAuthentication-Results: mail.example.com; spf=pass; dkim=pass`
      : null,
    state: inbound || note ? 'received' : 'sent',
    createdAt: at,
    attachments: attachments ?? [],
    ...extra,
  })
  return { author: from, at, html }
}

function setup(now: number, password: string) {
  team.forEach((person, index) =>
    db.insert('users', {
      ...person,
      password,
      prefs: {},
      last_seen_at: now - index * 11 * MINUTE,
      created_at: now - 400 * DAY,
    }),
  )
  db.insert('teams', { name: 'Technik' })
  db.insert('teams', { name: 'Kundenservice' })
  for (const [group, member] of [
    [1, 2],
    [1, 4],
    [2, 1],
    [2, 3],
  ] as const)
    db.insert('team_members', { team_id: group, user_id: member })
  boxes.forEach((box, index) =>
    db.insert('mailboxes', {
      name: box.name,
      email: box.email,
      imap_host: 'imap.example.com',
      imap_port: 993,
      imap_security: 'tls',
      imap_user: box.email,
      imap_secret: encrypt('demo'),
      smtp_host: 'smtp.example.com',
      smtp_port: 465,
      smtp_security: 'tls',
      smtp_user: box.email,
      smtp_secret: encrypt('demo'),
      demo: true,
      import_done: true,
      signature: signature(['Kundenservice', 'Buchhaltung', 'Vertrieb'][index]!),
      auto_reply: index === 0,
      auto_reply_subject: 'Ihre Anfrage {{ticket.nummer}} ist angekommen',
      auto_reply_html:
        '<p>Guten Tag {{kunde.name}},</p><p>Ihre Nachricht ist bei uns angekommen und hat die Nummer {{ticket.nummer}}. Wir melden uns so schnell wie möglich.</p><p>Ihr Team von Polarhafen</p>',
      last_sync_at: now - 40_000,
      created_at: now - 380 * DAY,
    }),
  )
  organizations.forEach((entry) =>
    db.insert('organizations', { name: entry.name, domains: [entry.domain], notes: entry.notes, created_at: now - 300 * DAY }),
  )
  const year = new Date(now).getFullYear()
  saveSettings({
    workspace: 'Polarhafen',
    publicUrl: 'https://support.example.com',
    survey: { ...getSettings().survey, enabled: true },
    hours: { ...DEFAULT_HOURS, holidays: [year, year + 1].flatMap((entry) => germanHolidays(entry).map((day) => day.date)) },
    form: {
      enabled: true,
      mailboxId: 1,
      title: 'Kontakt zu Polarhafen',
      intro: 'Schreiben Sie uns, worum es geht. Wir antworten per E-Mail, meist innerhalb weniger Stunden.',
      success: 'Danke für Ihre Nachricht. Wir melden uns so schnell wie möglich per E-Mail.',
    },
    help: { enabled: true, title: 'Wie können wir helfen?', intro: 'Anleitungen zu Rechnungen, E-Mail und Ihrer Webseite.' },
  })
  installDefaults(1)
  db.run("DELETE FROM tags WHERE name IN ('Bestellung', 'Rückgabe', 'Feedback')")
  for (const [name, color] of extraTags) db.insert('tags', { name, color })
  for (const [index, view] of views.entries()) db.insert('views', { ...view, user_id: 1, position: index })
  db.insert('webhooks', {
    name: 'Discord #support',
    url: 'https://discord.com/api/webhooks/000000000000000000/beispiel',
    format: 'discord',
    events: ['ticket.created', 'sla.breached'],
    secret: randomToken(),
    enabled: false,
  })
  const entries = [
    [1, 'Postfach verbunden', 'vertrieb@example.com', 40.71],
    [2, 'Regel geändert', 'Dringende Anfragen priorisieren', 25.64],
    [1, 'Mitglied eingeladen', 'emi@example.com', 18.8],
    [1, 'Einstellungen gespeichert', 'Geschäftszeiten', 5.55],
  ] as const
  for (const [user, action, detail, days] of entries)
    db.insert('audit', { user_id: user, action, detail, created_at: Math.round(now - days * DAY) })
}

function readBy(ticketId: number, at: number, users = [1, 2, 3, 4]) {
  for (const user of users) db.run('INSERT OR REPLACE INTO reads (ticket_id, user_id, read_at) VALUES (?, ?, ?)', ticketId, user, at)
}

const PEAKS = [0.2, 0.1, 0.1, 0.1, 0.1, 0.3, 0.8, 2, 5, 8, 9, 7, 4.5, 5, 6.5, 6, 4.5, 3, 2, 1.5, 1.4, 1.1, 0.7, 0.4]
const PEAK_SUM = PEAKS.reduce((sum, value) => sum + value, 0)
const VOLUME = [6.2, 5.2, 4.8, 4.4, 3.6, 1.1, 0.9]

function hourOf(random: Random) {
  let left = random.next() * PEAK_SUM
  for (const [hour, weight] of PEAKS.entries()) {
    left -= weight
    if (left <= 0) return hour
  }
  return 12
}

const starters = ['', '', '', '\n\nVielen Dank schon mal!', '\n\nEs ist nicht super eilig.', '\n\nKönnt ihr mir kurz Bescheid geben?']

function past({ now, random, tags, policy }: World, days: number) {
  const hours = { ...DEFAULT_HOURS }
  for (let ago = days; ago >= 2; ago--) {
    const day = zonedParts(now - ago * DAY, 'Europe/Berlin')
    const trend = ago / days
    const amount = Math.max(0, Math.round(VOLUME[day.weekday]! * random.between(0.65, 1.35)))
    for (let index = 0; index < amount; index++) {
      const template = random.pick(templates)
      const who = Math.floor(random.next() * customers.length)
      const created = Math.floor((now - ago * DAY) / DAY) * DAY + (hourOf(random) - 1) * HOUR + Math.floor(random.next() * HOUR)
      const agent = random.pick([1, 2, 2, 2, 3, 3, 3, 4])
      const minutes = Math.exp(Math.log(52 + 130 * trend) + random.normal() * 0.8)
      const answered = Math.round(Math.max(created + 3 * MINUTE, addWorkingMinutes(created, minutes, hours)))
      if (answered > now - 30 * HOUR) continue
      const person = customers[who]!
      const priority: Priority = template.priority ?? (random.next() < 0.08 ? 'high' : random.next() < 0.1 ? 'low' : 'normal')
      const id = createTicket(
        {
          subject: template.subject,
          contactId: who + 1,
          channel: random.next() < 0.12 ? 'form' : 'email',
          mailboxId: template.box + 1,
          priority,
          type: template.type,
          assigneeId: agent,
          teamId: template.tag === 'Technik' ? 1 : 2,
          tags: [tags.get(template.tag)!],
          createdAt: created,
          imported: true,
        },
        customerActor(who),
      )
      const question = post({
        ticketId: id,
        by: { customer: who },
        box: template.box,
        at: created,
        subject: template.subject,
        html: textToHtml(`${template.ask}${random.pick(starters)}\n\nViele Grüße\n${person.name}`),
      })
      addEvent(
        id,
        'assignee',
        userActor(agent),
        { from: null, to: named(agent) },
        answered - Math.min(4 * MINUTE, Math.round((answered - created) / 2)),
      )
      const reply = post({
        ticketId: id,
        by: { user: agent },
        box: template.box,
        at: answered,
        previous: question,
        subject: template.subject,
        html: textToHtml(`Hallo ${person.name.split(' ')[0]},\n\n${template.answer}\n\nViele Grüße\n${team[agent - 1]!.name}`),
      })
      let last = answered
      if (random.next() < 0.22) {
        const asked = answered + Math.round(random.between(20, 420) * MINUTE)
        const more = post({
          ticketId: id,
          by: { customer: who },
          box: template.box,
          at: asked,
          previous: reply,
          subject: template.subject,
          html: textToHtml(
            random.pick([
              'Danke! Muss ich danach noch etwas beachten?',
              'Hm, bei mir sieht es noch genauso aus. Dauert das etwas?',
              'Kurze Rückfrage: Gilt das auch für unsere zweite Seite?',
            ]),
          ),
        })
        last = Math.round(Math.max(asked + 4 * MINUTE, addWorkingMinutes(asked, random.between(8, 160), hours)))
        post({
          ticketId: id,
          by: { user: agent },
          box: template.box,
          at: last,
          previous: more,
          subject: template.subject,
          html: textToHtml(
            random.pick([
              'Nein, das war schon alles. Wenn noch etwas ist, antworte einfach hier.',
              'Das kann bis zu einer Stunde dauern. Ich habe eben nachgesehen, jetzt ist es überall angekommen.',
              'Ja, ich habe es dort auch gleich eingestellt.',
            ]),
          ),
        })
      } else if (template.thanks && random.next() < 0.55) {
        last = answered + Math.round(random.between(6, 300) * MINUTE)
        post({
          ticketId: id,
          by: { customer: who },
          box: template.box,
          at: last,
          previous: reply,
          subject: template.subject,
          html: textToHtml(template.thanks),
        })
      }
      const solved = Math.round(
        Math.min(last + (random.next() < 0.3 ? random.between(24, 170) : random.between(0.2, 9)) * HOUR, now - 2 * HOUR),
      )
      const closed = solved + 7 * DAY
      const done = closed < now
      addEvent(id, 'status', userActor(agent), { from: 'open', to: 'solved' }, solved)
      if (done)
        addEvent(
          id,
          'status',
          { kind: 'rule', id: 2, name: 'Gelöste Tickets nach 7 Tagen schließen' },
          { from: 'solved', to: 'closed' },
          closed,
        )
      const score = random.next() < 0.42 && solved + DAY < now ? (random.next() < 0.88 + 0.08 * (1 - trend) ? 'good' : 'bad') : null
      const rated = solved + Math.round(random.between(25, 60) * HOUR)
      db.update('tickets', id, {
        status: done ? 'closed' : 'solved',
        solved_at: solved,
        solved_by: agent,
        closed_at: done ? closed : null,
        sla_id: policy,
        reply_breached: random.next() < 0.04 + 0.09 * trend,
        ...(score && rated < now
          ? {
              survey_score: score,
              survey_at: rated,
              survey_sent_at: solved + DAY,
              survey_token: randomToken(),
              survey_comment: random.next() < 0.35 ? random.pick(comments[score]) : null,
            }
          : {}),
      })
      readBy(id, now)
    }
  }
}

function attach(world: World, keys: DemoFile[], ticketId: number, at: number) {
  return keys.map((key) => {
    const file = world.files.get(key)!
    const id = randomToken(12)
    db.insert('attachments', { id, ticket_id: ticketId, user_id: null, ...file, inline: false, created_at: at })
    return id
  })
}

function tell(world: World, story: Story, known: Map<string, number>) {
  const { now, tags } = world
  const at = (line: Line) => Math.round(now - line.ago * HOUR)
  const who = customer(story.who)
  const first = story.lines[0]!
  const start = at(first)
  const assignee = story.assignee ? userId(story.assignee) : null
  const id = createTicket(
    {
      subject: story.subject,
      contactId: who + 1,
      channel: story.channel ?? 'email',
      mailboxId: story.box + 1,
      priority: story.priority ?? 'normal',
      type: story.type ?? null,
      assigneeId: assignee,
      teamId: story.team === 'Technik' ? 1 : story.team === 'Kundenservice' ? 2 : null,
      tags: (story.tags ?? []).map((name) => tags.get(name)!),
      cc: (story.cc ?? []).map((surname) => customerAddress(customer(surname))),
      createdAt: start,
      spam: story.spam ?? false,
      followUpOf: story.followUpOf ? (known.get(story.followUpOf) ?? null) : null,
      createdBy: story.channel === 'agent' && first.by !== 'kunde' ? userId(first.by) : null,
      imported: true,
    },
    story.channel === 'agent' && first.by !== 'kunde' ? userActor(userId(first.by)) : customerActor(who),
  )
  if (story.key) known.set(story.key, id)
  const answer = story.lines.find((line) => line.by !== 'kunde')
  if (assignee && answer && story.channel !== 'agent') {
    const taken = Math.max(start + MINUTE, at(answer) - 6 * MINUTE)
    addEvent(id, 'assignee', userActor(assignee), { from: null, to: named(assignee) }, taken)
    if (story.priority && story.priority !== 'normal')
      addEvent(id, 'priority', userActor(assignee), { from: 'normal', to: story.priority }, taken + 20_000)
    if (story.tags?.length) addEvent(id, 'tags', userActor(assignee), { added: story.tags, removed: [] }, taken + 40_000)
  }
  let previous: Post['previous'] = null
  for (const line of story.lines) {
    const time = at(line)
    const attachments = line.files ? attach(world, line.files, id, time) : []
    const base = { ticketId: id, box: story.box, subject: story.subject, attachments }
    if (line.by === 'kunde') {
      previous = post({
        ...base,
        by: { customer: who },
        at: time,
        previous,
        html: story.letter ? letterText : textToHtml(line.text),
        ...(story.letter ? { extra: { original: letterOriginal, remoteImages: 3 } } : {}),
      })
      continue
    }
    const html = line.note ? mention(textToHtml(line.text)) : textToHtml(line.text)
    const scheduled = line.state === 'scheduled'
    const sent = post({
      ...base,
      by: { user: userId(line.by) },
      at: scheduled ? now - 20 * MINUTE : time,
      note: line.note ?? false,
      previous,
      html,
      extra: line.state === 'scheduled' ? { state: 'queued', sendAt: time } : line.state ? { state: line.state } : {},
    })
    if (line.state === 'failed' || line.state === 'bounced') {
      db.run('UPDATE messages SET error = ?, attempts = 5 WHERE id = (SELECT MAX(id) FROM messages)', line.error ?? null)
      if (line.state === 'bounced') addEvent(id, 'bounce', SYSTEM, { email: customers[who]!.email, reason: line.error }, time + 90_000)
    }
    if (!line.note) previous = sent
  }
  finish(world, story, id, assignee, start, known)
}

function finish({ now, policy }: World, story: Story, id: number, assignee: number | null, start: number, known: Map<string, number>) {
  const last = db.value<number>("SELECT MAX(created_at) FROM messages WHERE ticket_id = ? AND state != 'queued'", id)!
  const actor = assignee ? userActor(assignee) : SYSTEM
  const done = story.status === 'solved' || story.status === 'closed'
  if (['pending', 'hold', 'solved'].includes(story.status) || (story.status === 'closed' && !story.mergedInto)) {
    addEvent(id, 'status', actor, { from: 'open', to: story.status }, last + 4000)
  }
  const target = story.mergedInto ? known.get(story.mergedInto) : undefined
  if (target) {
    addEvent(id, 'merged', userActor(1), { into: target }, last + HOUR)
    addEvent(target, 'merged', userActor(1), { from: id }, last + HOUR)
  }
  if (story.snooze) addEvent(id, 'snoozed', actor, { until: now + story.snooze * HOUR }, last + 5 * MINUTE)
  if (story.spam) addEvent(id, 'spam', SYSTEM, { value: true }, start + 1000)
  if (story.trash) addEvent(id, 'trash', userActor(1), { value: true }, last + HOUR)
  recomputeTicket(id)
  db.update('tickets', id, {
    status: story.status,
    solved_at: done ? last + 4000 : null,
    solved_by: done ? assignee : null,
    closed_at: story.status === 'closed' ? last + 7 * DAY : null,
    snoozed_until: story.snooze ? now + story.snooze * HOUR : null,
    deleted_at: story.trash ? last + HOUR : null,
    merged_into: target ?? null,
    imported: 0,
    sla_id: done ? policy : null,
    updated_at: now,
    ...(story.score
      ? {
          survey_score: story.score,
          survey_comment: story.comment ?? null,
          survey_at: last + 26 * HOUR,
          survey_sent_at: last + DAY,
          survey_token: randomToken(),
        }
      : {}),
  })
  if (!done && !story.spam && !story.trash) deadline(id, now)
  if (!story.unread) readBy(id, now)
  else readBy(id, start - 1)
  if (story.draft) {
    db.insert('drafts', {
      ticket_id: id,
      user_id: 1,
      updated_at: now - 25 * MINUTE,
      data: { mode: 'reply', html: story.draft, to: [customerAddress(customer(story.who))], cc: [], bcc: [], attachments: [] },
    })
  }
}

function deadline(id: number, now: number) {
  slaOnCreate(id)
  const ticket = getTicket(id) as TicketRow
  if (ticket.reply_due !== null && ticket.reply_due <= now) {
    db.update('tickets', id, { reply_breached: 1, alerted_due: ticket.reply_due })
    addEvent(id, 'sla', SYSTEM, { kind: 'reply', due: ticket.reply_due }, ticket.reply_due)
  }
  if (ticket.solve_due !== null && ticket.solve_due <= now) {
    db.update('tickets', id, { solve_breached: 1 })
    addEvent(id, 'sla', SYSTEM, { kind: 'solve', due: ticket.solve_due }, ticket.solve_due)
  }
}

function bell(now: number) {
  const find = (part: string) =>
    db.get<{ id: number; subject: string }>('SELECT id, subject FROM tickets WHERE subject LIKE ? ORDER BY id DESC LIMIT 1', `%${part}%`)!
  const entries = [
    ['new', 'Neues Ticket von Mia Krüger', 'Rechnung für Dezember', 0.3, false],
    ['reply', 'Mia Weiß hat geantwortet', 'Dritte Störung', 5.2, false],
    ['reply', 'Emi Tanaka hat geantwortet', 'landen bei Kunden im Spam', 7.5, false],
    ['reply', 'Emily Nowak hat geantwortet', 'Doppelte Abbuchung', 9, true],
    ['assigned', 'Mia Sommer hat dir ein Ticket zugewiesen', 'Sicherung vom 14.', 12, true],
    ['survey', 'Emi Böhm hat mit „Gut“ bewertet', 'PHP 8.5', 4, true],
  ] as const
  for (const [type, title, part, ago, read] of entries) {
    const ticket = find(part)
    const at = Math.round(now - ago * HOUR)
    db.insert('notifications', {
      user_id: 1,
      ticket_id: ticket.id,
      type,
      title,
      body: ticket.subject,
      read_at: read ? at + HOUR : null,
      created_at: at,
    })
  }
}

export async function installDemo(options: { days?: number } = {}): Promise<void> {
  if (db.value('SELECT 1 FROM users LIMIT 1')) return
  const files: World['files'] = new Map()
  for (const key of Object.keys(demoFiles) as DemoFile[]) {
    const { name, mime, data } = demoFiles[key]()
    files.set(key, { name, mime, size: data.byteLength, hash: await storage.put(data) })
  }
  const now = Date.now()
  const password = await hashPassword(DEMO_PASSWORD)
  db.tx(() => {
    setup(now, password)
    customers.forEach((person, index) =>
      db.insert('contacts', {
        name: person.name,
        email: person.email,
        organization_id: person.firm === null ? null : person.firm + 1,
        phone: index % 7 === 0 ? `0221 555 01${String(10 + index)}` : '',
        notes: person.name === 'Mia Weiß' ? 'Möchte bei Störungen angerufen werden, nicht nur eine Mail.' : '',
        blocked: person.name === 'Emi Decker',
        last_seen_at: null,
        created_at: now - Math.round((130 + index) * DAY),
      }),
    )
    const tags = new Map(db.all<{ id: number; name: string }>('SELECT id, name FROM tags').map((tag) => [tag.name, tag.id]))
    const policy = db.value<number>('SELECT id FROM sla_policies LIMIT 1')!
    const world: World = { now, random: generator(20261222), tags, files, policy }
    past(world, options.days ?? 120)
    db.run('UPDATE tickets SET imported = 0')
    const known = new Map<string, number>()
    for (const story of stories.toSorted((left, right) => right.lines[0]!.ago - left.lines[0]!.ago)) {
      if (!story.mergedInto) tell(world, story, known)
    }
    for (const story of stories) if (story.mergedInto) tell(world, story, known)
    db.run('UPDATE contacts SET last_seen_at = (SELECT MAX(last_inbound_at) FROM tickets WHERE contact_id = contacts.id)')
    db.insert('followers', { ticket_id: known.get('abbuchung'), user_id: 2 })
    db.run('UPDATE macros SET uses = 40 - id * 6')
    db.run('UPDATE rules SET runs = 11 + id * 173, last_run_at = ? WHERE enabled = 1', now - 3 * HOUR)
    addExtras(now, known)
    bell(now)
  })
}
