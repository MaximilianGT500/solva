import { PRIORITIES, type Priority } from '#shared/domain.ts'
import { addWorkingMinutes, dateKey, zonedParts, zonedTime, type BusinessHours } from '#shared/hours.ts'
import { locale, msg, t } from '#shared/text.ts'
import type { SlaPolicy } from '#shared/types.ts'
import { useState } from 'react'
import { Input } from '@/components/ui/field.tsx'
import { cn } from '@/lib/cn.ts'
import { clockMinutes, formatDuration, FULL_DAY, HOUR, parseDuration } from '@/lib/duration.ts'
import { rich } from '@/lib/rich.tsx'

const DAY_MS = 86_400_000

export const isValidDay = ({ open, from, to }: BusinessHours['days'][number]) => !open || (from !== '' && to > from)

export function workdayMinutes({ enabled, days }: BusinessHours) {
  const lengths = days.filter((day) => day.open && day.to > day.from).map((day) => clockMinutes(day.to) - clockMinutes(day.from))
  if (!enabled || !lengths.length) return FULL_DAY
  const often = (length: number) => lengths.filter((other) => other === length).length
  return lengths.toSorted((left, right) => often(right) - often(left))[0]!
}

function readClock(text: string) {
  const [, hour = '', minute = '0'] = /^\s*(\d{1,2})(?:[:.\s]?(\d{2}))?\s*(?:uhr)?\s*$/i.exec(text) ?? []
  return hour !== '' && Number(hour) < 24 && Number(minute) < 60 ? `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}` : null
}

export function ClockInput({
  value,
  onChange,
  label,
  invalid,
}: {
  value: string
  onChange: (value: string) => void
  label: string
  invalid?: boolean
}) {
  const [text, setText] = useState<string | null>(null)
  const settle = () => {
    if (text !== null) onChange(readClock(text) ?? value)
    setText(null)
  }
  return (
    <Input
      size="sm"
      inputMode="numeric"
      autoComplete="off"
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={text ?? value}
      onChange={(event) => {
        setText(event.target.value)
        const clock = /\d{1,2}:\d{2}/.test(event.target.value) && readClock(event.target.value)
        if (clock) onChange(clock)
      }}
      onFocus={(event) => event.target.select()}
      onBlur={settle}
      onKeyDown={(event) => event.key === 'Enter' && settle()}
      className="w-15 px-1 text-center tabular-nums sm:w-17"
    />
  )
}

interface DurationInputProps {
  value: number | null
  onChange: (value: number | null) => void
  onProblem: (wrong: boolean) => void
  day: number
  label: string
}

export function DurationInput({ value, onChange, onProblem, day, label }: DurationInputProps) {
  const [text, setText] = useState<string | null>(null)
  const wrong = text !== null && parseDuration(text, day) === undefined
  const type = (next: string) => {
    setText(next)
    const minutes = parseDuration(next, day)
    onProblem(minutes === undefined)
    if (minutes !== undefined) onChange(minutes)
  }
  const settle = () => {
    if (!wrong) setText(null)
  }
  return (
    <Input
      size="sm"
      value={text ?? formatDuration(value, day)}
      aria-label={label}
      aria-invalid={wrong || undefined}
      title={wrong ? t('Zum Beispiel 30 Min., 4 Std. oder 2 Tage') : undefined}
      placeholder={t('Keine')}
      autoComplete="off"
      onChange={(event) => type(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={settle}
      onKeyDown={(event) => event.key === 'Enter' && settle()}
      className="tabular-nums"
    />
  )
}

const EXAMPLES: Record<Priority, string> = {
  urgent: msg('Eine dringende Mail von {from} ist bis {due} fällig.'),
  high: msg('Eine Mail mit hoher Priorität von {from} ist bis {due} fällig.'),
  normal: msg('Eine normale Mail von {from} ist bis {due} fällig.'),
  low: msg('Eine Mail mit niedriger Priorität von {from} ist bis {due} fällig.'),
}

function lateMoment(hours: BusinessHours) {
  const last = hours.days.findLastIndex((day) => day.open && day.to > day.from)
  const weekday = hours.enabled && last >= 0 ? last : 4
  const closing = hours.enabled && last >= 0 ? clockMinutes(hours.days[last]!.to) : 17 * HOUR
  const minutes = Math.max(0, closing - 30)
  for (let offset = 1; offset < 60; offset++) {
    const { year, month, day, weekday: found } = zonedParts(Date.now() + offset * DAY_MS, hours.timezone)
    if (found !== weekday || hours.holidays.includes(dateKey(year, month, day))) continue
    return zonedTime(year, month, day, Math.floor(minutes / HOUR), minutes % HOUR, hours.timezone)
  }
  return Date.now()
}

export function SlaExample({ hours, targets, className }: { hours: BusinessHours; targets: SlaPolicy['targets']; className?: string }) {
  const priority = PRIORITIES.find((entry) => targets[entry].reply !== null)
  if (!priority) return <span className={className}>{t('Trag eine Zeit ein, dann rechnet Solva dir hier ein Beispiel vor.')}</span>
  const from = lateMoment(hours)
  const due = addWorkingMinutes(from, targets[priority].reply!, hours)
  const far = due - from > 6 * DAY_MS
  const moment = (time: number, full: boolean) => {
    const day = new Intl.DateTimeFormat(locale(), {
      weekday: 'long',
      timeZone: hours.timezone,
      ...(full ? { day: 'numeric', month: 'long' } : {}),
    }).format(time)
    const clock = new Intl.DateTimeFormat(locale(), { hour: 'numeric', minute: '2-digit', timeZone: hours.timezone }).format(time)
    return (
      <span className="font-medium text-fg">
        {full ? t('{day}, {time}\u00a0Uhr', { day, time: clock }) : t('{day} {time}\u00a0Uhr', { day, time: clock })}
      </span>
    )
  }
  return (
    <span className={cn('text-pretty', className)}>{rich(EXAMPLES[priority], { from: moment(from, far), due: moment(due, far) })}</span>
  )
}
