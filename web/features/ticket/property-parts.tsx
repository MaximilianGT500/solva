import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

export const Section = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section className="border-b px-4 py-3.5 last:border-0">
    <div className="mb-1.5 flex h-6 items-center justify-between">
      <h2 className="text-xs font-medium text-faint">{title}</h2>
      {action}
    </div>
    {children}
  </section>
)

export const Row = ({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) => (
  <div className="flex min-h-8 items-center gap-3">
    <dt className={cn('shrink-0 text-sm text-dim', wide ? 'w-28 wrap-anywhere hyphens-auto' : 'w-20')}>{label}</dt>
    <dd className="min-w-0 flex-1">{children}</dd>
  </div>
)

export const Value = ({ children, className, ...props }: ComponentProps<'button'>) => (
  <button
    type="button"
    className={cn(
      '-ml-2 flex min-h-7 max-w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-hover data-popup-open:bg-active touch:min-h-10',
      className,
    )}
    {...props}
  >
    {children}
  </button>
)
