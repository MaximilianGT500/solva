import { t } from '#shared/text.ts'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { Ellipsis, Pencil, Trash2, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Page } from '@/components/shell/page.tsx'
import { Button } from '@/components/ui/button.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar, Empty, LoadError, Skeleton } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { number } from '@/lib/format.ts'
import { contactsQuery, organizationQuery } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { ContactDialog, Figures, OrganizationDialog, TicketTable } from './shared.tsx'

export function OrganizationPage() {
  const params = useParams({ from: '/app/organisationen/$id' })
  const id = Number(params.id)
  const client = useQueryClient()
  const navigate = useNavigate()
  const { data, error, refetch } = useQuery(organizationQuery(id))
  const people = useInfiniteQuery(contactsQuery({ organization: id, sort: 'name' }))
  const contacts = people.data?.pages.flatMap((page) => page.items) ?? []
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  usePageTitle(data?.name ?? t('Organisation'))
  const back = { to: '/organisationen', label: t('Organisationen') } as const

  if (error) {
    return (
      <Page title={t('Organisation')} back={back}>
        {error instanceof ApiError && error.status === 404 ? (
          <Empty heading="h1" title={t('Diese Organisation gibt es nicht')} />
        ) : (
          <LoadError error={error} retry={() => void refetch()} />
        )}
      </Page>
    )
  }
  if (!data) {
    return (
      <Page title={<Skeleton className="h-7 w-52" />} back={back}>
        <Skeleton className="h-20 w-full" />
      </Page>
    )
  }

  const remove = async () => {
    const ok = await confirm({
      title: t('{name} löschen?', { name: data.name }),
      body: t('Die Kunden und ihre Tickets bleiben erhalten, sie gehören dann zu keiner Organisation mehr.'),
      action: t('Löschen'),
      danger: true,
    })
    if (!ok) return
    try {
      await api.delete(`/organizations/${id}`)
      await client.invalidateQueries({ queryKey: ['organizations'] })
      await client.invalidateQueries({ queryKey: ['contacts'] })
      toast(t('Organisation gelöscht'))
      await navigate({ to: '/organisationen' })
    } catch (failure) {
      toast.error(errorText(failure))
    }
  }

  return (
    <Page
      back={back}
      title={data.name}
      description={data.domains.join(', ') || t('Keine Domain hinterlegt')}
      actions={
        <>
          <Menu
            align="end"
            trigger={
              <Button square aria-label={t('Weitere Aktionen')}>
                <Ellipsis />
              </Button>
            }
            items={[{ label: t('Löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove() }]}
          />
          <Button icon={<Pencil />} onClick={() => setEditing(true)}>
            {t('Bearbeiten')}
          </Button>
        </>
      }
    >
      <Figures
        items={[
          { label: t('Offene Tickets'), value: number(data.openTickets) },
          { label: t('Tickets gesamt'), value: number(data.tickets) },
          { label: t('Kunden'), value: number(data.contacts) },
        ]}
      />
      {data.notes && (
        <p className="mb-8 max-w-[65ch] border-l-2 border-line-strong pl-4 text-base text-pretty whitespace-pre-line text-dim">
          {data.notes}
        </p>
      )}
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <TicketTable filter={{ organization: id }} />
        <section>
          <div className="flex h-10 items-center justify-between">
            <h2 className="text-base font-semibold tracking-tight">
              {t('Kunden')} <span className="font-normal text-faint tabular-nums">{number(data.contacts)}</span>
            </h2>
            <Button size="sm" variant="ghost" icon={<UserPlus />} onClick={() => setAdding(true)}>
              {t('Anlegen')}
            </Button>
          </div>
          <ul className="mt-2 border-t">
            {contacts.map((contact) => (
              <li key={contact.id} className="border-b">
                <Link
                  to="/kunden/$id"
                  params={{ id: String(contact.id) }}
                  className="-mx-2 flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-hover"
                >
                  <Avatar name={contact.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{contact.name}</span>
                    <span className="block truncate text-xs text-dim">{contact.email}</span>
                  </span>
                  {contact.openCount > 0 && (
                    <span className="text-xs text-dim tabular-nums">{t('{n} offen', { n: number(contact.openCount) })}</span>
                  )}
                </Link>
              </li>
            ))}
            {!people.isPending && !contacts.length && (
              <li className="border-b py-10 text-center text-sm text-dim">{t('Noch keine Kunden.')}</li>
            )}
          </ul>
          {people.hasNextPage && (
            <Button className="mt-3" loading={people.isFetchingNextPage} onClick={() => void people.fetchNextPage()}>
              {t('Mehr laden')}
            </Button>
          )}
        </section>
      </div>
      <OrganizationDialog key={`${String(editing)}`} organization={data} open={editing} onOpenChange={setEditing} />
      <ContactDialog
        open={adding}
        onOpenChange={setAdding}
        organization={{ id: data.id, name: data.name }}
        onSaved={() => void client.invalidateQueries({ queryKey: ['organization', id] })}
      />
    </Page>
  )
}
