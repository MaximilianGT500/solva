import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

const SHAPE =
  'M4.5 5h15A2.500 2.500 0 0 1 22 7.500v2.100a2.400 2.400 0 0 0 0 4.800v2.100a2.500 2.500 0 0 1-2.500 2.500h-15A2.500 2.500 0 0 1 2 16.500v-2.100a2.400 2.400 0 0 0 0-4.800V7.500A2.500 2.500 0 0 1 4.500 5Z'

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn('size-6', className)} aria-hidden="true">
      <path d={SHAPE} fill="currentColor" />
      <path d="M15.500 7.600v8.800" stroke="var(--color-bg)" strokeWidth="1.500" strokeLinecap="round" strokeDasharray=".01 2.930" />
    </svg>
  )
}

export function TicketOutline({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <span className={cn('relative inline-flex h-16 w-28 items-center justify-center', className)}>
      <svg viewBox="0 0 112 64" className="absolute inset-0 size-full" fill="none" aria-hidden="true">
        <path
          d="M10 1h92a9 9 0 0 1 9 9v12a10 10 0 0 0 0 20v12a9 9 0 0 1-9 9H10a9 9 0 0 1-9-9V42a10 10 0 0 0 0-20V10a9 9 0 0 1 9-9Z"
          stroke="var(--color-line-strong)"
          strokeWidth="1.500"
          fill="var(--color-raised)"
        />
        <path d="M80 6v52" stroke="var(--color-line-strong)" strokeWidth="1.500" strokeDasharray="3 4" />
      </svg>
      <span className="relative flex items-center gap-3 text-faint">{children}</span>
    </span>
  )
}

export function TicketStub({ id, className }: { id: number; className?: string }) {
  return (
    <span
      className={cn(
        'ticket-shape inline-flex h-5.5 shrink-0 items-center rounded-[5px] bg-active px-2.5 font-mono text-xs text-fg tabular-nums',
        className,
      )}
    >
      {id}
    </span>
  )
}
