import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuleAction, RuleCondition, RuleEvent } from '../shared/rules.ts'
import { zonedTime } from '../shared/hours.ts'
import type { SlaTargets, WorkspaceSettings } from '../shared/types.ts'
import { db } from '../server/db/index.ts'
import type { MailboxRow, MessageRow } from '../server/db/rows.ts'
import { hmac } from '../server/lib/crypto.ts'
import type { CurrentUser } from '../server/lib/http.ts'
import { storage } from '../server/lib/storage.ts'
import { asActor, SYSTEM } from '../server/services/actor.ts'
import { installDefaults } from '../server/services/defaults.ts'
import { markSent, saveDraft, sendReply } from '../server/services/messages.ts'
import { listNotifications } from '../server/services/notifications.ts'
import { buildReport, reportCsv } from '../server/services/reports.ts'
import { listRules, previewRule, runTimedRules, saveRule } from '../server/services/rules.ts'
import { everyHour, everyMinute, wakeTickets } from '../server/services/scheduler.ts'
import { saveSettings } from '../server/services/settings.ts'
import { checkDeadlines, listPolicies, savePolicy } from '../server/services/sla.ts'
import { answerSurvey, sendDueSurveys, surveyByToken } from '../server/services/survey.ts'
import { getTicket, updateTickets } from '../server/services/tickets.ts'
import { saveWebhook, testWebhook } from '../server/services/webhooks.ts'
import { addMailbox, addUser, DAY, HOUR, LEA, MIA, MINUTE, openDatabase, openStorage, receive } from './support.ts'

let emily: CurrentUser
let emi: CurrentUser
let mailbox: MailboxRow

const at = (day: number, hour: number, minute = 0) => zonedTime(2026, 6, day, hour, minute, 'Europe/Berlin')
const ticket = (id: number) => getTicket(id)!
const open = (patch = {}) => receive(patch, { mailbox }).ticketId
const titles = (user: CurrentUser) => listNotifications(user.id).items.map((item) => item.title)
const events = (id: number, type: string) => db.value<number>('SELECT COUNT(*) FROM events WHERE ticket_id = ? AND type = ?', id, type)
const automatic = (id: number) =>
  db.all<MessageRow>(`SELECT * FROM messages WHERE ticket_id = ? AND automatic = 1 AND type = 'outbound'`, id)

function answer(id: number, patch = {}) {
  const messageId = sendReply(id, { html: '<p>Antwort</p>', to: [MIA], cc: [], bcc: [], attachments: [], ...patch }, emily)
  markSent(messageId)
  return messageId
}

function rule(event: RuleEvent, conditions: RuleCondition[], actions: RuleAction[]) {
  return saveRule(null, { name: `Regel ${event}`, enabled: true, event, match: 'all', conditions, actions })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: at(8, 10) })
  openDatabase()
  emily = addUser('Emily Hartmann', 'owner', { undoSeconds: 0 })
  emi = addUser('Emi Berg')
  mailbox = addMailbox()
  return openStorage()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Fristen', () => {
  const targets: SlaTargets = { reply: 480, next: 240, solve: 960 }

  beforeEach(() => {
    const each = { urgent: { reply: 60, next: 60, solve: 120 }, high: targets, normal: targets, low: targets }
    savePolicy(null, { name: 'Standard', enabled: true, mailboxIds: [], organizationIds: [], targets: each })
  })

  it('pausiert beim Warten und läuft mit der Restzeit weiter', () => {
    const id = open()
    expect(ticket(id)).toMatchObject({ reply_due: at(9, 10), solve_due: at(10, 10) })
    vi.setSystemTime(at(8, 12))
    answer(id, { status: 'pending' })
    expect(ticket(id)).toMatchObject({ reply_due: null, solve_due: null, solve_left: 840 })
    vi.setSystemTime(at(10, 9))
    receive({ subject: `Nachtrag [#${id}]` }, { mailbox })
    expect(ticket(id)).toMatchObject({ status: 'open', reply_due: at(10, 13), solve_due: at(11, 15), solve_left: null })
  })

  it('richtet sich nach der Priorität', () => {
    const id = open()
    updateTickets([id], { priority: 'urgent' }, asActor(emily))
    expect(ticket(id)).toMatchObject({ reply_due: at(8, 11), solve_due: at(8, 12) })
  })

  it('meldet eine verpasste Frist genau einmal', () => {
    const id = open()
    updateTickets([id], { assignee: emi.id }, SYSTEM)
    vi.setSystemTime(at(9, 10, 1))
    checkDeadlines()
    checkDeadlines()
    expect(events(id, 'sla')).toBe(1)
    expect(titles(emi).filter((title) => title === 'Antwortfrist verpasst')).toHaveLength(1)
    expect(ticket(id)).toMatchObject({ reply_breached: 1, solve_breached: 0 })
    answer(id)
    expect(ticket(id)).toMatchObject({ reply_due: null, reply_breached: 1 })
  })

  it('gilt nicht für Import und Spam', () => {
    const imported = receive({}, { mailbox, imported: true }).ticketId
    const spam = open({ spam: true })
    expect([ticket(imported).sla_id, ticket(spam).sla_id]).toEqual([null, null])
  })
})

