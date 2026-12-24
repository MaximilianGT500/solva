import { locale, t } from '#shared/text.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const LOCALE = locale()
const dates = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(LOCALE, options)
const numbers = (options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(LOCALE, options)
const units = (unit: string, unitDisplay: 'short' | 'long' = 'short', maximumFractionDigits = 0) =>
  numbers({ style: 'unit', unit, unitDisplay, maximumFractionDigits })

const time = dates({ hour: '2-digit', minute: '2-digit' })
const weekday = dates({ weekday: 'short' })
const dayMonth = dates({ day: 'numeric', month: 'short' })
const dayMonthYear = dates({ day: '2-digit', month: '2-digit', year: '2-digit' })
const longDate = dates({ day: 'numeric', month: 'long', year: 'numeric' })
const full = dates({ dateStyle: 'long', timeStyle: 'short' })
const whole = numbers()
const oneDigit = numbers({ maximumFractionDigits: 1 })
const exact = numbers({ maximumFractionDigits: 10 })
const share = numbers({ style: 'percent', maximumFractionDigits: 0 })
const minutesUnit = units('minute')
const hoursUnit = units('hour')
const daysUnit = units('day', 'long')
const exactHours = units('hour', 'short', 1)
const exactDays = units('day', 'long', 1)
const ago = new Intl.RelativeTimeFormat(LOCALE, { style: 'short' })
const compare = new Intl.Collator(LOCALE, { sensitivity: 'base', numeric: true })

const startOfDay = (value: number) => new Date(value).setHours(0, 0, 0, 0)

export const lower = (text: string) => text.toLocaleLowerCase(LOCALE)
export const byText = (left: string, right: string) => compare.compare(left, right)
export const byName = (left: { name: string }, right: { name: string }) => byText(left.name, right.name)
export const number = (value: number) => whole.format(value)
export const decimal = (value: number) => exact.format(value)
export const percent = (value: number) => share.format(value)
export const clockTime = (value: number) => time.format(value)
export const date = (value: number) => longDate.format(value)
export const fullDate = (value: number) => t('{date} Uhr', { date: full.format(value) })

export function shortTime(value: number, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(value)) / DAY)
  if (days === 0) return time.format(value)
  if (days === 1) return t('Gestern')
  if (days > 1 && days < 7) return weekday.format(value).replace(/\.$/, '')
  if (new Date(value).getFullYear() === new Date(now).getFullYear()) return dayMonth.format(value)
  return dayMonthYear.format(value)
}

export function dayLabel(value: number, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(value)) / DAY)
  if (days === 0) return t('Heute')
  if (days === 1) return t('Gestern')
  if (days === -1) return t('Morgen')
  return longDate.format(value)
}

export function relative(value: number, now = Date.now()) {
  const gap = value - now
  const size = Math.abs(gap)
  if (gap < DAY * -7) return t('am {date}', { date: shortTime(value, now) })
  if (gap > -45_000 && gap <= MINUTE) return t('gerade eben')
  if (size < HOUR) return ago.format(Math.sign(gap) * Math.max(1, Math.round(size / MINUTE)), 'minute')
  if (size < DAY) return ago.format(Math.sign(gap) * Math.round(size / HOUR), 'hour')
  return ago.format(Math.sign(gap) * Math.round(size / DAY), 'day')
}

export function compactSpan(gap: number) {
  const size = Math.abs(gap)
  if (size < HOUR) return minutesUnit.format(Math.max(1, Math.round(size / MINUTE)))
  if (size < 2 * DAY) return hoursUnit.format(Math.round(size / HOUR))
  return daysUnit.format(Math.round(size / DAY))
}

export function duration(exact: number) {
  const minutes = Math.round(exact)
  if (minutes < 1) return t('unter {time}', { time: minutesUnit.format(1) })
  if (minutes < 60) return minutesUnit.format(minutes)
  if (minutes < 60 * 23.95) return exactHours.format(minutes / 60)
  return exactDays.format(minutes / (60 * 24))
}

export const workTime = (minutes: number) => (minutes < 60 ? minutesUnit.format(minutes) : exactHours.format(minutes / 60))

export function bytes(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${oneDigit.format(size / 1024 / 1024)} MB`
}

export const initials = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const first = words[0]?.[0] ?? '?'
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : ''
  return (first + last).toUpperCase()
}
