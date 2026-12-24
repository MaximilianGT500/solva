import {
  CHANNEL_LABELS,
  PRIORITY_LABELS,
  STATUS_LABELS,
  TYPE_LABELS,
  type Channel,
  type Priority,
  type Status,
  type TicketType,
} from '#shared/domain.ts'
import type { RuleAction, RuleCondition, RuleEvent } from '#shared/rules.ts'
import { count, t } from '#shared/text.ts'
import type { Named, Rule } from '#shared/types.ts'
import { useQuery } from '@tanstack/react-query'
import { cn } from '@/lib/cn.ts'
import { organizationsQuery, useBootstrap } from '@/lib/queries.ts'
import { marked, unmarked, Marked } from '@/lib/rich.tsx'

export type RuleInput = Omit<Rule, 'id' | 'runs' | 'lastRunAt'>
type Value = RuleCondition['value']

export type RuleNames = Record<'user' | 'team' | 'tag' | 'mailbox' | 'organization', (id: Value) => string>

export function useRuleNames(): RuleNames {
  const { users, teams, tags, mailboxes } = useBootstrap()
  const { data: organizations } = useQuery(organizationsQuery())
  const from = (list: Named[] | undefined, missing: string) => (id: Value) =>
    list ? (list.find((entry) => entry.id === Number(id))?.name ?? missing) : '…'
  return {
    user: from(users, t('gelöschte Person')),
    team: from(teams, t('gelöschtes Team')),
    tag: from(tags, t('gelöschtes Tag')),
    mailbox: from(mailboxes, t('entferntes Postfach')),
    organization: from(organizations, t('gelöschte Organisation')),
  }
}

const EVENTS: Record<RuleEvent, string> = {
  'ticket.created': t('Wenn ein neues Ticket kommt'),
  'message.received': t('Wenn ein Kunde antwortet'),
  'message.sent': t('Wenn dein Team antwortet'),
  'ticket.updated': t('Wenn sich ein Ticket ändert'),
  'sla.breached': t('Wenn eine Frist verpasst wird'),
  time: t('Sobald'),
}

const quote = (value: Value) => t('„{text}“', { text: value === '' || value === null ? '…' : String(value) })

function span(value: Value, dative: boolean) {
  const hours = Number(value) || 0
  const days = hours / 24
  const text =
    hours < 24 || !Number.isInteger(days)
      ? count(hours, 'Stunde', 'Stunden')
      : dative
        ? count(days, 'Tag', 'Tagen')
        : count(days, 'Tag', 'Tage')
  return text.replace(' ', '\u00a0')
}

function textPhrase(what: string, { op, value: given }: RuleCondition) {
  const value = quote(given)
  if (op === 'starts') return marked('{what} mit <b>{value}</b> beginnt', { what, value })
  if (op === 'ends') return marked('{what} mit <b>{value}</b> endet', { what, value })
  if (op === 'is') return marked('{what} genau <b>{value}</b> lautet', { what, value })
  return marked(op === 'excludes' ? '{what} <b>{value}</b> nicht enthält' : '{what} <b>{value}</b> enthält', { what, value })
}

function conditionPhrase(condition: RuleCondition, names: RuleNames, it: string): string {
  const { field, op, value } = condition
  const not = op === 'not'
  const least = op === 'over'
  const label = (what: string, text: string) =>
    marked(not ? '{what} nicht <b>{value}</b> ist' : '{what} <b>{value}</b> ist', { what, value: text })
  switch (field) {
    case 'subject':
      return textPhrase(t('der Betreff'), condition)
    case 'body':
      return textPhrase(t('die Nachricht'), condition)
    case 'email':
      return textPhrase(t('die Absenderadresse'), condition)
    case 'status':
      return label(t('der Status'), STATUS_LABELS[value as Status])
    case 'priority':
      return label(t('die Priorität'), PRIORITY_LABELS[value as Priority])
    case 'type':
      if (value === null) return not ? t('ein Typ gesetzt ist') : t('kein Typ gesetzt ist')
      return label(t('der Typ'), TYPE_LABELS[value as TicketType])
    case 'channel':
      return label(t('der Kanal'), CHANNEL_LABELS[value as Channel])
    case 'mailbox':
      if (value === null) return t(not ? '{it} zu einem Postfach gehört' : '{it} zu keinem Postfach gehört', { it })
      return marked(not ? '{it} nicht im Postfach <b>{name}</b> liegt' : '{it} im Postfach <b>{name}</b> liegt', {
        it,
        name: names.mailbox(value),
      })
    case 'assignee':
      if (value === null) return marked(not ? '{it} <b>jemandem</b> zugewiesen ist' : '{it} <b>niemandem</b> zugewiesen ist', { it })
      return marked(not ? '{it} nicht <b>{name}</b> zugewiesen ist' : '{it} <b>{name}</b> zugewiesen ist', { it, name: names.user(value) })
    case 'team':
      if (value === null) return t(not ? '{it} ein Team hat' : '{it} kein Team hat', { it })
      return marked(not ? '{it} nicht beim Team <b>{name}</b> liegt' : '{it} beim Team <b>{name}</b> liegt', {
        it,
        name: names.team(value),
      })
    case 'tag':
      return marked(not ? '{it} das Tag <b>{name}</b> nicht hat' : '{it} das Tag <b>{name}</b> hat', { it, name: names.tag(value) })
    case 'organization':
      if (value === null) return not ? t('der Kunde zu einer Organisation gehört') : t('der Kunde zu keiner Organisation gehört')
      return marked(not ? 'der Kunde nicht zu <b>{name}</b> gehört' : 'der Kunde zu <b>{name}</b> gehört', {
        name: names.organization(value),
      })
    case 'attachments':
      return marked(value ? '{it} <b>Anhänge</b> hat' : '{it} keine Anhänge hat', { it })
    case 'automatic':
      return marked(value ? 'die Mail <b>automatisch</b> verschickt wurde' : 'die Mail nicht <b>automatisch</b> verschickt wurde')
    case 'hoursSinceCreated':
      return marked(least ? '{it} seit mindestens <b>{time}</b> besteht' : '{it} seit höchstens <b>{time}</b> besteht', {
        it,
        time: span(value, true),
      })
    case 'hoursSinceActivity':
      return marked(
        least ? 'die letzte Nachricht mindestens <b>{time}</b> her ist' : 'die letzte Nachricht höchstens <b>{time}</b> her ist',
        { time: span(value, false) },
      )
    case 'hoursSinceSolved':
      return marked(least ? '{it} seit mindestens <b>{time}</b> gelöst ist' : '{it} seit höchstens <b>{time}</b> gelöst ist', {
        it,
        time: span(value, true),
      })
    case 'hoursWaiting':
      return marked(least ? 'der Kunde seit mindestens <b>{time}</b> wartet' : 'der Kunde seit höchstens <b>{time}</b> wartet', {
        time: span(value, true),
      })
  }
}

