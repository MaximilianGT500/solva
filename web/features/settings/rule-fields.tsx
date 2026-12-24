import {
  CHANNEL_LABELS,
  CHANNELS,
  PRIORITIES,
  PRIORITY_LABELS,
  STATUS_LABELS,
  STATUSES,
  TICKET_TYPES,
  TYPE_LABELS,
} from '#shared/domain.ts'
import { ruleAction, ruleField, RULE_ACTIONS, type RuleAction, type RuleActionKind, type RuleCondition } from '#shared/rules.ts'
import { t } from '#shared/text.ts'
import { useQuery } from '@tanstack/react-query'
import { Inbox, Users, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { RichEditor } from '@/components/editor/rich-editor.tsx'
import { PriorityIcon, StatusIcon, TagDot } from '@/components/status.tsx'
import { IconButton } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/field.tsx'
import { Avatar } from '@/components/ui/misc.tsx'
import { Select, type Option } from '@/components/ui/select.tsx'
import { byName } from '@/lib/format.ts'
import { organizationsQuery, useBootstrap } from '@/lib/queries.ts'
import { FIELD_OPTIONS, newAction, newCondition, NOTIFY_ADMINS, NOTIFY_ASSIGNEE, opOptions } from './rule-data.tsx'

type Value = RuleCondition['value']

interface ValueProps {
  kind: RuleActionKind
  value: Value
  onChange: (value: Value) => void
  label: string
  invalid?: boolean
}

const person = (user: { id: number; name: string }): Option<number> => ({
  value: user.id,
  label: user.name,
  icon: <Avatar name={user.name} size="xs" />,
})

function useOptions(kind: RuleActionKind): Option<string | number | null>[] {
  const { users, teams, tags, mailboxes } = useBootstrap()
  const { data: organizations = [] } = useQuery({ ...organizationsQuery(), enabled: kind === 'organization' })
  const members = users
    .filter((user) => !user.disabled && !user.pending)
    .toSorted(byName)
    .map(person)
  switch (kind) {
    case 'status':
      return STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status], icon: <StatusIcon status={status} /> }))
    case 'priority':
      return PRIORITIES.map((priority) => ({
        value: priority,
        label: PRIORITY_LABELS[priority],
        icon: <PriorityIcon priority={priority} />,
      }))
    case 'type':
      return [...TICKET_TYPES.map((type) => ({ value: type, label: TYPE_LABELS[type] })), { value: null, label: t('Kein Typ') }]
    case 'channel':
      return CHANNELS.map((channel) => ({ value: channel, label: CHANNEL_LABELS[channel] }))
    case 'user':
      return [{ value: null, label: t('Niemand') }, ...members]
    case 'team':
      return [
        { value: null, label: t('Kein Team') },
        ...teams.map((team) => ({ value: team.id, label: team.name, icon: <Users className="size-4 text-dim" /> })),
      ]
    case 'tag':
      return tags.map((tag) => ({ value: tag.id, label: tag.name, icon: <TagDot color={tag.color} className="mx-1" /> }))
    case 'mailbox':
      return mailboxes.map((mailbox) => ({ value: mailbox.id, label: mailbox.name, icon: <Inbox className="size-4 text-dim" /> }))
    case 'organization':
      return [{ value: null, label: t('Keine Organisation') }, ...organizations.map((entry) => ({ value: entry.id, label: entry.name }))]
    case 'notify':
      return [{ value: NOTIFY_ASSIGNEE, label: t('Zuständige Person') }, { value: NOTIFY_ADMINS, label: t('Verwaltung') }, ...members]
    default:
      return []
  }
}

function HoursInput({ value, onChange, label, invalid }: Omit<ValueProps, 'kind'>) {
  const hours = Number(value) || 0
  const [unit, setUnit] = useState<1 | 24>(hours >= 24 && hours % 24 === 0 ? 24 : 1)
  const [text, setText] = useState(hours ? String(hours / unit).replace('.', ',') : '')
  const update = (next: string, factor: 1 | 24) => {
    setText(next)
    setUnit(factor)
    const amount = Number(next.replace(',', '.'))
    onChange(Number.isFinite(amount) && amount > 0 ? amount * factor : 0)
  }
  return (
    <span className="flex min-w-0 flex-1 gap-2">
      <Input
        inputMode="decimal"
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={text}
        onChange={(event) => update(event.target.value, unit)}
        className="w-20 min-w-0 tabular-nums"
      />
      <Select
        label={t('Einheit')}
        value={unit}
        onChange={(next) => update(text, next)}
        options={[
          { value: 1, label: t('Stunden') },
          { value: 24, label: t('Tage') },
        ]}
        className="min-w-0"
      />
    </span>
  )
}

