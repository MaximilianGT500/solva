import { PRIORITY_LABELS, STATUS_LABELS, type Priority, type Status, type TagColor } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import type { SlaState, Tag } from '#shared/types.ts'
import { X } from 'lucide-react'
import { cn } from '@/lib/cn.ts'
import { compactSpan, fullDate, relative, shortTime } from '@/lib/format.ts'
import { useNow } from '@/lib/hooks.ts'
import { Tip } from './ui/tooltip.tsx'

const STATUS_TONES: Record<Status, string> = {
  new: 'text-blue',
  open: 'text-amber',
  pending: 'text-purple',
  hold: 'text-dim',
  solved: 'text-green',
  closed: 'text-faint',
}

export function StatusIcon({ status, className, label }: { status: Status; className?: string; label?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn('size-4 shrink-0', STATUS_TONES[status], className)}
      role={label ? 'img' : undefined}
      aria-label={label ? STATUS_LABELS[status] : undefined}
      aria-hidden={label ? undefined : true}
      fill="none"
    >
      {status === 'solved' ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="m5 8.200 2.100 2.100L11.200 6" stroke="#000" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <circle
          cx="8"
          cy="8"
          r="6.200"
          stroke="currentColor"
          strokeWidth="1.600"
          strokeDasharray={status === 'new' ? '2.200 1.695' : undefined}
        />
      )}
      {status === 'new' && <circle cx="8" cy="8" r="2" fill="currentColor" />}
      {status === 'open' && <path d="M8 4.200a3.800 3.800 0 0 1 0 7.600Z" fill="currentColor" />}
      {status === 'pending' && (
        <path d="M8 4.800V8l2.200 1.400" stroke="currentColor" strokeWidth="1.600" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {status === 'hold' && (
        <path d="M6.500 5.900v4.200M9.500 5.900v4.200" stroke="currentColor" strokeWidth="1.600" strokeLinecap="round" />
      )}
      {status === 'closed' && <path d="M5.400 8h5.200" stroke="currentColor" strokeWidth="1.600" strokeLinecap="round" />}
    </svg>
  )
}

export function StatusLabel({ status, className }: { status: Status; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-sm whitespace-nowrap', className)}>
      <StatusIcon status={status} />
      {STATUS_LABELS[status]}
    </span>
  )
}

const BARS: Record<Priority, number> = { low: 1, normal: 2, high: 3, urgent: 3 }

export function PriorityIcon({ priority, className, label }: { priority: Priority; className?: string; label?: boolean }) {
  const tone = { low: 'text-faint', normal: 'text-dim', high: 'text-fg', urgent: 'text-red' }[priority]
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn('size-4 shrink-0', tone, className)}
      role={label ? 'img' : undefined}
      aria-label={label ? t('Priorität {priority}', { priority: PRIORITY_LABELS[priority] }) : undefined}
      aria-hidden={label ? undefined : true}
      fill="currentColor"
    >
      {priority === 'urgent' ? (
        <path
          fillRule="evenodd"
          d="M4 1h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V4a3 3 0 0 1 3-3Zm3.100 3 .25 5h1.300l.25-5H7.100ZM8 10.600a.95.95 0 1 0 0 1.900.95.95 0 0 0 0-1.900Z"
        />
      ) : (
        [0, 1, 2].map((index) => (
          <rect
            key={index}
            x={2 + index * 4.5}
            y={9.5 - index * 3.5}
            width="3"
            height={4.5 + index * 3.5}
            rx="1"
            fillOpacity={index < BARS[priority] ? 1 : 0.25}
          />
        ))
      )}
    </svg>
  )
}

export const TAG_DOTS: Record<TagColor, string> = {
  gray: 'bg-dim',
  blue: 'bg-blue',
  purple: 'bg-purple',
  pink: 'bg-pink',
  red: 'bg-red',
  amber: 'bg-amber',
  green: 'bg-green',
  teal: 'bg-teal',
}

export const TagDot = ({ color, className }: { color: TagColor; className?: string }) => (
  <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', TAG_DOTS[color], className)} />
)

export function TagChip({ tag, onRemove, className }: { tag: Tag; onRemove?: () => void; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5.5 max-w-44 items-center gap-1.5 rounded-full border px-2 text-xs whitespace-nowrap text-dim',
        className,
      )}
    >
      <TagDot color={tag.color} />
      <span className="truncate">{tag.name}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('{name} entfernen', { name: tag.name })}
          className="tap -mr-1 rounded-full p-0.5 hover:bg-active hover:text-fg"
        >
          <X className="size-3" />
        </button>
      )}
    </span>
  )
}

function nextDeadline(sla: SlaState) {
  const options = [
    sla.replyDue === null ? null : { kind: 'reply' as const, due: sla.replyDue },
    sla.solveDue === null ? null : { kind: 'solve' as const, due: sla.solveDue },
  ].filter((entry) => entry !== null)
  return options.sort((left, right) => left.due - right.due)[0] ?? null
}

export function SlaChip({ sla, className }: { sla: SlaState; className?: string }) {
  const now = useNow()
  const next = nextDeadline(sla)
  if (!next) return null
  const left = next.due - now
  const late = left < 0
  const soon = left < 60 * 60_000
  const what = next.kind === 'reply' ? t('Antwort') : t('Lösung')
  return (
    <Tip
      label={
        late
          ? t('{what} war fällig am {due}', { what, due: fullDate(next.due) })
          : t('{what} fällig am {due}', { what, due: fullDate(next.due) })
      }
    >
      <span
        className={cn(
          'inline-flex h-5.5 items-center gap-1 rounded-full text-xs whitespace-nowrap tabular-nums',
          late ? 'bg-red-soft px-2 text-red' : soon ? 'bg-amber-soft px-2 text-amber' : 'px-1 text-faint',
          className,
        )}
      >
        <svg
          viewBox="0 0 12 12"
          className="size-3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.300"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="6" cy="6" r="4.700" />
          <path d="M6 3.600V6l1.600 1" />
        </svg>
        {late ? t('{left} zu spät', { left: compactSpan(left) }) : compactSpan(left)}
      </span>
    </Tip>
  )
}

export function Time({ value, mode = 'short', className }: { value: number; mode?: 'short' | 'relative'; className?: string }) {
  const now = useNow()
  return (
    <time dateTime={new Date(value).toISOString()} title={fullDate(value)} className={cn('whitespace-nowrap tabular-nums', className)}>
      {mode === 'short' ? shortTime(value, now) : relative(value, now)}
    </time>
  )
}
