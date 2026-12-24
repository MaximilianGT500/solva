import { t } from '#shared/text.ts'
import type { FormField } from '#shared/types.ts'
import { CheckField } from './ui/controls.tsx'
import { Field, Input } from './ui/field.tsx'
import { Select } from './ui/select.tsx'

interface FieldInputProps {
  field: FormField
  value: string
  onChange: (value: string) => void
  error?: string | undefined
  size?: 'sm' | 'md'
}

export function FieldInput({ field, value, onChange, error, size = 'md' }: FieldInputProps) {
  if (field.type === 'checkbox') {
    return (
      <div>
        <CheckField label={field.name} checked={value === '1'} onChange={(checked) => onChange(checked ? '1' : '')} />
        {error && (
          <p role="alert" className="mt-1 text-xs text-red">
            {error}
          </p>
        )}
      </div>
    )
  }
  return (
    <Field label={field.name} optional={!field.required} error={error}>
      {field.type === 'select' ? (
        <Select
          size={size}
          value={value}
          onChange={onChange}
          options={[
            ...(field.required ? [] : [{ value: '', label: t('Keine Angabe') }]),
            ...field.options.map((option) => ({ value: option, label: option })),
          ]}
        />
      ) : (
        <Input
          size={size}
          type={field.type === 'date' ? 'date' : 'text'}
          inputMode={field.type === 'number' ? 'decimal' : undefined}
          maxLength={500}
          autoComplete="off"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  )
}
