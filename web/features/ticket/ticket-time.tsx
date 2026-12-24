import { t } from '#shared/text.ts'
import type { TicketDetail, TimeEntry } from '#shared/types.ts'
import { useQueryClient } from '@tanstack/react-query'
import { Play, Plus, Square, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Time } from '@/components/status.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/field.tsx'
import { api, errorText } from '@/lib/api.ts'
import { HOUR, parseDuration, spanText } from '@/lib/duration.ts'
import { useNow } from '@/lib/hooks.ts'
import { useIsAdmin, useMe } from '@/lib/queries.ts'
import { useStore } from '@/lib/store.ts'
import { elapsed, startTimer, timer } from '@/lib/timer.ts'
import { Section } from './property-parts.tsx'

const WORKDAY = 8 * HOUR

function useTimeChange(ticketId: number) {
  const client = useQueryClient()
  return async (work: () => Promise<unknown>) => {
    try {
      await work()
      await client.invalidateQueries({ queryKey: ['ticket', ticketId] })
      return true
    } catch (error) {
      toast.error(errorText(error))
      return false
    }
  }
}

function TimeForm({ ticketId, start, close }: { ticketId: number; start: string; close: (saved: boolean) => void }) {
  const change = useTimeChange(ticketId)
  const [text, setText] = useState(start)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const minutes = parseDuration(text, WORKDAY, 'minutes')
  const submit = async () => {
    if (!minutes || busy) return
    setBusy(true)
    const saved = await change(() => api.post(`/tickets/${ticketId}/time`, { minutes, note: note.trim() }))
    setBusy(false)
    if (saved) close(true)
  }
  return (
    <form
      noValidate
      className="mt-1 mb-2 grid gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2">
        <Input
          autoFocus
          size="sm"
          autoComplete="off"
          aria-label={t('Dauer')}
          aria-invalid={(text.trim() !== '' && !minutes) || undefined}
          placeholder={t('30 Min.')}
          value={text}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setText(event.target.value)}
        />
        <Input
          size="sm"
          maxLength={500}
          autoComplete="off"
          aria-label={t('Wofür?')}
          placeholder={t('Wofür?')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>
      <div className="flex gap-1.5">
        <Button type="submit" size="sm" variant="primary" disabled={!minutes} loading={busy}>
          {t('Eintragen')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => close(false)}>
          {t('Abbrechen')}
        </Button>
      </div>
    </form>
  )
}

function Entry({ ticketId, entry }: { ticketId: number; entry: TimeEntry }) {
  const me = useMe()
  const isAdmin = useIsAdmin()
  const change = useTimeChange(ticketId)
  return (
    <li className="group flex min-h-7 items-baseline gap-2 py-0.5 text-sm">
      <span className="shrink-0 tabular-nums">{spanText(entry.minutes)}</span>
      <span className="min-w-0 flex-1 text-dim [overflow-wrap:anywhere]">{entry.note || entry.user?.name}</span>
      <Time value={entry.createdAt} className="text-xs text-faint" />
      {(isAdmin || entry.user?.id === me.id) && (
        <IconButton
          size="xs"
          label={t('Zeiteintrag löschen')}
          className="-mr-1.5 self-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 touch:opacity-100"
          onClick={() => void change(() => api.delete(`/tickets/${ticketId}/time/${entry.id}`))}
        >
          <X />
        </IconButton>
      )}
    </li>
  )
}

export function TimeSection({ ticket }: { ticket: TicketDetail }) {
  const running = useStore(timer)
  const now = useNow()
  const [start, setStart] = useState<string | null>(null)
  const here = running?.ticket === ticket.id ? running : null
  const total = ticket.time.reduce((sum, entry) => sum + entry.minutes, 0)
  const stop = () => {
    if (here) setStart(spanText(elapsed(here.since)))
  }
  const close = (saved: boolean) => {
    setStart(null)
    if (saved && here) timer.set(null)
  }
  return (
    <Section
      title={t('Zeit')}
      action={
        start === null && (
          <span className="flex items-center gap-1">
            {!running && (
              <Button variant="ghost" size="xs" icon={<Play />} onClick={() => startTimer(ticket.id)}>
                {t('Starten')}
              </Button>
            )}
            <IconButton size="xs" label={t('Zeit eintragen')} onClick={() => setStart('')}>
              <Plus />
            </IconButton>
          </span>
        )
      }
    >
      {here && start === null && (
        <div className="mb-1 flex min-h-8 items-center gap-2 text-sm">
          <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-green" />
          <span className="flex-1 tabular-nums">{t('Läuft seit {time}', { time: spanText(elapsed(here.since, now)) })}</span>
          <Button size="xs" variant="ghost" onClick={() => timer.set(null)}>
            {t('Verwerfen')}
          </Button>
          <Button size="xs" icon={<Square />} onClick={stop}>
            {t('Stoppen')}
          </Button>
        </div>
      )}
      {start !== null && <TimeForm key={start} ticketId={ticket.id} start={start} close={close} />}
      {ticket.time.length > 0 ? (
        <>
          <ul>
            {ticket.time.map((entry) => (
              <Entry key={entry.id} ticketId={ticket.id} entry={entry} />
            ))}
          </ul>
          {ticket.time.length > 1 && (
            <p className="mt-1 border-t pt-1.5 text-sm font-medium tabular-nums">{t('{time} insgesamt', { time: spanText(total) })}</p>
          )}
        </>
      ) : (
        !here && start === null && <p className="text-sm text-faint">{t('Noch keine Zeit erfasst')}</p>
      )}
    </Section>
  )
}
