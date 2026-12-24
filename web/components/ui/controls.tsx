import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Switch as BaseSwitch } from '@base-ui/react/switch'
import { Check, Minus } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { useField } from './field.tsx'

interface CheckboxProps {
  checked: boolean
  onChange: (checked: boolean, event: Event) => void
  indeterminate?: boolean
  disabled?: boolean
  label?: string
  className?: string
}

export function Checkbox({ checked, onChange, indeterminate, disabled, label, className }: CheckboxProps) {
  return (
    <BaseCheckbox.Root
      checked={checked}
      indeterminate={indeterminate}
      disabled={disabled}
      aria-label={label}
      onCheckedChange={(value, details) => onChange(value, details.event)}
      className={cn(
        'relative flex size-4 shrink-0 items-center justify-center rounded border border-line-strong bg-bg text-black transition-colors duration-100 after:absolute after:-inset-2 hover:border-faint',
        'data-checked:border-fg data-checked:bg-fg data-indeterminate:border-fg data-indeterminate:bg-fg data-disabled:opacity-45',
        className,
      )}
    >
      <BaseCheckbox.Indicator>
        {indeterminate ? <Minus className="size-3" strokeWidth={3} /> : <Check className="size-3" strokeWidth={3} />}
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  )
}

interface CheckFieldProps extends Omit<CheckboxProps, 'label'> {
  label: ReactNode
  hint?: ReactNode
}

export function CheckField({ label, hint, ...props }: CheckFieldProps) {
  return (
    <label className="flex items-start gap-3 py-0.5">
      <Checkbox {...props} className="mt-0.5" />
      <span className="flex flex-col">
        <span className="text-sm">{label}</span>
        {hint && <span className="text-xs text-dim">{hint}</span>}
      </span>
    </label>
  )
}

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  label?: string
}

export function Switch({ checked, onChange, disabled, label }: SwitchProps) {
  const { id } = useField({})
  return (
    <BaseSwitch.Root
      id={id}
      checked={checked}
      onCheckedChange={(value) => onChange(value)}
      disabled={disabled}
      aria-label={label}
      className="relative flex h-5 w-9 shrink-0 items-center rounded-full border border-line-strong bg-active p-0.5 transition-colors duration-150 after:absolute after:-inset-2 data-checked:border-blue data-checked:bg-[#0070f3] data-disabled:opacity-45"
    >
      <BaseSwitch.Thumb className="size-3.5 rounded-full bg-white transition-transform duration-150 data-checked:translate-x-4" />
    </BaseSwitch.Root>
  )
}

interface SwitchRowProps extends Omit<SwitchProps, 'label'> {
  label: string
  hint?: ReactNode
  className?: string
}

export function SwitchRow({ label, hint, className, ...props }: SwitchRowProps) {
  const id = useId()
  return (
    <div className={cn('flex items-center justify-between gap-6 py-3', className)}>
      <div className="min-w-0">
        <p id={id} className="text-sm font-medium">
          {label}
        </p>
        {hint && <p className="mt-0.5 text-xs text-pretty text-dim">{hint}</p>}
      </div>
      <Switch label={label} {...props} />
    </div>
  )
}

export interface Choice<T extends string> {
  value: T
  label: string
  hint?: string
  icon?: ReactNode
  disabled?: boolean
}

interface ChoiceProps<T extends string> {
  value: T
  onChange: (value: T) => void
  options: Choice<T>[]
  label: string
  className?: string
}

export function Segmented<T extends string>({ value, onChange, options, label, className }: ChoiceProps<T>) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next) => onChange(next as T)}
      aria-label={label}
      className={cn('inline-flex rounded-md border border-line-strong bg-bg p-0.5', className)}
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className="flex h-6.5 min-w-0 items-center justify-center gap-1.5 rounded px-2.5 text-xs font-medium whitespace-nowrap text-dim transition-colors duration-100 hover:text-fg data-checked:bg-active data-checked:text-fg touch:h-9 [&_svg]:size-3.5"
        >
          {option.icon}
          {option.label}
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}

export function RadioCards<T extends string>({ value, onChange, options, label, className }: ChoiceProps<T>) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(next) => onChange(next as T)}
      aria-label={label}
      className={cn('grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]', className)}
    >
      {options.map((option) => (
        <Radio.Root
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className="group flex items-start gap-3 rounded-lg border border-line-strong bg-bg p-3 text-left transition-colors duration-100 hover:border-[#4d4d4d] data-checked:border-fg data-disabled:opacity-45"
        >
          <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-line-strong group-data-checked:border-fg">
            <Radio.Indicator className="size-2 rounded-full bg-fg" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-medium">{option.label}</span>
            {option.hint && <span className="text-xs text-pretty text-dim">{option.hint}</span>}
          </span>
        </Radio.Root>
      ))}
    </RadioGroup>
  )
}
