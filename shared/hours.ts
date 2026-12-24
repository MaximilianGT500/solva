import { t } from './text.ts'

export interface DayHours {
  open: boolean
  from: string
  to: string
}

export interface BusinessHours {
  enabled: boolean
  timezone: string
  days: DayHours[]
  holidays: string[]
}

export const weekdays = () => [t('Montag'), t('Dienstag'), t('Mittwoch'), t('Donnerstag'), t('Freitag'), t('Samstag'), t('Sonntag')]

export const DEFAULT_HOURS: BusinessHours = {
  enabled: true,
  timezone: 'Europe/Berlin',
  days: Array.from({ length: 7 }, (_, index) => ({ open: index < 5, from: '09:00', to: '17:00' })),
  holidays: [],
}

const MINUTE = 60_000
const DAY = 86_400_000
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timezone: string) {
  let found = formatters.get(timezone)
  if (!found) {
    found = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    formatters.set(timezone, found)
  }
  return found
}

export interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  weekday: number
}

export function zonedParts(time: number, timezone: string): ZonedParts {
  const values: Record<string, number> = {}
  for (const part of formatter(timezone).formatToParts(time)) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  const { year, month, day, hour, minute, second } = values as unknown as ZonedParts
  const weekday = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7
  return { year, month, day, hour, minute, second, weekday }
}

export function zonedTime(year: number, month: number, day: number, hour: number, minute: number, timezone: string) {
  const target = Date.UTC(year, month - 1, day, hour, minute)
  let guess = target
  for (let round = 0; round < 3; round++) {
    const parts = zonedParts(guess, timezone)
    const seen = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
    if (seen === target) break
    guess += target - seen
  }
  return guess
}

const clock = (value: string) => {
  const [hour = 0, minute = 0] = value.split(':').map(Number)
  return { hour, minute }
}

export const dateKey = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`

interface Shift {
  start: number
  end: number
}

function* shifts(from: number, hours: BusinessHours): Generator<Shift> {
  const first = zonedParts(from, hours.timezone)
  const holidays = new Set(hours.holidays)
  for (let offset = 0; offset < 800; offset++) {
    const date = new Date(Date.UTC(first.year, first.month - 1, first.day) + offset * DAY)
    const year = date.getUTCFullYear()
    const month = date.getUTCMonth() + 1
    const day = date.getUTCDate()
    const plan = hours.days[(date.getUTCDay() + 6) % 7]
    if (!plan?.open || holidays.has(dateKey(year, month, day))) continue
    const open = clock(plan.from)
    const close = clock(plan.to)
    const start = zonedTime(year, month, day, open.hour, open.minute, hours.timezone)
    const end = zonedTime(year, month, day, close.hour, close.minute, hours.timezone)
    if (end > start) yield { start, end }
  }
}

const usable = (hours: BusinessHours) => hours.enabled && hours.days.some((day) => day.open && day.to > day.from)

export function addWorkingMinutes(from: number, minutes: number, hours: BusinessHours) {
  if (!usable(hours)) return from + minutes * MINUTE
  let left = Math.max(0, minutes) * MINUTE
  for (const shift of shifts(from, hours)) {
    const start = Math.max(shift.start, from)
    if (start >= shift.end) continue
    const room = shift.end - start
    if (left <= room) return start + left
    left -= room
  }
  return from + minutes * MINUTE
}

export function workingMinutesBetween(from: number, to: number, hours: BusinessHours) {
  if (to <= from) return 0
  if (!usable(hours)) return Math.round((to - from) / MINUTE)
  let total = 0
  for (const shift of shifts(from, hours)) {
    if (shift.start >= to) break
    total += Math.max(0, Math.min(shift.end, to) - Math.max(shift.start, from))
  }
  return Math.round(total / MINUTE)
}

export function isWorkingTime(time: number, hours: BusinessHours) {
  if (!usable(hours)) return true
  for (const shift of shifts(time, hours)) return time >= shift.start && time < shift.end
  return false
}

export function nextOpening(time: number, hours: BusinessHours) {
  if (!usable(hours)) return time
  for (const shift of shifts(time, hours)) {
    if (time < shift.start) return shift.start
    if (time < shift.end) return time
  }
  return time
}

function easter(year: number) {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return Date.UTC(year, month - 1, day)
}

export function germanHolidays(year: number) {
  const base = easter(year)
  const shift = (days: number) => new Date(base + days * DAY).toISOString().slice(0, 10)
  return [
    { date: `${year}-01-01`, name: t('Neujahr') },
    { date: shift(-2), name: t('Karfreitag') },
    { date: shift(1), name: t('Ostermontag') },
    { date: `${year}-05-01`, name: t('Tag der Arbeit') },
    { date: shift(39), name: t('Christi Himmelfahrt') },
    { date: shift(50), name: t('Pfingstmontag') },
    { date: `${year}-10-03`, name: t('Tag der Deutschen Einheit') },
    { date: `${year}-12-25`, name: t('1. Weihnachtstag') },
    { date: `${year}-12-26`, name: t('2. Weihnachtstag') },
  ]
}