function ValueInput({ kind, value, onChange, label, invalid }: ValueProps) {
  const options = useOptions(kind)
  if (kind === 'none' || kind === 'html') return null
  if (kind === 'hours') return <HoursInput value={value} onChange={onChange} label={label} invalid={invalid} />
  if (kind === 'text') {
    return (
      <Input
        value={String(value ?? '')}
        maxLength={500}
        aria-label={label}
        aria-invalid={invalid || undefined}
        placeholder={t('Text')}
        onChange={(event) => onChange(event.target.value)}
      />
    )
  }
  if (kind === 'bool') {
    return (
      <Select
        label={label}
        value={value ? 'yes' : 'no'}
        onChange={(next) => onChange(next === 'yes')}
        options={[
          { value: 'yes', label: t('Ja') },
          { value: 'no', label: t('Nein') },
        ]}
      />
    )
  }
  const known = options.some((option) => option.value === value)
  return (
    <Select
      label={label}
      value={value as string | number | null}
      onChange={onChange}
      options={known || value === null ? options : [...options, { value: value as number, label: t('Gelöscht'), disabled: true }]}
      placeholder={options.length ? t('Auswählen') : t('Noch nichts angelegt')}
    />
  )
}

const Remove = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <IconButton label={label} size="lg" onClick={onClick} className="max-sm:order-2">
    <X />
  </IconButton>
)

const Problem = ({ children }: { children?: ReactNode }) =>
  children ? (
    <p role="alert" className="col-span-full text-xs text-red">
      {children}
    </p>
  ) : null

interface ConditionRowProps {
  condition: RuleCondition
  onChange: (condition: RuleCondition) => void
  onRemove: () => void
  error?: string | undefined
}

export function ConditionRow({ condition, onChange, onRemove, error }: ConditionRowProps) {
  const data = useBootstrap()
  const { kind, label } = ruleField(condition.field)!
  const ops = opOptions(condition.field)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-2 sm:grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)_2.5rem]">
      <Select
        label={t('Eigenschaft')}
        value={condition.field}
        onChange={(field) => onChange(newCondition(field, data))}
        options={FIELD_OPTIONS}
      />
      <div className="flex min-w-0 gap-2 max-sm:order-3 max-sm:col-span-2">
        {ops.length > 1 && (
          <Select
            label={t('Vergleich')}
            value={condition.op}
            onChange={(op) => onChange({ ...condition, op })}
            options={ops}
            className="w-36 shrink-0 max-sm:w-32"
          />
        )}
        <ValueInput
          key={kind}
          kind={kind}
          label={t('Wert für {label}', { label })}
          value={condition.value}
          onChange={(value) => onChange({ ...condition, value })}
          invalid={Boolean(error)}
        />
      </div>
      <Remove label={t('Bedingung entfernen')} onClick={onRemove} />
      <Problem>{error}</Problem>
    </div>
  )
}

const ACTION_OPTIONS = RULE_ACTIONS.map((action) => ({ value: action.id, label: action.label }))

interface ActionRowProps {
  action: RuleAction
  onChange: (action: RuleAction) => void
  onRemove: () => void
  error?: string | undefined
}

export function ActionRow({ action, onChange, onRemove, error }: ActionRowProps) {
  const data = useBootstrap()
  const { kind, label } = ruleAction(action.type)!
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_2.5rem] items-center gap-2 sm:grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)_2.5rem]">
      <Select label={t('Aktion')} value={action.type} onChange={(type) => onChange(newAction(type, data))} options={ACTION_OPTIONS} />
      <div className="flex min-w-0 max-sm:order-3 max-sm:col-span-2 max-sm:empty:hidden">
        <ValueInput
          key={kind}
          kind={kind}
          label={t('Wert für {label}', { label })}
          value={action.value}
          onChange={(value) => onChange({ ...action, value: value as RuleAction['value'] })}
          invalid={Boolean(error)}
        />
      </div>
      <Remove label={t('Aktion entfernen')} onClick={onRemove} />
      {kind === 'html' && (
        <div className="col-span-full max-sm:order-4">
          <RichEditor
            framed
            placeholders
            toolbar="compact"
            tone={action.type === 'note' ? 'note' : 'default'}
            label={action.type === 'note' ? t('Interne Notiz') : t('Antwort an den Kunden')}
            placeholder={action.type === 'note' ? t('Was dein Team wissen soll') : t('Guten Tag …')}
            minHeight={120}
            maxHeight={320}
            value={String(action.value ?? '')}
            onChange={(value) => onChange({ ...action, value })}
          />
        </div>
      )}
      <Problem>{error}</Problem>
    </div>
  )
}