describe('Regeln', () => {
  it('reagiert auf jedes Ereignis', () => {
    const tag = db.insert('tags', { name: 'Nachfrage', color: 'blue' })
    rule('ticket.created', [{ field: 'body', op: 'contains', value: 'DRINGEND' }], [{ type: 'priority', value: 'urgent' }])
    rule('message.received', [], [{ type: 'addTag', value: tag }])
    rule('message.sent', [], [{ type: 'status', value: 'pending' }])
    rule('ticket.updated', [{ field: 'status', op: 'is', value: 'hold' }], [{ type: 'assign', value: emi.id }])
    const id = open({ text: 'Bitte dringend helfen' })
    expect(ticket(id)).toMatchObject({ priority: 'urgent', assignee_id: null })
    expect(ticket(open()).priority).toBe('normal')
    receive({ subject: `Nachtrag [#${id}]` }, { mailbox })
    expect(db.value('SELECT tag_id FROM ticket_tags WHERE ticket_id = ?', id)).toBe(tag)
    answer(id)
    expect(ticket(id)).toMatchObject({ status: 'pending', assignee_id: emily.id })
    updateTickets([id], { status: 'hold' }, asActor(emily))
    expect(ticket(id).assignee_id).toBe(emi.id)
    expect(titles(emi)[0]).toBe('Dir wurde ein Ticket zugewiesen')
    expect(listRules().map((entry) => entry.runs)).toEqual([1, 1, 1, 1])
    expect(events(id, 'rule')).toBe(4)
  })

  it('löst durch Regeln keine weiteren Änderungsregeln aus', () => {
    rule('ticket.created', [], [{ type: 'priority', value: 'high' }])
    rule('ticket.updated', [], [{ type: 'priority', value: 'low' }])
    expect(ticket(open()).priority).toBe('high')
  })

  it('verteilt reihum und überspringt Abwesende', () => {
    rule('ticket.created', [], [{ type: 'balance', value: null }])
    const lea = addUser('Lea Winter')
    db.update('users', emi.id, { away: true })
    expect([open(), open(), open()].map((id) => ticket(id).assignee_id)).toEqual([emily.id, lea.id, emily.id])
  })

  it('führt Zeitregeln je Ticket nur einmal bis zur nächsten Aktivität aus', () => {
    rule(
      'time',
      [
        { field: 'status', op: 'is', value: 'pending' },
        { field: 'hoursSinceActivity', op: 'over', value: 72 },
      ],
      [{ type: 'reply', value: '<p>Guten Tag {{kunde.name}}, brauchen Sie noch Hilfe?</p>' }],
    )
    const id = open()
    answer(id, { status: 'pending' })
    runTimedRules()
    expect(automatic(id)).toHaveLength(0)
    for (const day of [12, 13, 20]) {
      vi.setSystemTime(at(day, 10))
      runTimedRules()
    }
    expect(automatic(id)).toHaveLength(1)
    expect(automatic(id)[0]!.html).toContain('Guten Tag Mia Sommer')
    answer(id, { status: 'pending' })
    vi.setSystemTime(at(25, 10))
    runTimedRules()
    expect(automatic(id)).toHaveLength(2)
  })

  it('antwortet nicht auf automatische Mails', () => {
    rule('ticket.created', [], [{ type: 'reply', value: '<p>Danke</p>' }])
    expect(automatic(open({ automatic: true }))).toHaveLength(0)
    expect(automatic(open())).toHaveLength(1)
  })

  it('meldet verpasste Fristen an Regeln und zeigt eine Vorschau', () => {
    const slow: SlaTargets = { reply: 30, next: null, solve: null }
    savePolicy(null, {
      name: 'Kurz',
      enabled: true,
      mailboxIds: [mailbox.id],
      organizationIds: [],
      targets: { urgent: slow, high: slow, normal: slow, low: slow },
    })
    rule('sla.breached', [], [{ type: 'notify', value: 'admins' }])
    const id = open()
    vi.setSystemTime(at(8, 11))
    checkDeadlines()
    expect(titles(emily)).toContain('Regel sla.breached')
    const input = { name: '', enabled: true, event: 'time' as const, match: 'all' as const, actions: [] }
    expect(previewRule({ ...input, conditions: [{ field: 'email', op: 'ends', value: '@kunde.example.org' }] })).toEqual({
      matches: 1,
      sample: [{ id, subject: 'Frage zur Rechnung' }],
    })
  })

  it('bringt brauchbare Vorgaben mit', () => {
    installDefaults(emily.id)
    expect(listRules().map(({ enabled, event }) => [event, enabled])).toEqual([
      ['ticket.created', true],
      ['time', true],
      ['time', false],
    ])
    expect(listPolicies()).toMatchObject([{ name: 'Standard', enabled: true }])
    expect(ticket(open({ subject: 'Dringend: Ausfall' })).priority).toBe('urgent')
    const id = open()
    answer(id, { status: 'solved' })
    vi.setSystemTime(at(16, 10))
    runTimedRules()
    expect(ticket(id).status).toBe('closed')
  })
})

