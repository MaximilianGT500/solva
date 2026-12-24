import { t } from '#shared/text.ts'
import { Outlet, useNavigate, useRouterState } from '@tanstack/react-router'
import { lazy, Suspense, useCallback, useEffect } from 'react'
import { SettingsNav } from '@/features/settings/nav.tsx'
import { cn } from '@/lib/cn.ts'
import { useShortcuts, useWide } from '@/lib/hooks.ts'
import { useLive } from '@/lib/live.ts'
import { useStore } from '@/lib/store.ts'
import { drawer, help, openNewTicket, palette, sidebarHidden } from '@/lib/ui.ts'
import { Sheet } from '../ui/dialog.tsx'
import { CommandPalette } from './command-palette.tsx'
import { PageLoading } from './loading.tsx'
import { ShortcutsDialog } from './shortcuts-dialog.tsx'
import { Sidebar } from './sidebar.tsx'

const ticketPage = () => import('@/features/ticket/page.tsx')
const NewTicketDialog = lazy(() =>
  import('@/features/ticket/new-ticket-dialog.tsx').then((module) => ({ default: module.NewTicketDialog })),
)

export function AppShell() {
  const navigate = useNavigate()
  const wide = useWide()
  const hidden = useStore(sidebarHidden)
  const drawerOpen = useStore(drawer)
  const settings = useRouterState({ select: (state) => state.location.pathname.startsWith('/einstellungen') })
  const open = useCallback((id: number) => void navigate({ to: '/tickets/$id', params: { id: String(id) }, search: {} }), [navigate])
  useLive(open)
  useEffect(() => void ticketPage(), [])
  const view = (name: string) => () => void navigate({ to: '/tickets', search: { view: name } })
  useShortcuts({
    'mod+k': () => palette.set(!palette.get()),
    '?': () => help.set(true),
    c: () => openNewTicket(),
    '[': () => (wide ? sidebarHidden.set(!hidden) : drawer.set(!drawerOpen)),
    'g m': view('mine'),
    'g u': view('unassigned'),
    'g o': view('open'),
    'g w': view('pending'),
    'g k': () => void navigate({ to: '/kunden' }),
    'g b': () => void navigate({ to: '/berichte' }),
    'g e': () => void navigate({ to: '/einstellungen/profil' }),
  })
  const nav = settings ? <SettingsNav /> : <Sidebar />
  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden">
      <a
        href="#inhalt"
        className="sr-only z-60 rounded-md bg-fg px-3 py-2 text-sm font-medium text-black focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t('Zum Inhalt springen')}
      </a>
      {wide ? (
        <aside data-print="hide" className={cn('w-60 shrink-0 border-r', hidden && 'hidden')}>
          {nav}
        </aside>
      ) : (
        <Sheet open={drawerOpen} onOpenChange={drawer.set} side="left" title={t('Navigation')}>
          {nav}
        </Sheet>
      )}
      <div id="inhalt" tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col outline-none">
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </div>
      <CommandPalette />
      <ShortcutsDialog />
      <Suspense fallback={null}>
        <NewTicketDialog />
      </Suspense>
    </div>
  )
}
