import { t } from '#shared/text.ts'
import { Link } from '@tanstack/react-router'
import { spanText } from '@/lib/duration.ts'
import { useNow } from '@/lib/hooks.ts'
import { useStore } from '@/lib/store.ts'
import { elapsed, timer } from '@/lib/timer.ts'

export function TimerBadge({ onNavigate }: { onNavigate?: () => void }) {
  const running = useStore(timer)
  const now = useNow()
  if (!running) return null
  return (
    <Link
      to="/tickets/$id"
      params={{ id: String(running.ticket) }}
      search={{}}
      onClick={onNavigate}
      className="mx-2.5 mb-2 flex items-center gap-2 rounded-md border bg-raised px-2.5 py-2 text-xs text-dim hover:text-fg"
    >
      <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-green" />
      <span className="min-w-0 flex-1 truncate">{t('Zeit läuft: Ticket {id}', { id: running.ticket })}</span>
      <span className="tabular-nums">{spanText(elapsed(running.since, now))}</span>
    </Link>
  )
}
