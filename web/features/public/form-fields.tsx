import { t } from '#shared/text.ts'
import type { FormField } from '#shared/types.ts'
import { Paperclip, X } from 'lucide-react'
import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { FieldInput } from '@/components/field-input.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Field, Input, Textarea } from '@/components/ui/field.tsx'
import { cn } from '@/lib/cn.ts'
import { bytes } from '@/lib/format.ts'

export interface FormInfo {
  enabled: boolean
  title: string
  intro: string
  success: string
  workspace: string
  fields: FormField[]
  help: boolean
}

export interface FormValues {
  name: string
  email: string
  subject: string
  message: string
}

export const emptyForm: FormValues = { name: '', email: '', subject: '', message: '' }
const MOST_FILES = 5

interface FormFieldsProps {
  values: FormValues
  onChange: (values: FormValues) => void
  errors: Record<string, string>
  files: File[]
  onFiles: (files: File[]) => void
  busy?: boolean
  fields?: FormField[]
  extra?: Record<number, string>
  onExtra?: (values: Record<number, string>) => void
  hints?: ReactNode
}

export function FormFields({ values, onChange, errors, files, onFiles, busy, fields = [], extra = {}, onExtra, hints }: FormFieldsProps) {
  const picker = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const bind = (key: keyof FormValues) => ({
    name: key,
    value: values[key],
    onChange: (event: { target: { value: string } }) => onChange({ ...values, [key]: event.target.value }),
  })
  const add = (list: FileList | null) => onFiles([...files, ...(list ?? [])].slice(0, MOST_FILES))
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    add(event.dataTransfer.files)
  }
  return (
    <div
      className={cn('grid gap-5 rounded-lg outline-offset-8 outline-line-strong', over && 'outline-2 outline-dashed')}
      onDragOver={(event) => {
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label={t('Name')} error={errors.name}>
          <Input autoComplete="name" maxLength={100} {...bind('name')} />
        </Field>
        <Field label={t('E-Mail')} error={errors.email}>
          <Input type="email" inputMode="email" autoComplete="email" maxLength={254} {...bind('email')} />
        </Field>
      </div>
      <Field label={t('Betreff')} error={errors.subject}>
        <Input autoComplete="off" maxLength={200} {...bind('subject')} />
      </Field>
      {hints}
      {fields.map((field) => (
        <FieldInput
          key={field.id}
          field={field}
          value={extra[field.id] ?? ''}
          error={errors[`field_${field.id}`]}
          onChange={(value) => onExtra?.({ ...extra, [field.id]: value })}
        />
      ))}
      <Field label={t('Nachricht')} error={errors.message}>
        <Textarea rows={6} maxLength={20_000} {...bind('message')} />
      </Field>
      <div className="grid gap-2">
        {files.map((file, index) => (
          <div key={`${file.name}-${index}`} className="flex h-9 items-center gap-2 rounded-md border pr-1 pl-3 text-sm touch:h-11">
            <Paperclip className="size-3.5 shrink-0 text-faint" />
            <span className="min-w-0 flex-1 truncate">{file.name}</span>
            <span className="text-xs text-faint tabular-nums">{bytes(file.size)}</span>
            <button
              type="button"
              aria-label={t('{name} entfernen', { name: file.name })}
              onClick={() => onFiles(files.filter((_, position) => position !== index))}
              className="flex size-7 items-center justify-center rounded text-faint hover:text-fg touch:size-10"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        <input
          ref={picker}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          className="hidden"
          onChange={(event) => {
            add(event.target.files)
            event.target.value = ''
          }}
        />
        {files.length < MOST_FILES && (
          <div>
            <Button icon={<Paperclip />} disabled={busy} onClick={() => picker.current?.click()}>
              {t('Dateien anhängen')}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
