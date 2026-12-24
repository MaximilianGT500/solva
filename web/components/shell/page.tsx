import { t } from '#shared/text.ts'
import { Link, type LinkProps } from '@tanstack/react-router'
import { ChevronLeft, PanelLeft } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { useWide } from '@/lib/hooks.ts'
import { useStore } from '@/lib/store.ts'
import { drawer, sidebarHidden } from '@/lib/ui.ts'
import { IconButton } from '../ui/button.tsx'
import { PageHeader } from '../ui/misc.tsx'

function MenuButton() {
  const wide = useWide()
  const hidden = useStore(sidebarHidden)
  if (wide && !hidden) return null
  return (
    <IconButton
      label={t('Seitenleiste einblenden')}
      keys="["
      className="-ml-1.5"
      onClick={() => (wide ? sidebarHidden.set(false) : drawer.set(true))}
    >
      <PanelLeft />
    </IconButton>
  )
}

export function TopBar({ menu = true, className, children }: { menu?: boolean; className?: string; children: ReactNode }) {
  return (
    <header data-print="hide" className={cn('flex h-13 shrink-0 items-center gap-2 border-b px-3 sm:px-4', className)}>
      {menu && <MenuButton />}
      {children}
    </header>
  )
}

interface PageProps {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  back?: Pick<LinkProps, 'to' | 'params' | 'search'> & { label: string }
  narrow?: boolean
  className?: string
  children: ReactNode
}

export function Page({ title, description, actions, back, narrow, className, children }: PageProps) {
  const wide = useWide()
  const hidden = useStore(sidebarHidden)
  return (
    <main className="scroll-area relative flex min-h-0 min-w-0 flex-1 flex-col">
      {(!wide || hidden) && (
        <div className="flex h-13 shrink-0 items-center border-b px-3 sm:px-4 lg:border-b-0">
          <MenuButton />
        </div>
      )}
      <div
        className={cn(
          'mx-auto w-full px-4 pt-6 pb-16 sm:px-8 sm:pt-10',
          wide && hidden && 'sm:pt-2',
          narrow ? 'max-w-3xl' : 'max-w-6xl',
          className,
        )}
      >
        {back && (
          <Link
            to={back.to}
            params={back.params as never}
            search={back.search as never}
            className="mb-3 -ml-1 inline-flex items-center gap-1 rounded text-sm text-dim hover:text-fg touch:mb-1 touch:min-h-10"
          >
            <ChevronLeft className="size-4" />
            {back.label}
          </Link>
        )}
        <PageHeader title={title} description={description} actions={actions} className="mb-8" />
        {children}
      </div>
    </main>
  )
}
