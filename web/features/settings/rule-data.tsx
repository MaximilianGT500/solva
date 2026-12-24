import type { Priority, Status } from '#shared/domain.ts'
import { ruleAction, ruleField, RULE_FIELDS, RULE_OPS, type RuleAction, type RuleActionKind, type RuleCondition } from '#shared/rules.ts'
import { t } from '#shared/text.ts'
import type { Bootstrap, Rule } from '#shared/types.ts'
import { queryOptions } from '@tanstack/react-query'
import { AlarmClock, Bot, Shuffle, Siren } from 'lucide-react'
import type { ReactNode } from 'react'
import { api } from '@/lib/api.ts'
import type { RuleInput } from './rule-text.tsx'
import { isBlank } from './tool-shared.tsx'

export const rulesQuery = queryOptions({ queryKey: ['rules'], queryFn: () => api.get<Rule[]>('/rules') })

export const blankRule: RuleInput = { name: '', enabled: true, event: 'ticket.created', match: 'all', conditions: [], actions: [] }

const REMINDER = t(
  '<p>Guten Tag {{kunde.name}},</p><p>zu Ihrer Anfrage „{{ticket.betreff}}“ warten wir noch auf eine Antwort von Ihnen.</p><p>Brauchen Sie weiter unsere Hilfe? Dann antworten Sie einfach auf diese E-Mail.</p><p>Freundliche Grüße<br>{{postfach.name}}</p>',
)

export const TEMPLATES: { title: string; hint: string; icon: ReactNode; rule: RuleInput }[] = [
  {
    title: t('Dringendes nach oben'),
    hint: t('Steht „dringend“ im Betreff, wird das Ticket auch so eingestuft.'),
    icon: <Siren />,
    rule: {
      ...blankRule,
      name: t('Dringendes nach oben'),
      conditions: [{ field: 'subject', op: 'contains', value: 'dringend' }],
      actions: [{ type: 'priority', value: 'urgent' satisfies Priority }],
    },
  },
  {
    title: t('Reihum verteilen'),
    hint: t('Neue Tickets gehen gleichmäßig an alle, die gerade da sind.'),
    icon: <Shuffle />,
    rule: {
      ...blankRule,
      name: t('Reihum verteilen'),
      conditions: [{ field: 'assignee', op: 'is', value: null }],
      actions: [{ type: 'balance', value: null }],
    },
  },
  {
    title: t('Freundlich erinnern'),
    hint: t('Meldet sich ein Kunde 3 Tage nicht, fragt Solva einmal nach.'),
    icon: <AlarmClock />,
    rule: {
      ...blankRule,
      name: t('Freundlich erinnern'),
      event: 'time',
      conditions: [
        { field: 'status', op: 'is', value: 'pending' satisfies Status },
        { field: 'hoursSinceActivity', op: 'over', value: 72 },
      ],
      actions: [{ type: 'reply', value: REMINDER }],
    },
  },
  {
    title: t('Automatisches aussortieren'),
    hint: t('Systemmeldungen und Bestätigungen landen gleich unter Gelöst.'),
    icon: <Bot />,
    rule: {
      ...blankRule,
      name: t('Automatisches aussortieren'),
      conditions: [{ field: 'automatic', op: 'is', value: true }],
      actions: [{ type: 'status', value: 'solved' satisfies Status }],
    },
  },
]

const CLOCK_LABELS: Partial<Record<RuleCondition['field'], string>> = {
  hoursSinceCreated: t('Alter des Tickets'),
  hoursSinceActivity: t('Ohne neue Nachricht'),
  hoursSinceSolved: t('Gelöst seit'),
  hoursWaiting: t('Kunde wartet seit'),
}

export const FIELD_OPTIONS = RULE_FIELDS.map((field) => ({ value: field.id, label: CLOCK_LABELS[field.id] ?? field.label }))

export const NOTIFY_ASSIGNEE = 'assignee'
export const NOTIFY_ADMINS = 'admins'

function firstValue(kind: RuleActionKind, { tags, mailboxes }: Bootstrap): RuleCondition['value'] {
  switch (kind) {
    case 'status':
      return 'open'
    case 'priority':
      return 'high'
    case 'type':
      return 'question'
    case 'channel':
      return 'email'
    case 'tag':
      return tags[0]?.id ?? null
    case 'mailbox':
      return mailboxes[0]?.id ?? null
    case 'text':
    case 'html':
      return ''
    case 'hours':
      return 24
    case 'bool':
      return true
    case 'notify':
      return NOTIFY_ASSIGNEE
    default:
      return null
  }
}

export const newCondition = (field: RuleCondition['field'], data: Bootstrap): RuleCondition => {
  const { ops, kind } = ruleField(field)!
  return { field, op: ops[0]!, value: firstValue(kind, data) }
}

export const newAction = (type: RuleAction['type'], data: Bootstrap): RuleAction => ({
  type,
  value: firstValue(ruleAction(type)!.kind, data) as RuleAction['value'],
})

export const opOptions = (field: RuleCondition['field']) => ruleField(field)!.ops.map((op) => ({ value: op, label: RULE_OPS[op] }))

const NEEDS_CHOICE = new Set<RuleActionKind>(['tag'])

function isComplete(kind: RuleActionKind, value: RuleCondition['value']) {
  if (kind === 'text') return String(value ?? '').trim() !== ''
  if (kind === 'html') return !isBlank(String(value ?? ''))
  if (kind === 'hours') return Number(value) > 0
  return !NEEDS_CHOICE.has(kind) || value !== null
}

export const conditionReady = ({ field, value }: RuleCondition) => isComplete(ruleField(field)!.kind, value)
export const actionReady = ({ type, value }: RuleAction) => isComplete(ruleAction(type)!.kind, value)

const RISKS: Partial<Record<RuleAction['type'], string>> = {
  reply: t('Ohne Bedingung bekommt jeder Kunde diese Antwort.'),
  trash: t('Ohne Bedingung landet jedes Ticket im Papierkorb.'),
  spam: t('Ohne Bedingung gilt jedes Ticket als Spam.'),
}

export const riskOf = (rule: RuleInput) =>
  rule.conditions.length ? undefined : rule.actions.map((action) => RISKS[action.type]).find((risk) => risk !== undefined)