function actionPhrase({ type, value }: RuleAction, names: RuleNames): string {
  switch (type) {
    case 'status':
      return marked('Status auf <b>{value}</b> setzen', { value: STATUS_LABELS[value as Status] })
    case 'priority':
      return marked('Priorität auf <b>{value}</b> setzen', { value: PRIORITY_LABELS[value as Priority] })
    case 'type':
      return value === null ? t('Typ entfernen') : marked('Typ auf <b>{value}</b> setzen', { value: TYPE_LABELS[value as TicketType] })
    case 'assign':
      return value === null ? t('Zuweisung aufheben') : marked('<b>{name}</b> zuweisen', { name: names.user(value) })
    case 'balance':
      return marked('<b>reihum</b> verteilen')
    case 'team':
      return value === null ? t('Team entfernen') : marked('an Team <b>{name}</b> geben', { name: names.team(value) })
    case 'addTag':
      return marked('Tag <b>{name}</b> hinzufügen', { name: names.tag(value) })
    case 'removeTag':
      return marked('Tag <b>{name}</b> entfernen', { name: names.tag(value) })
    case 'reply':
      return marked('eine <b>Antwort</b> senden')
    case 'note':
      return marked('eine <b>interne Notiz</b> hinzufügen')
    case 'notify':
      return marked('<b>{name}</b> benachrichtigen', {
        name: value === 'admins' ? t('die Verwaltung') : value === 'assignee' ? t('die zuständige Person') : names.user(value),
      })
    case 'spam':
      return marked('als <b>Spam</b> markieren')
    case 'trash':
      return marked('in den <b>Papierkorb</b> legen')
  }
}

function join(list: string[], last: (before: string, next: string) => string, between: (before: string, next: string) => string) {
  return list.reduce((before, next, index) => (index === list.length - 1 ? last : between)(before, next))
}

function describeRule(rule: RuleInput, names: RuleNames) {
  const event = EVENTS[rule.event]
  const it = rule.event === 'ticket.created' || rule.event === 'ticket.updated' ? t('es') : t('das Ticket')
  const conditions = rule.conditions.map((condition) => conditionPhrase(condition, names, it))
  const actions = rule.actions.map((action) => actionPhrase(action, names))
  const when = conditions.length
    ? join(
        conditions,
        (before, next) =>
          rule.match === 'any'
            ? t('{conditions} oder {next}', { conditions: before, next })
            : t('{conditions} und {next}', { conditions: before, next }),
        (before, next) => t('{conditions}, {next}', { conditions: before, next }),
      )
    : ''
  const start = !when ? event : rule.event === 'time' ? `${event} ${when}` : t('{event} und {condition}', { event, condition: when })
  if (!actions.length) return `${start} …`
  const then = join(
    actions,
    (before, next) => t('{actions} und {next}', { actions: before, next }),
    (before, next) => `${before}, ${next}`,
  )
  return `${start}, ${then}.`
}

export function ruleTitle(rule: RuleInput, names: RuleNames) {
  const text = rule.actions[0] ? unmarked(actionPhrase(rule.actions[0], names)) : ''
  return text && text[0]!.toUpperCase() + text.slice(1)
}

export const RuleSentence = ({ rule, names, className }: { rule: RuleInput; names: RuleNames; className?: string }) => (
  <p className={cn('text-pretty text-dim', className)}>
    <Marked text={describeRule(rule, names)} />
  </p>
)
