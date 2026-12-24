import { t } from '#shared/text.ts'
import { Eye, EyeOff, Search, X } from 'lucide-react'
import { createContext, use, useId, useState, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { Tip } from './tooltip.tsx'

interface FieldContext {
  id: string
  describedBy: string | undefined
  invalid: boolean
}

const Context = createContext<FieldContext | null>(null)

interface FieldProps {
  label: ReactNode
  hint?: ReactNode
  error?: string | undefined
  optional?: boolean
  aside?: ReactNode
  className?: string
  children: ReactNode
}

export function Field({ label, hint, error, optional, aside, className, children }: FieldProps) {
  const id = useId()
  const help = error || hint ? `${id}-help` : undefined
  return (
    <Context value={{ id, describedBy: help, invalid: Boolean(error) }}>
      <div className={cn('flex min-w-0 flex-col gap-2', className)}>
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={id} className="text-sm font-medium text-fg">
            {label}
            {optional && <span className="ml-1.5 font-normal text-faint">{t('optional')}</span>}
          </label>
          {aside}
        </div>
        {children}
        {help && (
          <p id={help} className={cn('text-xs text-pretty', error ? 'text-red' : 'text-dim')} role={error ? 'alert' : undefined}>
            {error ?? hint}
          </p>
        )}
      </div>
    </Context>
  )
}

export function useField(props: { id?: string | undefined; 'aria-invalid'?: unknown }) {
  const field = use(Context)
  return {
    id: props.id ?? field?.id,
    'aria-describedby': field?.describedBy,
    'aria-invalid': (props['aria-invalid'] as boolean | undefined) ?? (field?.invalid || undefined),
  }
}

const heights = { sm: 'h-8 px-2.5 text-sm touch:h-10 touch:text-lg', md: 'h-10 px-3' } as const

export interface InputProps extends Omit<ComponentProps<'input'>, 'size'> {
  size?: keyof typeof heights
  mono?: boolean
}

export function Input({ size = 'md', mono, className, ...props }: InputProps) {
  return (
    <input {...useField(props)} className={cn('field', heights[size], mono && 'font-mono text-sm touch:text-lg', className)} {...props} />
  )
}

export function Textarea({ className, rows = 4, ...props }: ComponentProps<'textarea'>) {
  return <textarea rows={rows} {...useField(props)} className={cn('field block resize-y px-3 py-2', className)} {...props} />
}

export function PasswordInput({ className, ...props }: InputProps) {
  const [shown, setShown] = useState(false)
  const label = shown ? t('Passwort verbergen') : t('Passwort anzeigen')
  return (
    <span className="relative block">
      <Input type={shown ? 'text' : 'password'} className={cn('pr-10', className)} {...props} />
      <Tip label={label}>
        <button
          type="button"
          aria-label={label}
          onClick={() => setShown(!shown)}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-md text-faint hover:text-fg"
        >
          {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </Tip>
    </span>
  )
}

interface SearchInputProps extends Omit<InputProps, 'onChange' | 'value'> {
  value: string
  onChange: (value: string) => void
}

export function SearchInput({ value, onChange, className, size = 'sm', ...props }: SearchInputProps) {
  return (
    <span className={cn('relative block', className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-faint" aria-hidden="true" />
      <Input
        type="search"
        size={size}
        aria-label={props.placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="pr-8 pl-8.5"
        {...props}
      />
      {value && (
        <button
          type="button"
          aria-label={t('Suche leeren')}
          onClick={() => onChange('')}
          className="absolute inset-y-0 right-0 flex w-8 items-center justify-center rounded-md text-faint hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      )}
    </span>
  )
}
