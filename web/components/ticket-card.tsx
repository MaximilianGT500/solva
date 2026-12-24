import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

const notch = 'absolute size-6 rounded-full border border-line-strong bg-bg'

interface TicketCardProps {
  stub: ReactNode
  className?: string
  children: ReactNode
}

export function TicketCard({ stub, className, children }: TicketCardProps) {
  return (
    <div className={cn('relative flex w-full flex-col-reverse rounded-xl border border-line-strong bg-raised sm:flex-row', className)}>
      <div className="min-w-0 flex-1 p-6 sm:p-8">{children}</div>
      <div className="relative flex shrink-0 items-center justify-center border-b border-dashed border-line-strong sm:w-28 sm:border-b-0 sm:border-l">
        <span aria-hidden="true" className={cn(notch, '-bottom-3 -left-3 [clip-path:inset(0_0_0_50%)] sm:hidden')} />
        <span aria-hidden="true" className={cn(notch, '-right-3 -bottom-3 [clip-path:inset(0_50%_0_0)] sm:hidden')} />
        <span aria-hidden="true" className={cn(notch, '-top-3 -left-3 hidden [clip-path:inset(50%_0_0_0)] sm:block')} />
        <span aria-hidden="true" className={cn(notch, '-bottom-3 -left-3 hidden [clip-path:inset(0_0_50%_0)] sm:block')} />
        {stub}
      </div>
    </div>
  )
}

export function CenterStage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <main className="scroll-area relative flex h-full flex-col">
      <div
        aria-hidden="true"
        className="guides pointer-events-none absolute inset-0 [mask:radial-gradient(60rem_38rem_at_50%_40%,#000_10%,transparent_75%)]"
      />
      <div className={cn('relative m-auto w-full max-w-xl px-4 py-10', className)}>{children}</div>
    </main>
  )
}
