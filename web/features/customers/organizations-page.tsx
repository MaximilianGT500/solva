import { count, t } from '#shared/text.ts'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Building2, Plus } from 'lucide-react'
import { useState } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { Button } from '@/components/ui/button.tsx'
import { SearchInput } from '@/components/ui/field.tsx'
import { Empty, LoadError, Skeleton } from '@/components/ui/misc.tsx'
import { cn } from '@/lib/cn.ts'
import { number } from '@/lib/format.ts'
import { useDebounced } from '@/lib/hooks.ts'
import { organizationsQuery } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { OrganizationDialog } from './shared.tsx'

export function OrganizationsPage() {
  usePageTitle(t('Organisationen'))
  const navigate = useNavigate()
  const [text, setText] = useState('')
  const [creating, setCreating] = useState(false)
  const q = useDebounced(text)
  const { data, isPending, error, refetch } = useQuery(organizationsQuery(q))
  return (
    <Page
      title={t('Organisationen')}
      description={t('Firmen und Vereine hinter deinen Kunden. Über die Domain werden neue Absender automatisch zugeordnet.')}
      actions={
        <Button variant="primary" icon={<Plus />} onClick={() => setCreating(true)}>
          {t('Organisation anlegen')}
        </Button>
      }
    >
      <SearchInput value={text} onChange={setText} placeholder={t('Name oder Domain')} className="mb-3 w-full sm:w-72" />
      {error ? (
        <LoadError error={error} retry={() => void refetch()} />
      ) : data?.length === 0 ? (
        <Empty
          className="border-t"
          icon={<Building2 />}
          title={q ? t('Nichts gefunden') : t('Noch keine Organisationen')}
          body={
            q
              ? t('Versuch es mit einem Teil des Namens.')
              : t('Leg eine an und trag die Domain ein. Passende Kunden sortieren sich dann von selbst ein.')
          }
          action={!q && <Button onClick={() => setCreating(true)}>{t('Organisation anlegen')}</Button>}
        />
      ) : (
        <>
          <div className="hidden h-9 items-center gap-4 border-b text-xs text-faint md:flex">
            <span className="flex-1">{data ? count(data.length, 'Organisation', 'Organisationen') : t('Organisation')}</span>
            <span className="w-24 text-right">{t('Kunden')}</span>
            <span className="w-24 text-right">{t('Offen')}</span>
            <span className="w-24 text-right">{t('Gesamt')}</span>
          </div>
          <ul className="max-md:border-t">
            {isPending &&
              Array.from({ length: 6 }, (_, index) => (
                <li key={index} className="flex h-15 items-center border-b">
                  <Skeleton className="h-3 w-44" />
                </li>
              ))}
            {data?.map((entry) => (
              <li key={entry.id} className="border-b">
                <Link
                  to="/organisationen/$id"
                  params={{ id: String(entry.id) }}
                  className="-mx-2 flex min-h-15 items-center gap-4 rounded-md px-2 py-2 hover:bg-hover"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{entry.name}</span>
                    <span className="block truncate text-xs text-dim">{entry.domains.join(', ') || t('Keine Domain hinterlegt')}</span>
                  </span>
                  <span className="w-24 text-right text-sm text-dim tabular-nums max-md:hidden">{number(entry.contacts)}</span>
                  <span className={cn('text-right text-sm tabular-nums md:w-24', entry.openTickets ? 'text-fg' : 'text-faint')}>
                    {number(entry.openTickets)}
                    <span className="md:hidden"> {t('offen')}</span>
                  </span>
                  <span className="w-24 text-right text-sm text-dim tabular-nums max-md:hidden">{number(entry.tickets)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <OrganizationDialog
        key={String(creating)}
        open={creating}
        onOpenChange={setCreating}
        onSaved={(entry) => void navigate({ to: '/organisationen/$id', params: { id: String(entry.id) } })}
      />
    </Page>
  )
}
