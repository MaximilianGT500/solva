import { VIEW_LABELS, type BuiltinView } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Archive,
  BarChart3,
  Bookmark,
  BookOpen,
  Building2,
  CircleUser,
  Clock,
  Hand,
  Inbox,
  Keyboard,
  LogOut,
  Moon,
  PanelLeftClose,
  PauseCircle,
  Search,
  Settings,
  ShieldAlert,
  SquareKanban,
  SquarePen,
  Tickets,
  Trash2,
  UserRound,
  UserRoundX,
  Users,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { api } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { number } from '@/lib/format.ts'
import { connection } from '@/lib/live.ts'
import { bootstrapQuery, countsQuery, queryClient, stateQuery, useAppState, useBootstrap, useIsAdmin, useMe } from '@/lib/queries.ts'
import { persisted, useStore } from '@/lib/store.ts'
import { drawer, help, openNewTicket, palette, sidebarHidden } from '@/lib/ui.ts'
import { TimerBadge } from './timer-badge.tsx'
import { LogoMark } from '../logo.tsx'
import { IconButton } from '../ui/button.tsx'
import { Keys } from '../ui/kbd.tsx'
import { Menu } from '../ui/menu.tsx'
import { Avatar } from '../ui/misc.tsx'
import { NotificationsButton } from './notifications.tsx'

const views: { view: BuiltinView; icon: ReactNode }[] = [
  { view: 'mine', icon: <CircleUser /> },
  { view: 'unassigned', icon: <UserRoundX /> },
  { view: 'open', icon: <Inbox /> },
  { view: 'pending', icon: <Clock /> },
  { view: 'hold', icon: <PauseCircle /> },
  { view: 'snoozed', icon: <Moon /> },
  { view: 'solved', icon: <Archive /> },
]

const rare: { view: BuiltinView; icon: ReactNode }[] = [
  { view: 'all', icon: <Tickets /> },
  { view: 'spam', icon: <ShieldAlert /> },
  { view: 'trash', icon: <Trash2 /> },
]

const expanded = persisted('sidebar-more', false)

const itemClass =
  'group flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm text-dim transition-colors duration-75 hover:bg-hover hover:text-fg touch:h-10 [&_svg]:size-4 [&_svg]:shrink-0'

interface NavItemProps {
  icon: ReactNode
  label: string
  count?: number | undefined
  active: boolean
  strong?: boolean
  children?: never
}

const NavBody = ({ icon, label, count, active, strong }: NavItemProps) => (
  <>
    <span className={cn('flex', active ? 'text-fg' : 'text-faint group-hover:text-dim')}>{icon}</span>
    <span className="min-w-0 flex-1 truncate">{label}</span>
    {Boolean(count) && <span className={cn('text-xs tabular-nums', strong || active ? 'text-fg' : 'text-faint')}>{number(count!)}</span>}
  </>
)

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-px">
      <div className="flex h-7 items-center justify-between pl-2">
        <h2 className="text-xs font-medium text-faint">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

async function signOut() {
  await api.post('/auth/logout')
  queryClient.removeQueries({ queryKey: bootstrapQuery.queryKey })
  queryClient.clear()
  await queryClient.fetchQuery({ ...stateQuery, staleTime: 0 })
}

