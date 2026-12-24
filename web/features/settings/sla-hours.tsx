import { germanHolidays, weekdays, type BusinessHours, type DayHours } from '#shared/hours.ts'
import { locale, t } from '#shared/text.ts'
import { ChevronsUpDown, Plus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { Switch, SwitchRow } from '@/components/ui/controls.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { SettingsCard } from '@/components/ui/misc.tsx'
import { Picker } from '@/components/ui/picker.tsx'
import { cn } from '@/lib/cn.ts'
import { SaveBar, type Form } from './save.tsx'
import { ClockInput, isValidDay } from './sla-duration.tsx'

const short = new Intl.DateTimeFormat(locale(), { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' })

const zones = () => {
  const names = Intl.supportedValuesOf('timeZone')
  return (names.includes('UTC') ? names : ['UTC', ...names]).map((zone) => ({
    value: zone,
    label: zone.replaceAll('_', ' ').split('/').at(-1)!,
    hint: zone.split('/')[0]!,
    keywords: zone,
  }))
}

function ZonePicker({ value, onChange }: { value: string; onChange: (zone: string) => void }) {
  const items = useMemo(zones, [])
  return (
    <Picker
      searchable
      items={items}
      value={value}
      onChange={onChange}
      placeholder={t('Stadt suchen')}
      trigger={
        <button type="button" className="field flex h-10 max-w-xs items-center justify-between gap-2 px-3 text-left">
          <span className="truncate">{value.replaceAll('_', ' ')}</span>
          <ChevronsUpDown className="size-4 text-faint" />
        </button>
      }
    />
  )
}

function DayRow({
  name,
  day,
  onChange,
  error,
}: {
  name: string
  day: DayHours
  onChange: (day: DayHours) => void
  error?: string | undefined
}) {
  const wrong = error ?? (isValidDay(day) ? undefined : t('Das Ende muss nach dem Beginn liegen.'))
  const time = (key: 'from' | 'to', label: string) => (
    <ClockInput
      label={`${name} ${label}`}
      invalid={Boolean(wrong)}
      value={day[key]}
      onChange={(value) => onChange({ ...day, [key]: value })}
    />
  )
  return (
    <li className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 py-1.5 sm:gap-x-4">
      <label className="flex w-30 items-center gap-3 text-sm sm:w-36">
        <Switch label={t('{name} geöffnet', { name })} checked={day.open} onChange={(open) => onChange({ ...day, open })} />
        <span className={cn(!day.open && 'text-dim')}>{name}</span>
      </label>
      {day.open ? (
        <span className="flex items-center gap-2 text-sm text-dim">
          {time('from', t('von'))}
          {t('bis')}
          {time('to', t('bis'))}
        </span>
      ) : (
        <span className="text-sm text-faint">{t('Geschlossen')}</span>
      )}
      {wrong && (
        <span role="alert" className="w-full text-xs text-red">
          {wrong}
        </span>
      )}
    </li>
  )
}

const holidayNames = (years: number[]) => new Map(years.flatMap(germanHolidays).map(({ date, name }) => [date, name]))

function Holidays({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const [date, setDate] = useState('')
  const now = new Date().getFullYear()
  const national = [now, now + 1].flatMap(germanHolidays).map((entry) => entry.date)
  const missing = national.filter((entry) => !value.includes(entry))
  const years = [...new Set(value.map((entry) => Number(entry.slice(0, 4))))].sort()
  const names = holidayNames(years)
  const put = (list: string[]) => onChange([...new Set([...value, ...list])].sort())
  const add = () => {
    if (!date) return
    put([date])
    setDate('')
  }
  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium">{t('Feiertage')}</p>
        <div className="flex flex-wrap gap-2">
          {missing.length > 0 && (
            <Button size="sm" onClick={() => put(national)}>
              {t('Bundesweite Feiertage übernehmen')}
            </Button>
          )}
          {value.length > 0 && (
            <Button size="sm" variant="ghost" onClick={() => onChange([])}>
              {t('Alle entfernen')}
            </Button>
          )}
        </div>
      </div>
      {years.map((year) => (
        <div key={year} className="mt-3">
          <p className="text-xs text-faint tabular-nums">{year}</p>
          <ul className="mt-1 grid gap-x-8 sm:grid-cols-2">
            {value
              .filter((entry) => entry.startsWith(String(year)))
              .map((entry) => (
                <li key={entry} className="group flex h-8 items-center gap-3 text-sm touch:h-10">
                  <span className="w-17 shrink-0 text-dim tabular-nums">{short.format(new Date(entry))}</span>
                  <span className="min-w-0 flex-1 truncate">{names.get(entry) ?? t('Eigener freier Tag')}</span>
                  <IconButton
                    label={`${names.get(entry) ?? t('Eigener freier Tag')} entfernen`}
                    size="xs"
                    onClick={() => onChange(value.filter((other) => other !== entry))}
                  >
                    <X />
                  </IconButton>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {!value.length && (
        <p className="mt-2 text-sm text-pretty text-dim">{t('Noch keine eingetragen. An Feiertagen stehen alle Fristen still.')}</p>
      )}
      <div className="mt-3 flex items-center gap-2">
        <Input
          type="date"
          size="sm"
          aria-label={t('Eigener freier Tag')}
          value={date}
          min={`${now}-01-01`}
          onChange={(event) => setDate(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            add()
          }}
          className="w-40"
        />
        <Button icon={<Plus />} disabled={!date} onClick={add}>
          {t('Tag hinzufügen')}
        </Button>
      </div>
    </div>
  )
}

export function HoursCard({ form }: { form: Form<BusinessHours> }) {
  const { values, set, errors } = form
  const change = (index: number, day: DayHours) => set({ days: values.days.map((entry, position) => (position === index ? day : entry)) })
  const first = values.days.find((day) => day.open)
  const uneven = values.days.some((day) => day.open && first && (day.from !== first.from || day.to !== first.to))
  const blocked = values.enabled && !values.days.every(isValidDay)
  const errorOf = (index: number) => errors[`hours.days.${index}.to`] ?? errors[`hours.days.${index}.from`]
  return (
    <SettingsCard
      title={t('Geschäftszeiten')}
      description={t('Außerhalb dieser Zeiten stehen alle Fristen still.')}
      onSubmit={() => void form.submit()}
      footer={
        <SaveBar
          form={form}
          blocked={blocked}
          hint={t('Gilt für alle neuen Fristen. Laufende rechnet Solva beim nächsten Ereignis im Ticket neu.')}
        />
      }
    >
      <SwitchRow
        className="border-y"
        label={t('Nur zu Geschäftszeiten zählen')}
        hint={t('Ausgeschaltet laufen Fristen rund um die Uhr, auch nachts und am Wochenende.')}
        checked={values.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      {values.enabled && (
        <>
          <ul className="divide-y border-b">
            {weekdays().map((name, index) => (
              <DayRow key={name} name={name} day={values.days[index]!} error={errorOf(index)} onChange={(day) => change(index, day)} />
            ))}
          </ul>
          {uneven && first && (
            <Button
              size="sm"
              variant="ghost"
              className="mt-2 -ml-2.5"
              onClick={() => set({ days: values.days.map((day) => (day.open ? { ...day, from: first.from, to: first.to } : day)) })}
            >
              {t('{from} bis {to} Uhr für alle offenen Tage übernehmen', { from: first.from, to: first.to })}
            </Button>
          )}
          <Field label={t('Zeitzone')} className="mt-6" error={errors['hours.timezone']}>
            <ZonePicker value={values.timezone} onChange={(timezone) => set({ timezone })} />
          </Field>
          <Holidays value={values.holidays} onChange={(holidays) => set({ holidays })} />
        </>
      )}
    </SettingsCard>
  )
}
