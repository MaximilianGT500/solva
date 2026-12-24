import type { ReactNode } from 'react'
import { LogoMark } from '@/components/logo.tsx'
import { CenterStage, TicketCard } from '@/components/ticket-card.tsx'
import { cn } from '@/lib/cn.ts'

const embedded = window.self !== window.top

interface PublicFrameProps {
  title: string
  description?: ReactNode
  workspace?: string | undefined
  children?: ReactNode
}

export const PublicBody = ({
  title,
  description,
  heading: Heading = 'h1',
  children,
}: Omit<PublicFrameProps, 'workspace'> & { heading?: 'h1' | 'h3' }) => (
  <>
    <Heading className="text-2xl font-semibold wrap-break-word">{title}</Heading>
    {description && <p className="mt-1.5 text-base text-pretty whitespace-pre-line text-dim">{description}</p>}
    {children && <div className="mt-7">{children}</div>}
  </>
)

export function PublicFrame({ workspace, ...body }: PublicFrameProps) {
  if (embedded) {
    return (
      <main className="scroll-area h-full px-4 py-6 sm:px-6">
        <PublicBody {...body} />
      </main>
    )
  }
  return (
    <CenterStage>
      <TicketCard stub={<Stub workspace={workspace} />}>
        <PublicBody {...body} />
      </TicketCard>
    </CenterStage>
  )
}

const Stub = ({ workspace, className }: { workspace?: string | undefined; className?: string }) => (
  <div className={cn('flex items-center gap-3 py-5 sm:h-full sm:flex-col sm:justify-between sm:py-8', className)}>
    <LogoMark className="size-7" />
    <span className="max-w-60 truncate text-sm font-medium text-dim sm:max-h-52 sm:rotate-180 sm:[writing-mode:vertical-rl]">
      {workspace}
    </span>
  </div>
)
