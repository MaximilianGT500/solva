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
import { t } from '#shared/text.ts'
import type { Bootstrap, Me } from '#shared/types.ts'
import { ListFilter, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { PriorityIcon, StatusIcon, TagDot } from '@/components/status.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar } from '@/components/ui/misc.tsx'
import { Picker, type PickerItem } from '@/components/ui/picker.tsx'
import { byName } from '@/lib/format.ts'
import { useBootstrap, useMe } from '@/lib/queries.ts'
import { FILTER_KEYS, type TicketSearch } from '@/lib/ticket-search.ts'

export type FilterKey = (typeof FILTER_KEYS)[number]

interface FieldConfig {
  label: string
  items: (data: Bootstrap, me: Me) => PickerItem<string>[]
}

const fields: Record<FilterKey, FieldConfig> = {
  status: {
    label: t('Status'),
    items: () => STATUSES.map((value) => ({ value, label: STATUS_LABELS[value], icon: <StatusIcon status={value} /> })),
  },
  priority: {
    label: t('Priorität'),
    items: () => PRIORITIES.map((value) => ({ value, label: PRIORITY_LABELS[value], icon: <PriorityIcon priority={value} /> })),
  },
  assignee: {
    label: t('Zugewiesen'),
    items: ({ users }, me) => [
      { value: 'me', label: t('Mir') },
      { value: 'none', label: t('Niemand') },
      ...users
        .filter((user) => user.id !== me.id && !user.pending)
        .toSorted(byName)
        .map((user) => ({ value: String(user.id), label: user.name, icon: <Avatar name={user.name} size="xs" /> })),
    ],
  },
  team: {
    label: t('Team'),
    items: ({ teams }) => [
      ...teams.map((team) => ({ value: String(team.id), label: team.name })),
      { value: 'none', label: t('Kein Team') },
    ],
  },
  tag: {
    label: t('Tag'),
    items: ({ tags }) => tags.map((tag) => ({ value: String(tag.id), label: tag.name, icon: <TagDot color={tag.color} /> })),
  },
  mailbox: {
    label: t('Postfach'),
    items: ({ mailboxes }) => mailboxes.map((mailbox) => ({ value: String(mailbox.id), label: mailbox.name, hint: mailbox.email })),
  },
  type: { label: t('Typ'), items: () => TICKET_TYPES.map((value) => ({ value, label: TYPE_LABELS[value] })) },
  channel: { label: t('Kanal'), items: () => CHANNELS.map((value) => ({ value, label: CHANNEL_LABELS[value] })) },
  sla: {
    label: t('Frist'),
    items: () => [
      { value: 'breached', label: t('Verpasst') },
      { value: 'soon', label: t('Läuft bald ab') },
    ],
  },
  unread: { label: t('Ungelesen'), items: () => [{ value: '1', label: t('Nur ungelesene') }] },
}

const single: FilterKey[] = ['sla', 'unread']

interface FilterProps {
  params: TicketSearch
  onChange: (key: FilterKey, value: string | undefined) => void
  onOpen: (key: FilterKey) => void
}

export function FilterButton({ params, onChange, onOpen }: FilterProps) {
  const active = FILTER_KEYS.filter((key) => params[key]).length
  return (
    <Menu
      align="end"
      trigger={
        <Button size="md" variant="secondary" icon={<ListFilter />} aria-label={t('Filter')}>
          <span className="max-sm:sr-only">{t('Filter')}</span>
          {active > 0 && <span className="text-dim tabular-nums">{active}</span>}
        </Button>
      }
      items={FILTER_KEYS.map((key) => ({
        label: fields[key].label,
        checked: Boolean(params[key]),
        onSelect: () => (key === 'unread' ? onChange(key, params.unread ? undefined : '1') : setTimeout(() => onOpen(key), 0)),
      }))}
    />
  )
}

interface FilterBarProps extends FilterProps {
  opened: FilterKey | null
  onClose: () => void
  onReset: () => void
  children?: ReactNode
}

export function FilterBar({ params, onChange, onOpen, opened, onClose, onReset, children }: FilterBarProps) {
  const data = useBootstrap()
  const me = useMe()
  const shown = FILTER_KEYS.filter((key) => params[key] || key === opened)
  if (!shown.length) return null
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-1.5 border-b px-3 py-1.5 sm:px-4">
      {shown.map((key) => {
        const items = fields[key].items(data, me)
        const value = params[key]?.split(',') ?? []
        const names = value.map((entry) => items.find((item) => item.value === entry)?.label ?? t('Unbekannt'))
        const trigger = (
          <button
            type="button"
            className="flex h-full min-w-0 items-center gap-1 rounded-l-md px-2 hover:bg-hover data-popup-open:bg-active"
          >
            <span className="text-dim">{fields[key].label}</span>
            {key !== 'unread' && (
              <span className="max-w-48 truncate text-fg">
                {names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ') || '…'}
              </span>
            )}
          </button>
        )
        const shared = {
          items,
          trigger,
          placeholder: t('{name} filtern', { name: fields[key].label }),
          open: opened === key,
          onOpenChange: (open: boolean) => (open ? onOpen(key) : onClose()),
        }
        return (
          <span key={key} className="inline-flex h-7 max-w-full items-stretch rounded-md border border-line-strong text-xs touch:h-10">
            {single.includes(key) ? (
              <Picker {...shared} value={value[0]} onChange={(next) => onChange(key, next)} />
            ) : (
              <Picker {...shared} multiple value={value} onChange={(next) => onChange(key, next.join(',') || undefined)} />
            )}
            <button
              type="button"
              aria-label={t('Filter {label} entfernen', { label: fields[key].label })}
              onClick={() => {
                onClose()
                onChange(key, undefined)
              }}
              className="flex w-7 items-center justify-center rounded-r-md border-l text-faint hover:bg-hover hover:text-fg touch:w-10"
            >
              <X className="size-3.5" />
            </button>
          </span>
        )
      })}
      <Button size="sm" variant="ghost" onClick={onReset}>
        {t('Zurücksetzen')}
      </Button>
      {children && <span className="ml-auto flex items-center gap-1.5">{children}</span>}
    </div>
  )
}