describe('Webhooks', () => {
  it('signiert den Inhalt und merkt sich das Ergebnis', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response('ok')
    })
    const hook = saveWebhook(null, {
      name: 'Test',
      url: 'https://example.com/hook',
      format: 'json',
      events: ['ticket.created', 'ticket.solved'],
      enabled: true,
    })
    saveWebhook(null, { name: 'Discord', url: 'https://example.com/discord', format: 'discord', events: ['ticket.solved'], enabled: true })
    const id = open()
    updateTickets([id], { status: 'solved' }, asActor(emily))
    await vi.waitFor(() => expect(calls).toHaveLength(3))
    const body = calls[0]!.init.body as string
    const headers = calls[0]!.init.headers as Record<string, string>
    expect(headers['x-solva-signature']).toBe(`sha256=${hmac(hook.secret, body)}`)
    expect(JSON.parse(body)).toMatchObject({ event: 'ticket.created', ticket: { id, contact: MIA } })
    const discord = calls.find((call) => call.url.endsWith('discord'))!
    expect(JSON.parse(discord.init.body as string).embeds[0].title).toBe(`#${id} Frage zur Rechnung`)
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
    expect(await testWebhook(hook.id)).toMatchObject({ lastStatus: 404 })
  })
})

describe('Umfragen', () => {
  const survey: WorkspaceSettings['survey'] = { enabled: true, delayHours: 24, subject: 'Wie war es?', html: '<p>Hallo</p>' }

  it('schreibt niemanden an, dessen Ticket vor dem Einschalten gelöst wurde', () => {
    const id = open()
    answer(id, { status: 'solved' })
    vi.setSystemTime(at(8, 11))
    saveSettings({ publicUrl: 'https://hilfe.example.com', survey })
    sendDueSurveys()
    vi.setSystemTime(at(9, 12))
    sendDueSurveys()
    expect(automatic(id)).toHaveLength(0)
  })

  it('fragt einmal nach und speichert die Antwort', () => {
    saveSettings({ publicUrl: 'https://hilfe.example.com', survey })
    const id = open()
    answer(id, { status: 'solved' })
    const unanswered = open({ from: LEA })
    updateTickets([unanswered], { status: 'solved' }, asActor(emily))
    sendDueSurveys()
    expect(automatic(id)).toHaveLength(0)
    vi.setSystemTime(at(9, 11))
    sendDueSurveys()
    sendDueSurveys()
    expect(automatic(unanswered)).toHaveLength(0)
    const [mail] = automatic(id)
    const token = ticket(id).survey_token!
    expect(automatic(id)).toHaveLength(1)
    expect(mail).toMatchObject({ subject: 'Wie war es?' })
    expect(mail!.html).toContain(`href="https://hilfe.example.com/bewerten/${token}?score=good"`)
    expect(surveyByToken(token)).toEqual({ workspace: 'Solva', subject: 'Frage zur Rechnung', score: null })
    answerSurvey(token, 'bad')
    answerSurvey(token, 'good', 'Doch gut')
    expect(ticket(id)).toMatchObject({ survey_score: 'good', survey_comment: 'Doch gut', status: 'solved' })
    expect(events(id, 'survey')).toBe(1)
    expect(titles(emily)[0]).toBe('Mia Sommer bewertet mit „Gut“')
    expect(surveyByToken('falsch')).toBeNull()
  })
})

