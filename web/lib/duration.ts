import { count, t } from '#shared/text.ts'

export const HOUR = 60
export const FULL_DAY = 24 * HOUR
const LONGEST = 365 * FULL_DAY

export const clockMinutes = (clock: string) => {
  const [hour = 0, minute = 0] = clock.split(':').map(Number)
  return hour * HOUR + minute
}

const UNITS: [RegExp, (day: number) => number][] = [
  [/^(?:m|min|mins|minuten?|minutes?|minutos?)$/, () => 1],
  [/^(?:|h|std|stunden?|hrs?|hours?|heures?|horas?)$/, () => HOUR],
  [/^(?:t|d|j|tage?|arbeitstage?|days?|jours?|d[ií]as?)$/, (day) => day],
]

export function parseDuration(text: string, day: number, bare: 'hours' | 'minutes' = 'hours'): number | null | undefined {
  const value = text.trim().toLowerCase()
  if (!value || /^(?:-|–|kein|no|aucun|sin)/.test(value)) return null
  const clock = /^(\d+):([0-5]\d)$/.exec(value)
  if (clock) return Number(clock[1]) * HOUR + Number(clock[2]) || undefined
  let total = 0
  const rest = value.replace(/(\d+(?:[.,]\d+)?)\s*([a-zäöüí]*)\.?/g, (match, amount: string, unit: string) => {
    const factor = !unit && bare === 'minutes' ? 1 : UNITS.find(([pattern]) => pattern.test(unit))?.[1](day)
    if (!factor) return match
    total += Number(amount.replace(',', '.')) * factor
    return ''
  })
  const minutes = Math.round(total)
  return rest.replace(/und|and|et|y|[\s,]/g, '') || minutes < 1 || minutes > LONGEST ? undefined : minutes
}

export function formatDuration(minutes: number | null, day: number) {
  if (minutes === null) return ''
  const days = minutes / day
  if (Number.isInteger(days) && (days > 1 || day === FULL_DAY)) return count(days, 'Tag', 'Tage')
  const hours = Math.floor(minutes / HOUR)
  const rest = minutes % HOUR
  return [hours && t('{n} Std.', { n: hours }), rest && t('{n} Min.', { n: rest })].filter(Boolean).join(' ')
}

export const spanText = (minutes: number) => formatDuration(minutes, Infinity)