function UserMenu() {
  const me = useMe()
  const navigate = useNavigate()
  const setAway = async (away: boolean) => {
    await api.patch('/me', { away })
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: stateQuery.queryKey }),
      queryClient.invalidateQueries({ queryKey: bootstrapQuery.queryKey }),
    ])
  }
  return (
    <Menu
      side="top"
      className="min-w-56"
      trigger={
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-1.5 text-left hover:bg-hover data-popup-open:bg-active"
        >
          <Avatar name={me.name} size="sm" status={me.away ? 'away' : 'online'} />
          <span className="min-w-0 truncate text-sm font-medium">{me.name}</span>
        </button>
      }
      items={[
        { heading: me.email },
        { label: me.away ? t('Wieder da') : t('Auf abwesend stellen'), icon: <Moon />, onSelect: () => void setAway(!me.away) },
        { label: t('Profil'), icon: <UserRound />, onSelect: () => void navigate({ to: '/einstellungen/profil' }) },
        { label: t('Tastenkürzel'), icon: <Keyboard />, keys: '?', onSelect: () => help.set(true) },
        'separator',
        {
          label: t('Abmelden'),
          icon: <LogOut />,
          onSelect: () => void signOut().then(() => navigate({ to: '/anmelden' })),
        },
      ]}
    />
  )
}

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { workspace, demo } = useAppState()
  const { views: saved } = useBootstrap()
  const { data: counts } = useQuery(countsQuery)
  const more = useStore(expanded)
  const online = useStore(connection) === 'online'
  const isAdmin = useIsAdmin()
  const location = useRouterState({ select: (state) => state.location })
  const search = location.search as { view?: string; saved?: string }
  const inTickets = location.pathname === '/tickets' || location.pathname.startsWith('/tickets/')
  const activeView = inTickets && !search.saved ? (search.view ?? (location.pathname === '/tickets' ? 'open' : '')) : ''
  const go = () => {
    drawer.set(false)
    onNavigate?.()
  }
  const page = (to: string) => location.pathname === to || location.pathname.startsWith(`${to}/`)
  const viewLink = ({ view, icon }: (typeof views)[number]) => (
    <Link
      key={view}
      to="/tickets"
      search={{ view }}
      onClick={go}
      className={cn(itemClass, activeView === view && 'bg-active text-fg')}
      aria-current={activeView === view ? 'page' : undefined}
    >
      <NavBody
        icon={icon}
        label={VIEW_LABELS[view]}
        count={view === 'solved' || view === 'all' ? undefined : counts?.builtin[view]}
        active={activeView === view}
        strong={view === 'mine'}
      />
    </Link>
  )
  return (
    <nav aria-label={t('Hauptnavigation')} className="flex h-full min-h-0 flex-col">
      <div className="flex h-13 shrink-0 items-center gap-2 pr-2 pl-3.5">
        <LogoMark className="size-5.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate font-semibold tracking-tight">{workspace}</span>
        {demo && <span className="rounded-full border px-2 text-xs text-dim">{t('Demo')}</span>}
        <NotificationsButton />
      </div>
      <div className="flex gap-2 px-2.5 pt-1 pb-3">
        <button
          type="button"
          onClick={() => palette.set(true)}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line-strong bg-bg px-2 text-sm text-faint hover:border-[#4d4d4d] hover:text-dim touch:h-10"
        >
          <Search className="size-4 shrink-0" />
          <span className="flex-1 truncate text-left">{t('Suchen')}</span>
          <Keys combo="mod+k" className="touch:hidden" />
        </button>
        <IconButton
          label={t('Neues Ticket')}
          keys="c"
          variant="primary"
          onClick={() => {
            go()
            openNewTicket()
          }}
        >
          <SquarePen />
        </IconButton>
      </div>
      <div className="scroll-area flex min-h-0 flex-1 flex-col gap-5 px-2.5 pb-4">
        <Section title={t('Tickets')}>
          {views.map(viewLink)}
          {more && rare.map(viewLink)}
          <button type="button" className={itemClass} onClick={() => expanded.set(!more)} aria-expanded={more}>
            <span className="flex size-4 items-center justify-center text-faint" aria-hidden="true">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.500" strokeLinecap="round">
                {more ? <path d="M4 10l4-4 4 4" strokeLinejoin="round" /> : <path d="M3.500 8h.01M8 8h.01M12.500 8h.01" strokeWidth="2" />}
              </svg>
            </span>
            {more ? t('Weniger') : t('Mehr')}
          </button>
        </Section>
        {saved.length > 0 && (
          <Section title={t('Eigene Ansichten')}>
            {saved.map((view) => {
              const active = inTickets && search.saved === String(view.id)
              return (
                <Link
                  key={view.id}
                  to="/tickets"
                  search={{ saved: String(view.id) }}
                  onClick={go}
                  className={cn(itemClass, active && 'bg-active text-fg')}
                  aria-current={active ? 'page' : undefined}
                >
                  <NavBody icon={<Bookmark />} label={view.name} count={counts?.custom[view.id]} active={active} />
                </Link>
              )
            })}
          </Section>
        )}
        <Section title={t('Arbeitsbereich')}>
          <Link to="/board" onClick={go} className={cn(itemClass, page('/board') && 'bg-active text-fg')}>
            <NavBody icon={<SquareKanban />} label={t('Board')} active={page('/board')} />
          </Link>
          <Link to="/kunden" onClick={go} className={cn(itemClass, page('/kunden') && 'bg-active text-fg')}>
            <NavBody icon={<Users />} label={t('Kunden')} active={page('/kunden')} />
          </Link>
          <Link to="/organisationen" onClick={go} className={cn(itemClass, page('/organisationen') && 'bg-active text-fg')}>
            <NavBody icon={<Building2 />} label={t('Organisationen')} active={page('/organisationen')} />
          </Link>
          <Link to="/artikel" onClick={go} className={cn(itemClass, page('/artikel') && 'bg-active text-fg')}>
            <NavBody icon={<BookOpen />} label={t('Hilfecenter')} active={page('/artikel')} />
          </Link>
          <Link to="/berichte" onClick={go} className={cn(itemClass, page('/berichte') && 'bg-active text-fg')}>
            <NavBody icon={<BarChart3 />} label={t('Berichte')} active={page('/berichte')} />
          </Link>
          <Link
            to={isAdmin ? '/einstellungen/postfaecher' : '/einstellungen/profil'}
            onClick={go}
            className={cn(itemClass, page('/einstellungen') && 'bg-active text-fg')}
          >
            <NavBody icon={<Settings />} label={t('Einstellungen')} active={page('/einstellungen')} />
          </Link>
        </Section>
      </div>
      <TimerBadge onNavigate={go} />
      {!online && (
        <p role="status" className="mx-2.5 mb-2 flex items-center gap-2 rounded-md bg-amber-soft px-2.5 py-2 text-xs text-amber">
          <Hand className="size-3.5 shrink-0" />
          {t('Verbindung unterbrochen. Ich versuche es weiter.')}
        </p>
      )}
      <div className="flex items-center gap-1 border-t p-2">
        <UserMenu />
        <IconButton label={t('Seitenleiste ausblenden')} keys="[" className="hidden lg:inline-flex" onClick={() => sidebarHidden.set(true)}>
          <PanelLeftClose />
        </IconButton>
      </div>
    </nav>
  )
}
