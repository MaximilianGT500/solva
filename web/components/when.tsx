import { locale, t } from '#shared/text.ts'
import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { fullDate } from '@/lib/format.ts'
import { Button } from './ui/button.tsx'
import { Dialog } from './ui/dialog.tsx'
import { Input } from './ui/field.tsx'

const HOUR = 3_600_000
const DAY = 24 * HOUR

const at = (time: number, hour: number) => new Date(time).setHours(hour, 0, 0, 0)
const precise = new Intl.DateTimeFormat(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export interface When {
  label: string
  time: number
}

function whenPresets(now = Date.now()): When[] {
  const weekday = (new Date(now).getDay() + 6) % 7
  const presets: When[] = []
  if (new Date(now).getHours() < 15) presets.push({ label: t('Später heute'), time: Math.ceil((now + 3 * HOUR) / HOUR) * HOUR })
  presets.push({ label: t('Morgen früh'), time: at(now + DAY, 9) })
  if (weekday < 4) presets.push({ label: t('Übermorgen'), time: at(now + 2 * DAY, 9) })
  presets.push({
    label: weekday === 6 ? t('Montag in einer Woche') : t('Nächsten Montag'),
    time: at(now + (weekday === 6 ? 8 : 7 - weekday) * DAY, 9),
  })
  presets.push({ label: t('In einem Monat'), time: at(now + 30 * DAY, 9) })
  return presets
}

const local = (time: number) => {
  const date = new Date(time)
  return new Date(time - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

interface WhenDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  action: string
  onPick: (time: number) => void
}

export function WhenDialog({ open, onOpenChange, title, description, action, onPick }: WhenDialogProps) {
  const [custom, setCustom] = useState('')
  const now = Date.now()
  const time = custom ? new Date(custom).getTime() : Number.NaN
  const pick = (value: number) => {
    onOpenChange(false)
    setCustom('')
    onPick(value)
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      size="sm"
      bodyClass="px-3 sm:px-3"
      onSubmit={() => time > now && pick(time)}
      footer={
        <div className="flex w-full flex-wrap items-center gap-2">
          <Input
            type="datetime-local"
            size="sm"
            aria-label={t('Eigener Zeitpunkt')}
            min={local(now)}
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            className="min-w-0 flex-1"
          />
          <Button type="submit" variant="primary" disabled={!(time > now)}>
            {action}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col">
        {whenPresets(now).map((preset, index) => (
          <button
            key={preset.label}
            type="button"
            data-autofocus={index === 0 ? '' : undefined}
            onClick={() => pick(preset.time)}
            title={fullDate(preset.time)}
            className="row-item min-h-10 px-3 hover:bg-hover focus-visible:bg-active"
          >
            <CalendarClock className="size-4 text-faint" />
            <span className="flex-1 text-left">{preset.label}</span>
            <span className="text-xs text-dim tabular-nums">{precise.format(preset.time)}</span>
          </button>
        ))}
      </div>
    </Dialog>
  )
}
