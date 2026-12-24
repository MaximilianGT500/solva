import { VIEW_LABELS, type BuiltinView } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import { Dialog } from '@base-ui/react/dialog'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Command as Cmdk } from 'cmdk'
import {
  BarChart3,
  BookOpen,
  Building2,
  CornerDownLeft,
  Inbox,
  Keyboard,
  Search,
  Settings,
  SquareKanban,
  SquarePen,
  UserRound,
  Users,
  Zap,
} from 'lucide-react'
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { useDebounced } from '@/lib/hooks.ts'
import { searchQuery, useBootstrap, useIsAdmin } from '@/lib/queries.ts'
import { useStore } from '@/lib/store.ts'
import { help, openNewTicket, pageCommands, palette } from '@/lib/ui.ts'
import { StatusIcon, Time } from '../status.tsx'
import { Keys } from '../ui/kbd.tsx'
import { Spinner } from '../ui/button.tsx'

function Excerpt({ text }: { text: string }) {
  const parts = text.split(/[\u0001\u0002]/)
  return parts.map((part, index) =>
    index % 2 ? (
      <mark key={index} className="bg-transparent font-medium text-fg">
        {part}
      </mark>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  )
}

interface EntryProps {
  value: string
  icon?: ReactNode
  keys?: string
  aside?: ReactNode
  keywords?: string[]
  onSelect: () => void
  children: ReactNode
}

const Entry = ({ value, icon, keys, aside, keywords, onSelect, children }: EntryProps) => (
  <Cmdk.Item
    value={value}
    keywords={keywords}
    onSelect={onSelect}
    className="row-item min-h-10 cursor-pointer px-3 data-[selected=true]:bg-active"
  >
    {icon && <span className="flex size-4 shrink-0 items-center justify-center text-dim [&_svg]:size-4">{icon}</span>}
    <span className="min-w-0 flex-1">{children}</span>
    {aside}
    {keys && <Keys combo={keys} className="touch:hidden" />}
  </Cmdk.Item>
)

const groupClass =
  '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-faint'

export function CommandPalette() {
  const open = useStore(palette)
  const page = useStore(pageCommands)
  const navigate = useNavigate()
  const isAdmin = useIsAdmin()
  const { views } = useBootstrap()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState('')
  const term = useDebounced(query, 120)
  const { data, isFetching } = useQuery(searchQuery(term))
  const searching = query.trim().length > 1
  const first =
    !searching || !data
      ? ''
      : data.tickets[0]
        ? `hit:ticket:${data.tickets[0].id}`
        : data.contacts[0]
          ? `hit:contact:${data.contacts[0].id}`
          : ''
  useEffect(() => {
    if (first) setActive(first)
  }, [first, term])
  const run = (action: () => void) => () => {
    palette.set(false)
    setQuery('')
    action()
  }
  const go = (to: string, search: Record<string, string> = {}) => run(() => void navigate({ to, search: search as never }))
  const change = (next: boolean) => {
    palette.set(next)
    if (!next) setQuery('')
  }
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/60 transition-opacity duration-120 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed inset-x-3 top-3 z-50 mx-auto max-w-2xl overflow-hidden rounded-xl bg-raised shadow-popup outline-none transition-[opacity,transform] duration-120 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 sm:top-[12vh]">
          <Dialog.Title className="sr-only">{t('Suche und Befehle')}</Dialog.Title>
          <Cmdk
            label={t('Suche und Befehle')}
            loop
            value={active}
            onValueChange={setActive}
            filter={(value, text, keywords) => {
              if (value.startsWith('hit:')) return 1
              const haystack = `${value} ${keywords?.join(' ') ?? ''}`.toLowerCase()
              return text
                .toLowerCase()
                .split(/\s+/)
                .every((word) => haystack.includes(word))
                ? 1
                : 0
            }}
          >
            <div className="flex h-13 items-center gap-3 border-b px-4">
              {isFetching && searching ? <Spinner className="text-dim" /> : <Search className="size-4 text-dim" />}
              <Cmdk.Input
                value={query}
                onValueChange={setQuery}
                placeholder={t('Tickets, Kunden oder Befehl suchen')}
                className="h-full min-w-0 flex-1 bg-transparent text-lg outline-none"
              />
              <Keys combo="escape" />
            </div>
            <Cmdk.List className="scroll-area max-h-[min(26rem,65dvh)] p-1.5">
              <Cmdk.Empty className="px-3 py-10 text-center text-sm text-dim">
                {isFetching ? t('Suche läuft …') : t('Nichts zu „{query}“ gefunden.', { query })}
              </Cmdk.Empty>
              {searching && data && data.tickets.length > 0 && (
                <Cmdk.Group heading={t('Tickets')} className={groupClass}>
                  {data.tickets.map((hit) => (
                    <Entry
                      key={hit.id}
                      value={`hit:ticket:${hit.id}`}
                      icon={<StatusIcon status={hit.status} label />}
                      aside={<Time value={hit.lastMessageAt} className="text-xs text-faint" />}
                      onSelect={run(() => void navigate({ to: '/tickets/$id', params: { id: String(hit.id) }, search: {} }))}
                    >
                      <span className="flex items-baseline gap-2">
                        <span className="font-mono text-xs text-faint tabular-nums">{hit.id}</span>
                        <span className="truncate">{hit.subject}</span>
                      </span>
                      <span className="block truncate text-xs text-dim">
                        {hit.contact}
                        {hit.excerpt && (
                          <span className="text-faint">
                            : <Excerpt text={hit.excerpt} />
                          </span>
                        )}
                      </span>
                    </Entry>
                  ))}
                  <Entry value="hit:all" icon={<CornerDownLeft />} onSelect={go('/tickets', { view: 'all', q: query.trim() })}>
                    {t('Alle Treffer für „{query}“ anzeigen', { query: query.trim() })}
                  </Entry>
                </Cmdk.Group>
              )}
              {searching && data && data.contacts.length > 0 && (
                <Cmdk.Group heading={t('Kunden')} className={groupClass}>
                  {data.contacts.map((contact) => (
                    <Entry
                      key={contact.id}
                      value={`hit:contact:${contact.id}`}
                      icon={<UserRound />}
                      onSelect={run(() => void navigate({ to: '/kunden/$id', params: { id: String(contact.id) } }))}
                    >
                      {contact.name} <span className="text-dim">{contact.email}</span>
                    </Entry>
                  ))}
                </Cmdk.Group>
              )}
              {searching && data && data.organizations.length > 0 && (
                <Cmdk.Group heading={t('Organisationen')} className={groupClass}>
                  {data.organizations.map((entry) => (
                    <Entry
                      key={entry.id}
                      value={`hit:organization:${entry.id}`}
                      icon={<Building2 />}
                      onSelect={run(() => void navigate({ to: '/organisationen/$id', params: { id: String(entry.id) } }))}
                    >
                      {entry.name}
                    </Entry>
                  ))}
                </Cmdk.Group>
              )}
              {page && page.commands.length > 0 && (
                <Cmdk.Group heading={page.heading} className={groupClass}>
                  {page.commands.map((command) => (
                    <Entry
                      key={command.id}
                      value={command.label}
                      icon={command.icon ?? <Zap />}
                      keys={command.keys}
                      keywords={command.keywords ? [command.keywords] : []}
                      onSelect={run(command.run)}
                    >
                      {command.label}
                    </Entry>
                  ))}
                </Cmdk.Group>
              )}
              <Cmdk.Group heading={t('Aktionen')} className={groupClass}>
                <Entry
                  value={t('Neues Ticket schreiben')}
                  icon={<SquarePen />}
                  keys="c"
                  keywords={['erstellen mail verfassen']}
                  onSelect={run(() => openNewTicket())}
                >
                  {t('Neues Ticket')}
                </Entry>
                <Entry
                  value={t('Tastenkürzel anzeigen')}
                  icon={<Keyboard />}
                  keys="?"
                  keywords={['shortcuts hilfe']}
                  onSelect={run(() => help.set(true))}
                >
                  {t('Tastenkürzel anzeigen')}
                </Entry>
              </Cmdk.Group>
              <Cmdk.Group heading={t('Gehe zu')} className={groupClass}>
                {(Object.keys(VIEW_LABELS) as BuiltinView[]).map((view) => (
                  <Entry
                    key={view}
                    value={t('Gehe zu {view}', { view: VIEW_LABELS[view] })}
                    icon={<Inbox />}
                    onSelect={go('/tickets', { view })}
                  >
                    {VIEW_LABELS[view]}
                  </Entry>
                ))}
                {views.map((view) => (
                  <Entry
                    key={view.id}
                    value={t('Gehe zu Ansicht {name} {id}', { name: view.name, id: view.id })}
                    icon={<Inbox />}
                    onSelect={go('/tickets', { saved: String(view.id) })}
                  >
                    {view.name}
                  </Entry>
                ))}
                <Entry value={t('Gehe zu Board')} icon={<SquareKanban />} keywords={['kanban spalten']} onSelect={go('/board')}>
                  {t('Board')}
                </Entry>
                <Entry value={t('Gehe zu Hilfecenter')} icon={<BookOpen />} keywords={['artikel anleitung faq']} onSelect={go('/artikel')}>
                  {t('Hilfecenter')}
                </Entry>
                <Entry value={t('Gehe zu Kunden')} icon={<Users />} onSelect={go('/kunden')}>
                  {t('Kunden')}
                </Entry>
                <Entry value={t('Gehe zu Organisationen')} icon={<Building2 />} onSelect={go('/organisationen')}>
                  {t('Organisationen')}
                </Entry>
                <Entry value={t('Gehe zu Berichte')} icon={<BarChart3 />} keywords={['statistik auswertung']} onSelect={go('/berichte')}>
                  {t('Berichte')}
                </Entry>
                <Entry
                  value={t('Gehe zu Profil')}
                  icon={<Settings />}
                  keywords={['einstellungen signatur']}
                  onSelect={go('/einstellungen/profil')}
                >
                  {t('Profil')}
                </Entry>
                {isAdmin && (
                  <Entry
                    value={t('Gehe zu Postfächer')}
                    icon={<Settings />}
                    keywords={['einstellungen imap smtp verbinden konto']}
                    onSelect={go('/einstellungen/postfaecher')}
                  >
                    {t('Postfächer')}
                  </Entry>
                )}
              </Cmdk.Group>
            </Cmdk.List>
          </Cmdk>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
