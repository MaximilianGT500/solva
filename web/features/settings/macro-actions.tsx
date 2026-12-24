import { PRIORITY_LABELS, STATUS_LABELS, TYPE_LABELS } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import type { MacroActions } from '#shared/types.ts'
import { Plus, UserRound, X } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'
import { PriorityPicker, StatusPicker, TagPicker, TypePicker } from '@/components/pickers.tsx'
import { PriorityIcon, StatusIcon, TagDot } from '@/components/status.tsx'
import { Avatar } from '@/components/ui/misc.tsx'
import { Picker, type PickerItem } from '@/components/ui/picker.tsx'
import { cn } from '@/lib/cn.ts'
import { byName } from '@/lib/format.ts'
import { useBootstrap } from '@/lib/queries.ts'

interface SlotProps {
  name: string
  icon?: ReactNode
  text?: string | undefined
  onClear: () => void
  picker: (trigger: ReactElement) => ReactNode
}

function Slot({ name, icon, text, onClear, picker }: SlotProps) {
  const filled = text !== undefined
  return (
    <span
      className={cn(
        'inline-flex h-7.5 max-w-full items-center rounded-full border border-line-strong text-xs touch:h-10',
        !filled && 'border-dashed',
      )}
    >
      {picker(
        <button
          type="button"
          aria-label={filled ? t('{name} ändern, jetzt {text}', { name, text }) : t('{name} festlegen', { name })}
          className={cn(
            'inline-flex h-full min-w-0 items-center gap-1.5 rounded-full px-3 whitespace-nowrap transition-colors duration-100 hover:bg-hover hover:text-fg data-popup-open:bg-active [&_svg]:size-3.5',
            filled ? 'pr-1.5 text-fg' : 'text-dim',
          )}
        >
          {filled ? icon : <Plus />}
          <span className="truncate">{text ?? name}</span>
        </button>,
      )}
      {filled && (
        <button
          type="button"
          aria-label={t('{name} weglassen', { name })}
          onClick={onClear}
          className="mr-1 flex size-5 shrink-0 items-center justify-center rounded-full text-faint hover:bg-active hover:text-fg touch:size-8"
        >
          <X className="size-3" />
        </button>
      )}
    </span>
  )
}

const without = (actions: MacroActions, key: keyof MacroActions): MacroActions => {
  const { [key]: _dropped, ...rest } = actions
  return rest
}

export function MacroActionSlots({ value, onChange }: { value: MacroActions; onChange: (value: MacroActions) => void }) {
  const { users, tags } = useBootstrap()
  const set = (patch: MacroActions) => onChange({ ...value, ...patch })
  const clear = (key: keyof MacroActions) => () => onChange(without(value, key))
  const person = users.find((user) => user.id === value.assign)
  const chosen = tags.filter((tag) => value.addTags?.includes(tag.id))
  const people: PickerItem<number | 'me'>[] = [
    { value: 'me', label: t('Mir'), hint: t('wer ihn einsetzt'), icon: <UserRound className="size-4 text-dim" /> },
    ...users
      .filter((user) => !user.disabled && !user.pending)
      .toSorted(byName)
      .map((user) => ({ value: user.id, label: user.name, icon: <Avatar name={user.name} size="xs" /> })),
  ]
  return (
    <div className="flex flex-wrap gap-2">
      <Slot
        name={t('Status')}
        icon={value.status && <StatusIcon status={value.status} />}
        text={value.status && STATUS_LABELS[value.status]}
        onClear={clear('status')}
        picker={(trigger) => (
          <StatusPicker without={['new']} value={value.status} onChange={(status) => set({ status })} trigger={trigger} />
        )}
      />
      <Slot
        name={t('Priorität')}
        icon={value.priority && <PriorityIcon priority={value.priority} />}
        text={value.priority && PRIORITY_LABELS[value.priority]}
        onClear={clear('priority')}
        picker={(trigger) => <PriorityPicker value={value.priority} onChange={(priority) => set({ priority })} trigger={trigger} />}
      />
      <Slot
        name={t('Typ')}
        text={value.type && TYPE_LABELS[value.type]}
        onClear={clear('type')}
        picker={(trigger) => (
          <TypePicker
            value={value.type}
            onChange={(type) => onChange(type ? { ...value, type } : without(value, 'type'))}
            trigger={trigger}
          />
        )}
      />
      <Slot
        name={t('Zuweisen')}
        icon={person ? <Avatar name={person.name} size="xs" className="-ml-1.5" /> : <UserRound />}
        text={
          value.assign === undefined
            ? undefined
            : value.assign === 'me'
              ? t('Mir zuweisen')
              : t('An {name}', { name: person?.name ?? t('gelöschte Person') })
        }
        onClear={clear('assign')}
        picker={(trigger) => (
          <Picker
            items={people}
            value={value.assign}
            onChange={(assign) => set({ assign })}
            placeholder={t('Zuweisen an …')}
            trigger={trigger}
          />
        )}
      />
      <Slot
        name={t('Tags')}
        icon={
          <span className="flex -space-x-0.5">
            {chosen.slice(0, 3).map((tag) => (
              <TagDot key={tag.id} color={tag.color} />
            ))}
          </span>
        }
        text={chosen.length ? chosen.map((tag) => tag.name).join(', ') : undefined}
        onClear={clear('addTags')}
        picker={(trigger) => (
          <TagPicker
            value={value.addTags ?? []}
            onChange={(addTags) => onChange(addTags.length ? { ...value, addTags } : without(value, 'addTags'))}
            trigger={trigger}
          />
        )}
      />
    </div>
  )
}
