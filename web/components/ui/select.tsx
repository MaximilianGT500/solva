import { t } from '#shared/text.ts'
import { Select as Base } from '@base-ui/react/select'
import { Check, ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { useField } from './field.tsx'

export interface Option<T> {
  value: T
  label: string
  icon?: ReactNode
  hint?: string
  disabled?: boolean
}

interface SelectProps<T> {
  value: T
  onChange: (value: T) => void
  options: Option<T>[]
  placeholder?: string
  label?: string
  size?: 'sm' | 'md'
  disabled?: boolean
  className?: string
}

export function Select<T extends string | number | null>({
  value,
  onChange,
  options,
  placeholder = t('Auswählen'),
  label,
  size = 'md',
  disabled,
  className,
}: SelectProps<T>) {
  const field = useField({})
  const current = options.find((option) => option.value === value)
  return (
    <Base.Root value={value} onValueChange={(next) => onChange(next as T)} items={options} disabled={disabled}>
      <Base.Trigger
        id={field.id}
        aria-describedby={field['aria-describedby']}
        aria-invalid={field['aria-invalid']}
        aria-label={label}
        className={cn(
          'field flex items-center justify-between gap-2 text-left',
          size === 'sm' ? 'h-8 px-2.5 text-sm touch:h-10' : 'h-10 px-3',
          className,
        )}
      >
        <span className={cn('flex min-w-0 items-center gap-2 truncate', !current && 'text-faint')}>
          {current?.icon}
          <span className="truncate">{current?.label ?? placeholder}</span>
        </span>
        <Base.Icon className="shrink-0 text-faint">
          <ChevronDown className="size-4" />
        </Base.Icon>
      </Base.Trigger>
      <Base.Portal>
        <Base.Positioner sideOffset={6} alignItemWithTrigger={false} className="z-50 outline-none">
          <Base.Popup className="popup max-h-[min(20rem,var(--available-height))] min-w-[max(var(--anchor-width),9rem)] overflow-y-auto p-1">
            {options.map((option) => (
              <Base.Item key={String(option.value)} value={option.value} disabled={option.disabled} className="row-item pr-8 relative">
                {option.icon}
                <span className="flex min-w-0 flex-col">
                  <Base.ItemText className="truncate">{option.label}</Base.ItemText>
                  {option.hint && <span className="text-xs text-dim">{option.hint}</span>}
                </span>
                <Base.ItemIndicator className="absolute right-2">
                  <Check className="size-4" />
                </Base.ItemIndicator>
              </Base.Item>
            ))}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  )
}
