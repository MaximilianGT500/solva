import type { FieldType } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import { date, decimal } from './format.ts'

export function fieldText(type: FieldType, value: string) {
  if (type === 'checkbox') return value === '1' ? t('Ja') : t('Nein')
  if (type === 'number') return decimal(Number(value))
  if (type === 'date') return date(Date.parse(`${value}T12:00:00`))
  return value
}
