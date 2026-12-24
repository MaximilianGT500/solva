import { t } from '#shared/text.ts'
import type { CustomField, TicketDetail } from '#shared/types.ts'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Checkbox } from '@/components/ui/controls.tsx'
import { Input } from '@/components/ui/field.tsx'
import { Picker } from '@/components/ui/picker.tsx'
import type { TicketActions } from '@/features/tickets/actions.ts'
import { fieldText } from '@/lib/fields.ts'
import { useBootstrap } from '@/lib/queries.ts'
import { Row, Section, Value } from './property-parts.tsx'

const isNumber = (text: string) => !text || Number.isFinite(Number(text.replace(',', '.')))

function TextValue({ field, value, save }: { field: CustomField; value: string; save: (value: string | null) => void }) {
  const [text, setText] = useState<string | null>(null)
  const dropped = useRef(false)
  if (text === null) {
    return (
      <Value onClick={() => setText(value)}>
        {value ? (
          <span className="[overflow-wrap:anywhere]">{fieldText(field.type, value)}</span>
        ) : (
          <span className="text-faint">{t('Eintragen')}</span>
        )}
      </Value>
    )
  }
  const settle = () => {
    const next = text.trim()
    setText(null)
    if (dropped.current || next === value) return
    if (field.type === 'number' && !isNumber(next)) toast.error(t('Bei „{name}“ wird eine Zahl erwartet.', { name: field.name }))
    else save(next || null)
  }
  return (
    <Input
      autoFocus
      size="sm"
      type={field.type === 'date' ? 'date' : 'text'}
      inputMode={field.type === 'number' ? 'decimal' : undefined}
      maxLength={500}
      autoComplete="off"
      aria-label={field.name}
      value={text}
      className="-ml-2 h-7 px-2"
      onChange={(event) => setText(event.target.value)}
      onFocus={() => {
        dropped.current = false
      }}
      onBlur={settle}
      onKeyDown={(event) => {
        if (event.key === 'Escape') dropped.current = true
        if (event.key === 'Escape' || event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}

function FieldValue({ field, value, save }: { field: CustomField; value: string; save: (value: string | null) => void }) {
  if (field.type === 'checkbox') return <Checkbox label={field.name} checked={value === '1'} onChange={(on) => save(on ? '1' : null)} />
  if (field.type !== 'select') return <TextValue field={field} value={value} save={save} />
  return (
    <Picker
      align="end"
      value={value}
      placeholder={field.name}
      onChange={(next) => save(next || null)}
      items={[{ value: '', label: t('Keine Angabe') }, ...field.options.map((option) => ({ value: option, label: option }))]}
      trigger={<Value>{value ? <span className="truncate">{value}</span> : <span className="text-faint">{t('Festlegen')}</span>}</Value>}
    />
  )
}

export function FieldsSection({ ticket, actions }: { ticket: TicketDetail; actions: TicketActions }) {
  const { fields } = useBootstrap()
  if (!fields.length) return null
  return (
    <Section title={t('Weitere Angaben')}>
      <dl>
        {fields.map((field) => (
          <Row key={field.id} label={field.name} wide>
            <FieldValue
              field={field}
              value={ticket.fields[field.id] ?? ''}
              save={(value) => void actions.apply([ticket.id], { fields: { [field.id]: value } }, null)}
            />
          </Row>
        ))}
      </dl>
    </Section>
  )
}
