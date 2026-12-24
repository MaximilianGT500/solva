import { count, t } from '#shared/text.ts'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Building2, Download, Ellipsis, Upload, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { OrganizationPicker } from '@/components/pickers.tsx'
import { Page } from '@/components/shell/page.tsx'
import { Time } from '@/components/status.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Segmented } from '@/components/ui/controls.tsx'
import { SearchInput } from '@/components/ui/field.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar, Badge, Empty, LoadError, Skeleton } from '@/components/ui/misc.tsx'
import { download, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { number } from '@/lib/format.ts'
import { useDebounced } from '@/lib/hooks.ts'
import { contactsQuery } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { ImportDialog } from './import-dialog.tsx'
import { ContactDialog, LoadMore } from './shared.tsx'

export function CustomersPage() {
  usePageTitle(t('Kunden'))
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [sort, setSort] = useState<'recent' | 'name'>('recent')
  const [organization, setOrganization] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const q = useDebounced(text)
  const query = useInfiniteQuery(contactsQuery({ q, sort, organization }))
  const contacts = query.data?.pages.flatMap((page) => page.items) ?? []
  const total = query.data?.pages[0]?.total ?? 0
  const narrowed = Boolean(q || organization)
  return (
    <Page
      title={t('Kunden')}
      description={t('Alle, die dir schon geschrieben haben. Neue Absender kommen von selbst dazu.')}
      actions={
        <>
          <Menu
            align="end"
            trigger={
              <Button square aria-label={t('Weitere Aktionen')}>
                <Ellipsis />
              </Button>
            }
            items={[
              { label: t('Importieren'), icon: <Upload />, onSelect: () => setImporting(true) },
              {
                label: t('Als CSV exportieren'),
                icon: <Download />,
                onSelect: () => void download('/contacts/export', 'kunden.csv').catch((error: unknown) => toast.error(errorText(error))),
              },
            ]}
          />
          <Button variant="primary" icon={<UserPlus />} onClick={() => setCreating(true)}>
            {t('Kunde anlegen')}
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchInput value={text} onChange={setText} placeholder={t('Name, Adresse oder Organisation')} className="w-full sm:w-72" />
        <OrganizationPicker
          value={organization}
          onChange={setOrganization}
          trigger={
            <Button icon={<Building2 />} variant="secondary">
              {organization ? (contacts[0]?.organization?.name ?? t('Organisation')) : t('Alle Organisationen')}
            </Button>
          }
        />
        <Segmented
          label={t('Sortierung')}
          className="ml-auto"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'recent', label: t('Zuletzt aktiv') },
            { value: 'name', label: t('Name') },
          ]}
        />
      </div>
      {query.isError ? (
        <LoadError error={query.error} retry={() => void query.refetch()} />
      ) : !query.isPending && !contacts.length ? (
        <Empty
          className="border-t"
          icon={<Users />}
          title={narrowed ? t('Niemand gefunden') : t('Noch keine Kunden')}
          body={
            narrowed
              ? t('Versuch es mit einem Teil des Namens oder der Adresse.')
              : t('Mit der ersten Mail entsteht der erste Eintrag. Du kannst Kunden auch importieren.')
          }
          action={!narrowed && <Button onClick={() => setImporting(true)}>{t('Kunden importieren')}</Button>}
        />
      ) : (
        <>
          <div className="hidden h-9 items-center gap-4 border-b text-xs text-faint md:flex">
            <span className="flex-1">{query.isPending ? t('Kunde') : count(total, 'Kunde', 'Kunden')}</span>
            <span className="w-52">{t('Organisation')}</span>
            <span className="w-20 text-right">{t('Offen')}</span>
            <span className="w-20 text-right">{t('Gesamt')}</span>
            <span className="w-24 text-right">{t('Zuletzt')}</span>
          </div>
          <ul className={cn('transition-opacity duration-120 max-md:border-t', query.isPlaceholderData && 'opacity-60')}>
            {query.isPending &&
              Array.from({ length: 8 }, (_, index) => (
                <li key={index} className="flex h-15 items-center gap-3 border-b">
                  <Skeleton className="size-8 rounded-full" />
                  <span className="flex flex-col gap-2">
                    <Skeleton className="h-3 w-36" />
                    <Skeleton className="h-2.5 w-48" />
                  </span>
                </li>
              ))}
            {contacts.map((contact) => (
              <li key={contact.id} className="border-b">
                <Link
                  to="/kunden/$id"
                  params={{ id: String(contact.id) }}
                  className="-mx-2 flex min-h-15 items-center gap-4 rounded-md px-2 py-2 hover:bg-hover"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={contact.name} size="md" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{contact.name}</span>
                        {contact.blocked && <Badge tone="red">{t('Blockiert')}</Badge>}
                      </span>
                      <span className="block truncate text-xs text-dim">{contact.email}</span>
                    </span>
                  </span>
                  <span className="hidden w-52 truncate text-sm text-dim md:block">{contact.organization?.name}</span>
                  <span className={cn('w-20 text-right text-sm tabular-nums max-md:hidden', contact.openCount ? 'text-fg' : 'text-faint')}>
                    {number(contact.openCount)}
                  </span>
                  <span className="w-20 text-right text-sm text-dim tabular-nums max-md:hidden">{number(contact.ticketCount)}</span>
                  <span className="shrink-0 text-right text-xs text-faint md:w-24">
                    {contact.lastSeenAt ? <Time value={contact.lastSeenAt} /> : t('Nie')}
                    <span className="block md:hidden">{contact.openCount > 0 ? `${number(contact.openCount)} offen` : ''}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {query.hasNextPage && <LoadMore active={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} />}
        </>
      )}
      <ContactDialog
        open={creating}
        onOpenChange={setCreating}
        onSaved={(contact) => void navigate({ to: '/kunden/$id', params: { id: String(contact.id) } })}
      />
      <ImportDialog open={importing} onOpenChange={setImporting} />
    </Page>
  )
}
