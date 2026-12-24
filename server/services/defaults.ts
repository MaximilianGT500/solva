import type { TagColor } from '../../shared/domain.ts'
import { t } from '../../shared/text.ts'
import type { MacroActions, SlaPolicy } from '../../shared/types.ts'
import { db } from '../db/index.ts'
import { saveRule, type RuleInput } from './rules.ts'
import { savePolicy } from './sla.ts'

const greeting = () => t('<p>Guten Tag {{kunde.name}},</p>')
const closing = () => t('<p>Mit freundlichen Grüßen<br>{{agent.name}}</p>')
const letter = (...paragraphs: string[]) => [greeting(), ...paragraphs.map((text) => `<p>${text}</p>`), closing()].join('')

const macros = (): { title: string; html: string; actions: MacroActions }[] => [
  {
    title: t('Eingang bestätigen'),
    html: letter(
      t('vielen Dank für Ihre Nachricht. Ich kümmere mich um Ihr Anliegen und melde mich, sobald ich mehr weiß.'),
      t('Ihre Anfrage hat die Nummer {{ticket.nummer}}.'),
    ),
    actions: { assign: 'me', status: 'open' },
  },
  {
    title: t('Rückfrage stellen'),
    html: letter(
      t('vielen Dank für Ihre Nachricht. Damit ich Ihnen weiterhelfen kann, brauche ich noch ein paar Angaben:'),
      t('Seit wann tritt das Problem auf? Was haben Sie zuletzt geändert? Gibt es eine Fehlermeldung?'),
      t('Ein Bildschirmfoto hilft mir meistens sehr. Antworten Sie einfach auf diese E-Mail.'),
    ),
    actions: { assign: 'me', status: 'pending' },
  },
  {
    title: t('Weitergegeben, Antwort folgt'),
    html: letter(
      t('ich habe Ihr Anliegen an die zuständigen Kolleginnen und Kollegen weitergegeben.'),
      t('Sie müssen nichts weiter tun. Ich melde mich, sobald ich eine Rückmeldung habe.'),
    ),
    actions: { status: 'hold' },
  },
  {
    title: t('Gelöst melden'),
    html: letter(
      t('Ihr Anliegen „{{ticket.betreff}}“ ist erledigt.'),
      t('Sollte noch etwas offen sein, antworten Sie einfach auf diese E-Mail. Ihre Anfrage wird dann automatisch wieder geöffnet.'),
    ),
    actions: { status: 'solved' },
  },
  {
    title: t('Keine Rückmeldung erhalten'),
    html: letter(
      t(
        'auf meine letzte Nachricht habe ich nichts mehr von Ihnen gehört. Ich gehe davon aus, dass sich Ihr Anliegen erledigt hat, und schließe die Anfrage.',
      ),
      t('Falls Sie doch noch Hilfe brauchen, antworten Sie einfach auf diese E-Mail.'),
    ),
    actions: { status: 'solved' },
  },
]

const rules = (): RuleInput[] => [
  {
    name: t('Dringende Anfragen priorisieren'),
    enabled: true,
    event: 'ticket.created',
    match: 'all',
    conditions: [{ field: 'subject', op: 'contains', value: t('dringend') }],
    actions: [{ type: 'priority', value: 'urgent' }],
  },
  {
    name: t('Gelöste Tickets nach 7 Tagen schließen'),
    enabled: true,
    event: 'time',
    match: 'all',
    conditions: [
      { field: 'status', op: 'is', value: 'solved' },
      { field: 'hoursSinceSolved', op: 'over', value: 168 },
    ],
    actions: [{ type: 'status', value: 'closed' }],
  },
  {
    name: t('Nach 3 Tagen ohne Antwort erinnern'),
    enabled: false,
    event: 'time',
    match: 'all',
    conditions: [
      { field: 'status', op: 'is', value: 'pending' },
      { field: 'hoursSinceActivity', op: 'over', value: 72 },
    ],
    actions: [
      {
        type: 'reply',
        value: letter(
          t('zu Ihrer Anfrage „{{ticket.betreff}}“ warten wir noch auf eine Antwort von Ihnen.'),
          t('Brauchen Sie weiter unsere Hilfe? Dann antworten Sie einfach auf diese E-Mail.'),
        ),
      },
    ],
  },
]

const HOUR = 60
const WORKDAY = 8 * HOUR
const TARGETS: SlaPolicy['targets'] = {
  urgent: { reply: HOUR, next: HOUR, solve: WORKDAY },
  high: { reply: 4 * HOUR, next: 4 * HOUR, solve: 2 * WORKDAY },
  normal: { reply: WORKDAY, next: WORKDAY, solve: 5 * WORKDAY },
  low: { reply: 2 * WORKDAY, next: 2 * WORKDAY, solve: null },
}

const tags = (): [string, TagColor][] => [
  [t('Rechnung'), 'amber'],
  [t('Technik'), 'blue'],
  [t('Bestellung'), 'teal'],
  [t('Rückgabe'), 'pink'],
  [t('Feedback'), 'green'],
]

export function installDefaults(ownerId: number): void {
  db.tx(() => {
    const updatedAt = Date.now()
    for (const macro of macros()) db.insert('macros', { ...macro, user_id: ownerId, shared: true, updated_at: updatedAt })
    for (const rule of rules()) saveRule(null, rule)
    savePolicy(null, { name: t('Standard'), enabled: true, mailboxIds: [], organizationIds: [], targets: TARGETS })
    for (const [name, color] of tags()) db.insert('tags', { name, color })
  })
}