describe('Berichte', () => {
  it('berechnet die Kennzahlen', () => {
    saveSettings({ hours: { enabled: true, timezone: 'Europe/Berlin', holidays: [], days: [] } })
    for (const [index, wait] of [10, 30, 50].entries()) {
      vi.setSystemTime(at(8 + index, 10))
      const id = open()
      vi.setSystemTime(at(8 + index, 10, wait))
      answer(id, { status: index === 2 ? 'pending' : 'solved' })
      if (index === 1) {
        vi.setSystemTime(at(9, 11))
        answer(id)
      }
    }
    vi.setSystemTime(at(11, 9))
    open({ subject: '=1+1', urgent: true })
    receive({ date: at(8, 8) }, { mailbox, imported: true })
    vi.setSystemTime(at(12, 0))
    const report = buildReport({ from: at(8, 0), to: at(12, 0) })
    expect(report.created).toEqual({ value: 5, previous: 0 })
    expect(report.solved.value).toBe(2)
    expect(report.firstResponse.value).toBe(30)
    expect(report.resolution.value).toBe(20)
    expect(report.replies.value).toBe(4)
    expect(report.oneTouch.value).toBe(0.5)
    expect(report.backlog).toEqual({ total: 3, new: 1, open: 1, pending: 1, hold: 0, unassigned: 2 })
    expect(report.series).toEqual([
      { date: '2026-06-08', created: 2, solved: 1, backlog: 1 },
      { date: '2026-06-09', created: 1, solved: 1, backlog: 1 },
      { date: '2026-06-10', created: 1, solved: 0, backlog: 2 },
      { date: '2026-06-11', created: 1, solved: 0, backlog: 3 },
    ])
    expect(report.heatmap[0]![10]).toBe(1)
    expect(report.heatmap[0]![8]).toBe(1)
    expect(report.heatmap[3]![9]).toBe(1)
    expect(report.responseBuckets[0]).toEqual({ label: 'Unter 1 Std.', count: 3 })
    expect(report.agents[0]).toMatchObject({ name: 'Emily Hartmann', solved: 2, replies: 4, firstResponse: 30 })
    expect(report.priorities.find((entry) => entry.priority === 'high')?.count).toBe(1)
    expect(buildReport({ from: at(8, 0), to: at(12, 0), assignee: emi.id }).created.value).toBe(0)
    expect(buildReport({ from: at(12, 0), to: at(16, 0) }).created).toEqual({ value: 0, previous: 5 })
  })

  it('schreibt CSV mit BOM und entschärft Formeln', () => {
    db.update('mailboxes', mailbox.id, { name: '=HYPERLINK("x")' })
    const text = reportCsv({ from: at(1, 0), to: at(9, 0) })
    expect(text.startsWith('\ufeffKennzahl;Zeitraum;Zeitraum davor\r\n')).toBe(true)
    expect(text).toContain(`"'=HYPERLINK(""x"")";0`)
  })
})

describe('Zeitplaner', () => {
  it('weckt zurückgestellte Tickets', () => {
    const id = open()
    updateTickets([id], { assignee: emi.id, status: 'pending', snoozedUntil: at(9, 9) }, asActor(emily))
    wakeTickets()
    expect(ticket(id).status).toBe('pending')
    vi.setSystemTime(at(9, 9, 1))
    wakeTickets()
    expect(ticket(id)).toMatchObject({ status: 'open', snoozed_until: null })
    expect(events(id, 'woken')).toBe(1)
    expect(titles(emi)[0]).toBe('Zurückgestelltes Ticket ist wieder da')
  })

  it('räumt auf, ohne Entwürfe und Vorlagen zu beschädigen', async () => {
    const [kept, trashed] = [open(), open({ from: LEA })]
    updateTickets([trashed], { trashed: true }, asActor(emily))
    for (const id of ['entwurf-1', 'vorlage-1', 'verwaist-1']) {
      const hash = await storage.put(new TextEncoder().encode(id))
      db.insert('attachments', { id, name: id, mime: 'text/plain', size: 1, hash, created_at: Date.now() })
    }
    saveDraft(kept, emily.id, { mode: 'reply', html: '<p>x</p>', to: [], cc: [], bcc: [], attachments: ['entwurf-1'] })
    db.insert('macros', { title: 'Bild', html: '<img src="/api/attachments/vorlage-1">', updated_at: Date.now() })
    vi.setSystemTime(Date.now() + 31 * DAY)
    await everyHour()
    expect(getTicket(trashed)).toBeUndefined()
    expect(ticket(kept).id).toBe(kept)
    const left = db.all<{ id: string }>('SELECT id FROM attachments ORDER BY id').map((row) => row.id)
    expect(left).toEqual(['entwurf-1', 'vorlage-1'])
  })

  it('hält die Aufbewahrungsfrist ein und übersteht Fehler einzelner Aufgaben', async () => {
    saveSettings({ retention: { enabled: true, months: 6 } })
    const [old, active] = [open(), open()]
    updateTickets([old], { status: 'solved' }, asActor(emily))
    vi.setSystemTime(Date.now() + 200 * DAY)
    await everyHour()
    expect(getTicket(old)).toBeUndefined()
    expect(ticket(active).status).toBe('new')
    updateTickets([active], { snoozedUntil: Date.now() + HOUR }, asActor(emily))
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    db.exec('ALTER TABLE rules RENAME TO kaputt')
    vi.setSystemTime(Date.now() + HOUR + MINUTE)
    await everyMinute()
    expect(errors).toHaveBeenCalled()
    errors.mockRestore()
    expect(ticket(active).snoozed_until).toBeNull()
  })
})
