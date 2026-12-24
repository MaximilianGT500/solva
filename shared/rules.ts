import { labels, translated } from './text.ts'

export const RULE_EVENTS = translated(
  [
    { id: 'ticket.created', label: 'Neues Ticket', hint: 'Sobald ein Ticket entsteht' },
    { id: 'message.received', label: 'Antwort vom Kunden', hint: 'Bei jeder weiteren Nachricht' },
    { id: 'message.sent', label: 'Antwort vom Team', hint: 'Sobald eine Antwort verschickt wird' },
    { id: 'ticket.updated', label: 'Ticket geändert', hint: 'Status, Priorität oder Zuweisung' },
    { id: 'sla.breached', label: 'Frist verpasst', hint: 'Wenn eine SLA-Frist abläuft' },
    { id: 'time', label: 'Zeitgesteuert', hint: 'Wird jede Minute geprüft' },
  ] as const,
  'label',
  'hint',
)

export type RuleEvent = (typeof RULE_EVENTS)[number]['id']

export const RULE_OPS = labels({
  is: 'ist',
  not: 'ist nicht',
  contains: 'enthält',
  excludes: 'enthält nicht',
  starts: 'beginnt mit',
  ends: 'endet mit',
  over: 'mindestens',
  under: 'höchstens',
})

export type RuleOp = keyof typeof RULE_OPS

type RuleValueKind =
  'status' | 'priority' | 'type' | 'channel' | 'user' | 'team' | 'tag' | 'mailbox' | 'organization' | 'text' | 'hours' | 'bool'

interface RuleField {
  id: string
  label: string
  kind: RuleValueKind
  ops: RuleOp[]
}

const PICK: RuleOp[] = ['is', 'not']
const TEXT: RuleOp[] = ['contains', 'excludes', 'is', 'starts', 'ends']
const HOURS: RuleOp[] = ['over', 'under']

export const RULE_FIELDS = translated(
  [
    { id: 'subject', label: 'Betreff', kind: 'text', ops: TEXT },
    { id: 'body', label: 'Nachricht', kind: 'text', ops: ['contains', 'excludes'] },
    { id: 'email', label: 'Absenderadresse', kind: 'text', ops: TEXT },
    { id: 'status', label: 'Status', kind: 'status', ops: PICK },
    { id: 'priority', label: 'Priorität', kind: 'priority', ops: PICK },
    { id: 'type', label: 'Typ', kind: 'type', ops: PICK },
    { id: 'channel', label: 'Kanal', kind: 'channel', ops: PICK },
    { id: 'mailbox', label: 'Postfach', kind: 'mailbox', ops: PICK },
    { id: 'assignee', label: 'Zugewiesen an', kind: 'user', ops: PICK },
    { id: 'team', label: 'Team', kind: 'team', ops: PICK },
    { id: 'tag', label: 'Tag', kind: 'tag', ops: PICK },
    { id: 'organization', label: 'Organisation', kind: 'organization', ops: PICK },
    { id: 'attachments', label: 'Hat Anhänge', kind: 'bool', ops: ['is'] },
    { id: 'automatic', label: 'Automatische Mail', kind: 'bool', ops: ['is'] },
    { id: 'hoursSinceCreated', label: 'Stunden seit Erstellung', kind: 'hours', ops: HOURS },
    { id: 'hoursSinceActivity', label: 'Stunden seit letzter Nachricht', kind: 'hours', ops: HOURS },
    { id: 'hoursSinceSolved', label: 'Stunden seit Lösung', kind: 'hours', ops: HOURS },
    { id: 'hoursWaiting', label: 'Wartezeit des Kunden in Stunden', kind: 'hours', ops: HOURS },
  ] as const satisfies readonly RuleField[],
  'label',
)

export type RuleFieldId = (typeof RULE_FIELDS)[number]['id']

export type RuleActionKind = RuleValueKind | 'html' | 'notify' | 'none'

interface RuleActionMeta {
  id: string
  label: string
  kind: RuleActionKind
}

export const RULE_ACTIONS = translated(
  [
    { id: 'status', label: 'Status setzen', kind: 'status' },
    { id: 'priority', label: 'Priorität setzen', kind: 'priority' },
    { id: 'type', label: 'Typ setzen', kind: 'type' },
    { id: 'assign', label: 'Zuweisen an', kind: 'user' },
    { id: 'balance', label: 'Reihum verteilen', kind: 'none' },
    { id: 'team', label: 'Team setzen', kind: 'team' },
    { id: 'addTag', label: 'Tag hinzufügen', kind: 'tag' },
    { id: 'removeTag', label: 'Tag entfernen', kind: 'tag' },
    { id: 'reply', label: 'Antwort senden', kind: 'html' },
    { id: 'note', label: 'Interne Notiz hinzufügen', kind: 'html' },
    { id: 'notify', label: 'Benachrichtigen', kind: 'notify' },
    { id: 'spam', label: 'Als Spam markieren', kind: 'none' },
    { id: 'trash', label: 'In den Papierkorb legen', kind: 'none' },
  ] as const satisfies readonly RuleActionMeta[],
  'label',
)

export type RuleActionId = (typeof RULE_ACTIONS)[number]['id']

export interface RuleCondition {
  field: RuleFieldId
  op: RuleOp
  value: string | number | boolean | null
}

export interface RuleAction {
  type: RuleActionId
  value: string | number | null
}

export const ruleField = (id: string) => RULE_FIELDS.find((field) => field.id === id)
export const ruleAction = (id: string) => RULE_ACTIONS.find((action) => action.id === id)
