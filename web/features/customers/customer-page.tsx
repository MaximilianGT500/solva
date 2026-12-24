import { count, t } from '#shared/text.ts'
import type { ContactSummary, PersonRef } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { Ban, Check, Copy, Download, Ellipsis, Merge, ShieldCheck, SquarePen, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { ContactPicker } from '@/components/pickers.tsx'
import { Page } from '@/components/shell/page.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar, Empty, LoadError, Notice, SettingsCard, Skeleton } from '@/components/ui/misc.tsx'
import { api, ApiError, download, errorText } from '@/lib/api.ts'
import { date, number } from '@/lib/format.ts'
import { contactQuery, useIsAdmin } from '@/lib/queries.ts'
import { rich } from '@/lib/rich.tsx'
import { openNewTicket, usePageTitle } from '@/lib/ui.ts'
import { ContactFields, contactValues, Figures, TicketTable } from './shared.tsx'

export function CustomerPage() {
  const { id } = useParams({ from: '/app/kunden/$id' })
  const { data, error, refetch } = useQuery(contactQuery(Number(id)))
  usePageTitle(data?.name ?? t('Kunde'))
  const back = { to: '/kunden', label: t('Kunden') } as const
  if (error) {
    return (
      <Page title={t('Kunde')} back={back}>
        {error instanceof ApiError && error.status === 404 ? (
          <Empty
            heading="h1"
            title={t('Diesen Kunden gibt es nicht')}
            body={t('Er wurde gelöscht oder mit einem anderen zusammengeführt.')}
          />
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
  return <Customer key={data.id} contact={data} />
}

function Customer({ contact }: { contact: ContactSummary }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const isAdmin = useIsAdmin()
  const [copied, setCopied] = useState(false)
  const [merging, setMerging] = useState(false)

  const refresh = () =>
    Promise.all([client.invalidateQueries({ queryKey: ['contact', contact.id] }), client.invalidateQueries({ queryKey: ['contacts'] })])

  const block = async () => {
    const next = !contact.blocked
    if (
      next &&
      !(await confirm({
        title: t('{name} blockieren?', { name: contact.name }),
        body: t('Neue Mails von dieser Adresse landen ohne Benachrichtigung im Spam. Bestehende Tickets bleiben.'),
        action: t('Blockieren'),
        danger: true,
      }))
    )
      return
    try {
      await api.patch(`/contacts/${contact.id}`, { blocked: next })
      await refresh()
      toast(next ? t('Kunde blockiert') : t('Kunde freigegeben'))
    } catch (error) {
      toast.error(errorText(error))
    }
  }

  const remove = async () => {
    const ok = await confirm({
      title: t('Kunde endgültig löschen?'),
      body: t(
        '{name} wird mit {ticketCount} Tickets, allen Nachrichten und Dateien vom Server entfernt. Das lässt sich nicht rückgängig machen.',
        { name: contact.name, ticketCount: number(contact.ticketCount) },
      ),
      action: t('Endgültig löschen'),
      danger: true,
      typed: contact.email,
    })
    if (!ok) return
    try {
      await api.delete(`/contacts/${contact.id}`)
      await client.invalidateQueries()
      toast(t('Kunde gelöscht'))
      await navigate({ to: '/kunden' })
    } catch (error) {
      toast.error(errorText(error))
    }
  }

  const copy = () =>
    void navigator.clipboard.writeText(contact.email).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })

  return (
    <Page
      back={{ to: '/kunden', label: t('Kunden') }}
      title={
        <span className="flex items-center gap-3">
          <Avatar name={contact.name} size="lg" />
          <span className="min-w-0">
            <span className="block truncate">{contact.name}</span>
            <span className="flex items-center gap-1 text-base font-normal tracking-normal text-dim">
              <span className="truncate">{contact.email}</span>
              <IconButton label={copied ? t('Kopiert') : t('Adresse kopieren')} size="xs" onClick={copy}>
                {copied ? <Check className="text-green" /> : <Copy />}
              </IconButton>
            </span>
          </span>
        </span>
      }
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
              { label: t('Zusammenführen'), icon: <Merge />, onSelect: () => setMerging(true) },
              {
                label: contact.blocked ? t('Freigeben') : t('Blockieren'),
                icon: contact.blocked ? <ShieldCheck /> : <Ban />,
                onSelect: () => void block(),
              },
              'separator',
              {
                label: t('Daten exportieren'),
                hint: t('Auskunft nach DSGVO als JSON'),
                icon: <Download />,
                onSelect: () =>
                  void download(`/contacts/${contact.id}/export`, `auskunft-${contact.id}.json`).catch((error: unknown) =>
                    toast.error(errorText(error)),
                  ),
              },
              isAdmin && { label: t('Endgültig löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove() },
            ]}
          />
          <Button
            variant="primary"
            icon={<SquarePen />}
            onClick={() => openNewTicket({ to: { name: contact.name, email: contact.email } })}
          >
            {t('Neues Ticket')}
          </Button>
        </>
      }
    >
      {contact.blocked && (
        <Notice
          tone="error"
          icon={<Ban />}
          className="mb-6"
          action={
            <Button size="sm" onClick={() => void block()}>
              {t('Freigeben')}
            </Button>
          }
        >
          {t('Blockiert. Neue Mails von dieser Adresse landen im Spam.')}
        </Notice>
      )}
      <Figures
        items={[
          { label: t('Offene Tickets'), value: number(contact.openCount) },
          { label: t('Tickets gesamt'), value: number(contact.ticketCount) },
          { label: t('Kunde seit'), value: date(contact.createdAt) },
          ...(contact.organization
            ? [
                {
                  label: t('Organisation'),
                  value: (
                    <Link to="/organisationen/$id" params={{ id: String(contact.organization.id) }} className="rounded hover:underline">
                      {contact.organization.name}
                    </Link>
                  ),
                },
              ]
            : []),
        ]}
      />
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <TicketTable filter={{ contact: contact.id }} />
        <Details contact={contact} onSaved={refresh} />
      </div>
      <MergeContacts contact={contact} open={merging} onOpenChange={setMerging} />
    </Page>
  )
}

function Details({ contact, onSaved }: { contact: ContactSummary; onSaved: () => Promise<unknown> }) {
  const [values, setValues] = useState(contactValues(contact))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(values) !== JSON.stringify(contactValues(contact))
  const save = async () => {
    setBusy(true)
    setErrors({})
    try {
      const { organization, ...rest } = values
      const saved = await api.patch<ContactSummary>(`/contacts/${contact.id}`, { ...rest, organizationId: organization?.id ?? null })
      setValues(contactValues(saved))
      await onSaved()
      toast(t('Kunde gespeichert'))
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length) setErrors(error.fields)
      else toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SettingsCard
      title={t('Stammdaten')}
      className="self-start"
      onSubmit={() => void save()}
      footer={
        <>
          <span>{dirty ? t('Nicht gespeichert') : ''}</span>
          <Button type="submit" variant="primary" disabled={!dirty} loading={busy}>
            {t('Speichern')}
          </Button>
        </>
      }
    >
      <ContactFields values={values} errors={errors} onChange={setValues} />
    </SettingsCard>
  )
}

function MergeContacts({ contact, open, onOpenChange }: { contact: ContactSummary; open: boolean; onOpenChange: (open: boolean) => void }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const [target, setTarget] = useState<PersonRef | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!target) return
    setBusy(true)
    try {
      await api.post(`/contacts/${contact.id}/merge`, { into: target.id })
      await client.invalidateQueries()
      toast(t('Kunden zusammengeführt'))
      onOpenChange(false)
      await navigate({ to: '/kunden/$id', params: { id: String(target.id) } })
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('Kunden zusammenführen')}
      description={t('Wähle den Kunden, der bestehen bleibt. Tickets und fehlende Angaben wandern hinüber.')}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" disabled={!target || target.id === contact.id} loading={busy}>
            {t('Zusammenführen')}
          </Button>
        </>
      }
    >
      <ContactPicker
        value={target}
        onChange={setTarget}
        trigger={
          <button type="button" data-autofocus="" className="field flex h-10 items-center gap-2 px-3 text-left text-sm">
            {target ? (
              <>
                <Avatar name={target.name} size="xs" />
                <span className="truncate">{target.name}</span>
                <span className="ml-auto truncate text-xs text-dim">{target.email}</span>
              </>
            ) : (
              <span className="text-faint">{t('Kunden auswählen')}</span>
            )}
          </button>
        }
      />
      {target && target.id !== contact.id && (
        <p className="mt-4 text-sm text-pretty text-dim">
          {rich(
            '{target} bleibt bestehen und bekommt {tickets} dazu. Der Eintrag {source} wird gelöscht. Schreibt diese Adresse noch einmal, entsteht ein neuer Kunde.',
            {
              target: <span className="text-fg">{target.email}</span>,
              tickets: count(contact.ticketCount, 'Ticket', 'Tickets'),
              source: <span className="text-fg">{contact.email}</span>,
            },
          )}
        </p>
      )}
      {target?.id === contact.id && <p className="mt-4 text-sm text-amber">{t('Das ist derselbe Kunde.')}</p>}
    </Dialog>
  )
}
