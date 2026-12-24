import type { FieldType } from '../../shared/domain.ts'
import { t } from '../../shared/text.ts'
import type { CustomField, FormField } from '../../shared/types.ts'
import { db, parseJson } from '../db/index.ts'
import type { FieldRow } from '../db/rows.ts'
import { HttpError, notFound } from '../lib/http.ts'

export interface FieldInput {
  name: string
  type: FieldType
  options: string[]
  inForm: boolean
  required: boolean
}

export type FieldValues = Record<number, string | null>

const ORDER = 'ORDER BY f.position, f.id'

const toField = (row: FieldRow & { tickets: number }): CustomField => ({
  id: row.id,
  name: row.name,
  type: row.type,
  options: parseJson<string[]>(row.options, []),
  inForm: Boolean(row.in_form),
  required: Boolean(row.required),
  tickets: row.tickets,
})

export const listFields = (): CustomField[] =>
  db
    .all<FieldRow & { tickets: number }>(
      `SELECT f.*, (SELECT COUNT(*) FROM ticket_fields v WHERE v.field_id = f.id) AS tickets FROM fields f ${ORDER}`,
    )
    .map(toField)

export const formFields = (): FormField[] =>
  listFields()
    .filter((field) => field.inForm)
    .map(({ id, name, type, options, required }) => ({ id, name, type, options, required }))

function check(input: FieldInput, id: number | null) {
  if (db.value('SELECT 1 FROM fields WHERE name = ? AND id IS NOT ?', input.name, id)) {
    const message = t('Ein Feld mit diesem Namen gibt es schon.')
    throw new HttpError(409, message, { name: message })
  }
  if (input.type === 'select' && !input.options.length) {
    const message = t('Gib mindestens eine Möglichkeit zur Auswahl an.')
    throw new HttpError(422, message, { options: message })
  }
}

const toRow = (input: FieldInput) => ({
  name: input.name,
  type: input.type,
  options: input.type === 'select' ? [...new Set(input.options)] : [],
  in_form: input.inForm,
  required: input.inForm && input.required,
})

export function createField(input: FieldInput): number {
  check(input, null)
  const position = (db.value<number>('SELECT MAX(position) FROM fields') ?? 0) + 1
  return db.insert('fields', { ...toRow(input), position, created_at: Date.now() })
}

export function updateField(id: number, patch: Partial<Omit<FieldInput, 'type'>>) {
  const known = listFields().find((field) => field.id === id)
  if (!known) throw notFound(t('Das Feld'))
  const next = { ...known, ...patch }
  check(next, id)
  db.update('fields', id, toRow(next))
}

export function removeField(id: number) {
  if (!db.run('DELETE FROM fields WHERE id = ?', id).changes) throw notFound(t('Das Feld'))
}

export function sortFields(ids: number[]) {
  db.tx(() => ids.forEach((id, index) => db.run('UPDATE fields SET position = ? WHERE id = ?', index + 1, id)))
}

function isDate(value: string) {
  const time = Date.parse(`${value}T00:00:00Z`)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(time) && new Date(time).toISOString().startsWith(value)
}

function clean(field: FormField, raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  if (field.type === 'checkbox') return value === '1' || value === 'true' ? '1' : null
  if (field.type === 'number') {
    const number = Number(value.replace(',', '.'))
    if (!Number.isFinite(number)) throw new HttpError(422, t('Bei „{name}“ wird eine Zahl erwartet.', { name: field.name }))
    return String(number)
  }
  if (field.type === 'date' && !isDate(value)) {
    throw new HttpError(422, t('Bei „{name}“ wird ein Datum erwartet.', { name: field.name }))
  }
  if (field.type === 'select' && !field.options.includes(value)) {
    throw new HttpError(422, t('Diese Auswahl gibt es bei „{name}“ nicht.', { name: field.name }))
  }
  return [...value].slice(0, 500).join('')
}

export function cleanValues(values: Record<string, string | null>, fields: FormField[] = listFields()): FieldValues {
  const known = new Map(fields.map((field) => [field.id, field]))
  const output: FieldValues = {}
  for (const [key, value] of Object.entries(values)) {
    const field = known.get(Number(key))
    if (!field) throw new HttpError(422, t('Dieses Feld gibt es nicht mehr. Lade die Seite neu.'))
    output[field.id] = value === null ? null : clean(field, value)
  }
  return output
}

export function valuesOf(ticketId: number): Record<number, string> {
  const rows = db.all<{ id: number; value: string }>('SELECT field_id AS id, value FROM ticket_fields WHERE ticket_id = ?', ticketId)
  return Object.fromEntries(rows.map((row) => [row.id, row.value]))
}

export function changeValues(ticketId: number, values: FieldValues) {
  const before = valuesOf(ticketId)
  const names = new Map(
    db.all<{ id: number; name: string; type: FieldType }>('SELECT id, name, type FROM fields').map((row) => [row.id, row]),
  )
  const changes: { field: string; type: FieldType; to: string | null }[] = []
  for (const [key, value] of Object.entries(values)) {
    const id = Number(key)
    const field = names.get(id)
    if (!field || (before[id] ?? null) === value) continue
    if (value === null) db.run('DELETE FROM ticket_fields WHERE ticket_id = ? AND field_id = ?', ticketId, id)
    else {
      db.run(
        `INSERT INTO ticket_fields (ticket_id, field_id, value) VALUES (?, ?, ?)
         ON CONFLICT (ticket_id, field_id) DO UPDATE SET value = excluded.value`,
        ticketId,
        id,
        value,
      )
    }
    changes.push({ field: field.name, type: field.type, to: value })
  }
  return changes
}
