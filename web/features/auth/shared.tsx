import type { ReactNode } from 'react'
import type { AppState } from '#shared/types.ts'
import { LanguageSwitch } from '@/components/language-select.tsx'
import { LogoMark } from '@/components/logo.tsx'
import { CenterStage, TicketCard } from '@/components/ticket-card.tsx'
import { useTitle } from '@/lib/hooks.ts'
import { queryClient, stateQuery, useAppState } from '@/lib/queries.ts'

export const adoptState = (state: AppState) => queryClient.setQueryData(stateQuery.queryKey, state)

export function AuthFrame({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  const { workspace } = useAppState()
  useTitle(`${title} – ${workspace}`)
  return (
    <CenterStage>
      <TicketCard
        stub={
          <div className="flex items-center gap-3 py-5 sm:h-full sm:flex-col sm:justify-between sm:py-8">
            <LogoMark className="size-7" />
            <span className="max-w-60 truncate text-sm font-medium text-dim sm:max-h-52 sm:rotate-180 sm:[writing-mode:vertical-rl]">
              {workspace}
            </span>
          </div>
        }
      >
        <h1 className="text-2xl font-semibold">{title}</h1>
        {description && <p className="mt-1.5 text-base text-pretty text-dim">{description}</p>}
        <div className="mt-7">{children}</div>
      </TicketCard>
      <LanguageSwitch />
    </CenterStage>
  )
}
