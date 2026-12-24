import { t } from '#shared/text.ts'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  ArrowLeft,
  BookOpen,
  Clock,
  Database,
  FormInput,
  History,
  KeyRound,
  Mail,
  ShieldCheck,
  SlidersHorizontal,
  Smile,
  Tag,
  Text,
  TextCursorInput,
  UserRound,
  Users,
  Webhook,
  Zap,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { useAppState, useIsAdmin } from '@/lib/queries.ts'
import { drawer } from '@/lib/ui.ts'
import { homepage, version } from '../../../package.json'

interface Entry {
  to: string
  label: string
  icon: ReactNode
  admin?: boolean
}

const settingsGroups: { title: string; entries: Entry[] }[] = [
  {
    title: t('Konto'),
    entries: [
      { to: '/einstellungen/profil', label: t('Profil'), icon: <UserRound /> },
      { to: '/einstellungen/sicherheit', label: t('Sicherheit'), icon: <ShieldCheck /> },
    ],
  },
  {
    title: t('Arbeitsbereich'),
    entries: [
      { to: '/einstellungen/postfaecher', label: t('Postfächer'), icon: <Mail />, admin: true },
      { to: '/einstellungen/allgemein', label: t('Allgemein'), icon: <SlidersHorizontal />, admin: true },
      { to: '/einstellungen/team', label: t('Team'), icon: <Users />, admin: true },
    ],
  },
  {
    title: t('Abläufe'),
    entries: [
      { to: '/einstellungen/textbausteine', label: t('Textbausteine'), icon: <Text /> },
      { to: '/einstellungen/tags', label: t('Tags'), icon: <Tag /> },
      { to: '/einstellungen/felder', label: t('Eigene Felder'), icon: <TextCursorInput />, admin: true },
      { to: '/einstellungen/regeln', label: t('Automatisierung'), icon: <Zap />, admin: true },
      { to: '/einstellungen/fristen', label: t('SLA und Zeiten'), icon: <Clock />, admin: true },
    ],
  },
  {
    title: t('Kundenkontakt'),
    entries: [
      { to: '/einstellungen/formular', label: t('Kontaktformular'), icon: <FormInput />, admin: true },
      { to: '/einstellungen/hilfecenter', label: t('Hilfecenter'), icon: <BookOpen />, admin: true },
      { to: '/einstellungen/umfrage', label: t('Zufriedenheit'), icon: <Smile />, admin: true },
    ],
  },
  {
    title: t('Technik'),
    entries: [
      { to: '/einstellungen/webhooks', label: t('Webhooks'), icon: <Webhook />, admin: true },
      { to: '/einstellungen/api', label: t('API-Schlüssel'), icon: <KeyRound />, admin: true },
      { to: '/einstellungen/daten', label: t('Daten'), icon: <Database />, admin: true },
      { to: '/einstellungen/protokoll', label: t('Protokoll'), icon: <History />, admin: true },
    ],
  },
]

function Version() {
  const { demo } = useAppState()
  const look = 'mt-auto flex min-h-7 items-center self-start rounded-md px-2 text-xs text-faint tabular-nums'
  if (demo) return <p className={look}>{t('Version {version}', { version })}</p>
  return (
    <a href={`${homepage}changelog/`} target="_blank" rel="noreferrer" className={cn(look, 'hover:text-fg touch:h-10')}>
      {t('Version {version}', { version })}
    </a>
  )
}

export function SettingsNav() {
  const isAdmin = useIsAdmin()
  const path = useRouterState({ select: (state) => state.location.pathname })
  const close = () => drawer.set(false)
  return (
    <nav aria-label={t('Einstellungen')} className="flex h-full min-h-0 flex-col">
      <div className="flex h-13 shrink-0 items-center px-2.5">
        <Link
          to="/tickets"
          search={{ view: 'open' }}
          onClick={close}
          className="flex h-8 items-center gap-2 rounded-md px-2 text-sm font-medium hover:bg-hover touch:h-10"
        >
          <ArrowLeft className="size-4 text-dim" />
          {t('Einstellungen')}
        </Link>
      </div>
      <div className="scroll-area flex min-h-0 flex-1 flex-col gap-5 px-2.5 pt-2 pb-6">
        {settingsGroups.map((group) => {
          const entries = group.entries.filter((entry) => isAdmin || !entry.admin)
          if (!entries.length) return null
          return (
            <section key={group.title} className="flex flex-col gap-px">
              <h2 className="flex h-7 items-center pl-2 text-xs font-medium text-faint">{group.title}</h2>
              {entries.map((entry) => {
                const active = path === entry.to || path.startsWith(`${entry.to}/`)
                return (
                  <Link
                    key={entry.to}
                    to={entry.to}
                    onClick={close}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-dim transition-colors duration-75 hover:bg-hover hover:text-fg touch:h-10 [&_svg]:size-4',
                      active && 'bg-active text-fg',
                    )}
                  >
                    <span className={active ? 'text-fg' : 'text-faint group-hover:text-dim'}>{entry.icon}</span>
                    {entry.label}
                  </Link>
                )
              })}
            </section>
          )
        })}
        <Version />
      </div>
    </nav>
  )
}
