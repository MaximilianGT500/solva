import { t } from '#shared/text.ts'
import type { ContactSummary, OrganizationSummary } from '#shared/types.ts'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronsUpDown, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { OrganizationPicker } from '@/components/pickers.tsx'
import { StatusIcon, Time } from '@/components/status.tsx'
import { Button, Spinner } from '@/components/ui/button.tsx'
import { Segmented } from '@/components/ui/controls.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input, Textarea } from '@/components/ui/field.tsx'
import { Avatar, Skeleton } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { number } from '@/lib/format.ts'
import { ticketsQuery } from '@/lib/queries.ts'

export function Figures({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="mb-8 grid grid-cols-2 border-y sm:flex">
      {items.map((item) => (
        <div key={item.label} className="py-4 pr-6 sm:min-w-40 sm:border-l sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
          <dt className="text-sm text-dim">{item.label}</dt>
          <dd className="mt-0.5 text-xl font-semibold tabular-nums">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function TicketTable({ filter }: { filter: { contact?: number; organization?: number } }) {
  const [scope, setScope] = useState<'open' | 'all'>('all')
  const { data, isPending, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery(
    ticketsQuery({ ...filter, view: 'all', ...(scope === 'open' ? { status: 'new,open,pending,hold' } : {}) }),
  )
  const tickets = data?.pages.flatMap((page) => page.items) ?? []
  const total = data?.pages[0]?.total ?? 0
  return (
    <section className="min-w-0">
      <div className="flex h-10 items-center justify-between">
        <h2 className="text-base font-semibold tracking-tight">
          {t('Tickets')} <span className="font-normal text-faint tabular-nums">{number(total)}</span>
        </h2>
        <Segmented
          label={t('Tickets eingrenzen')}
          value={scope}
          onChange={setScope}
          options={[
            { value: 'all', label: t('Alle') },
            { value: 'open', label: t('Offene') },
          ]}
        />
      </div>
      <ul className="mt-2 border-t">
        {isPending &&
          [0, 1, 2, 3].map((index) => (
            <li key={index} className="flex h-12 items-center gap-3 border-b">
              <Skeleton className="size-4 rounded-full" />
              <Skeleton className="h-3 w-1/2" />
            </li>
          ))}
        {tickets.map((ticket) => (
          <li key={ticket.id} className="border-b">
            <Link
              to="/tickets/$id"
              params={{ id: String(ticket.id) }}
              search={{}}
              className="-mx-2 flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-hover"
            >
              <StatusIcon status={ticket.status} label />
              <span className="w-11 shrink-0 font-mono text-xs text-faint tabular-nums">{ticket.id}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{ticket.subject}</span>
                {filter.organization && <span className="block truncate text-xs text-dim">{ticket.contact.name}</span>}
              </span>
              {ticket.assignee && <Avatar name={ticket.assignee.name} size="xs" className="max-sm:hidden" />}
              <Time value={ticket.lastMessageAt} className="w-14 shrink-0 text-right text-xs text-faint" />
            </Link>
          </li>
        ))}
        {!isPending && !tickets.length && (
          <li className="border-b py-10 text-center text-sm text-dim">
            {scope === 'open' ? t('Nichts offen.') : t('Noch keine Tickets.')}
          </li>
        )}
      </ul>
      {hasNextPage && (
        <Button className="mt-3" loading={isFetchingNextPage} onClick={() => void fetchNextPage()}>
          {t('Mehr laden')}
        </Button>
      )}
    </section>
  )
}

export const LoadMore = ({ active, onClick }: { active: boolean; onClick: () => void }) => (
  <div className="flex justify-center py-6">
    <Button onClick={onClick} disabled={active} icon={active ? <Spinner /> : undefined}>
      {t('Mehr laden')}
    </Button>
  </div>
)

export interface ContactValues {
  name: string
  email: string
  phone: string
  title: string
  notes: string
  organization: { id: number; name: string } | null
}

export const contactValues = (contact?: ContactSummary): ContactValues => ({
  name: contact?.name ?? '',
  email: contact?.email ?? '',
  phone: contact?.phone ?? '',
  title: contact?.title ?? '',
  notes: contact?.notes ?? '',
  organization: contact?.organization ?? null,
})

interface ContactFieldsProps {
  values: ContactValues
  errors: Record<string, string>
  onChange: (values: ContactValues) => void
  organizationName?: string
}

export function ContactFields({ values, errors, onChange }: ContactFieldsProps) {
  const bind = (key: 'name' | 'email' | 'phone' | 'title' | 'notes') => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => onChange({ ...values, [key]: event.target.value }),
  })
  return (
    <div className="grid gap-4">
      <Field label={t('Name')} error={errors.name}>
        <Input autoComplete="off" {...bind('name')} />
      </Field>
      <Field label={t('E-Mail')} error={errors.email}>
        <Input type="email" autoComplete="off" {...bind('email')} />
      </Field>
      <Field label={t('Telefon')} optional error={errors.phone}>
        <Input type="tel" autoComplete="off" {...bind('phone')} />
      </Field>
      <Field label={t('Funktion')} optional error={errors.title}>
        <Input autoComplete="off" {...bind('title')} />
      </Field>
      <Field label={t('Organisation')} optional error={errors.organizationId}>
        <OrganizationSelect value={values.organization} onChange={(organization) => onChange({ ...values, organization })} />
      </Field>
      <Field label={t('Notizen')} optional hint={t('Nur für dein Team sichtbar, steht in jedem Ticket des Kunden.')} error={errors.notes}>
        <Textarea rows={3} {...bind('notes')} />
      </Field>
    </div>
  )
}

function OrganizationSelect({
  value,
  onChange,
}: {
  value: ContactValues['organization']
  onChange: (value: ContactValues['organization']) => void
}) {
  const client = useQueryClient()
  return (
    <OrganizationPicker
      value={value?.id ?? null}
      onChange={(id) => {
        const list = client.getQueryData<OrganizationSummary[]>(['organizations', '']) ?? []
        const found = list.find((entry) => entry.id === id)
        onChange(found ? { id: found.id, name: found.name } : null)
      }}
      trigger={
        <button type="button" className="field flex h-10 items-center justify-between gap-2 px-3 text-left">
          <span className={cn('truncate', !value && 'text-faint')}>{value?.name ?? t('Keine')}</span>
          <ChevronsUpDown className="size-4 text-faint" />
        </button>
      }
    />
  )
}

export function ContactDialog({
  open,
  onOpenChange,
  onSaved,
  organization,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (contact: ContactSummary) => void
  organization?: { id: number; name: string }
}) {
  const client = useQueryClient()
  const [values, setValues] = useState<ContactValues>({ ...contactValues(), organization: organization ?? null })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setErrors({})
    try {
      const { organization: chosen, ...rest } = values
      const contact = await api.post<ContactSummary>('/contacts', { ...rest, organizationId: chosen?.id ?? null })
      await client.invalidateQueries({ queryKey: ['contacts'] })
      toast(t('Kunde angelegt'))
      setValues({ ...contactValues(), organization: organization ?? null })
      onOpenChange(false)
      onSaved(contact)
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length) setErrors(error.fields)
      else toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('Kunde anlegen')}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!values.email.trim()}>
            {t('Anlegen')}
          </Button>
        </>
      }
    >
      <ContactFields values={values} errors={errors} onChange={setValues} />
    </Dialog>
  )
}

const DOMAIN = /^(?!-)[a-z0-9äöüß-]+(\.[a-z0-9äöüß-]+)*\.[a-z]{2,}$/i
const FREEMAIL =
  /^(gmail\.com|googlemail\.com|gmx\.(de|net|at|ch)|web\.de|t-online\.de|outlook\.(com|de)|hotmail\.(com|de)|live\.(com|de)|icloud\.com|me\.com|yahoo\.(com|de)|aol\.com|freenet\.de|posteo\.de|mailbox\.org|proton\.me|protonmail\.com)$/i

function DomainsInput({ value, onChange, id }: { value: string[]; onChange: (value: string[]) => void; id?: string }) {
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const add = () => {
    const parts = text
      .split(/[\s,;]+/)
      .map((part) =>
        part
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .replace(/^.*@/, '')
          .replace(/\/.*$/, ''),
      )
      .filter(Boolean)
    if (!parts.length) return true
    const wrong = parts.find((part) => !DOMAIN.test(part))
    if (wrong) {
      setProblem(t('„{wrong}“ ist keine gültige Domain.', { wrong }))
      return false
    }
    const free = parts.find((part) => FREEMAIL.test(part))
    if (free) {
      setProblem(t('{free} nutzen viele verschiedene Menschen. Damit würden fremde Kunden hier landen.', { free }))
      return false
    }
    onChange([...new Set([...value, ...parts])])
    setText('')
    setProblem(null)
    return true
  }
  return (
    <>
      <div className="field flex min-h-10 flex-wrap items-center gap-1.5 p-1.5">
        {value.map((domain) => (
          <span key={domain} className="flex h-6.5 items-center gap-1 rounded-md bg-active pr-0.5 pl-2 text-sm touch:h-9">
            {domain}
            <button
              type="button"
              aria-label={t('{name} entfernen', { name: domain })}
              onClick={() => onChange(value.filter((entry) => entry !== domain))}
              className="flex size-5 items-center justify-center rounded text-faint hover:text-fg touch:size-8"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={text}
          aria-label={t('Domain hinzufügen')}
          placeholder={value.length ? '' : 'example.com'}
          onChange={(event) => {
            setText(event.target.value)
            setProblem(null)
          }}
          onBlur={add}
          onKeyDown={(event) => {
            if (['Enter', ',', ' '].includes(event.key) && text.trim()) {
              event.preventDefault()
              add()
            }
            if (event.key === 'Backspace' && !text) onChange(value.slice(0, -1))
          }}
          className="h-6.5 min-w-32 flex-1 bg-transparent px-1.5 outline-none"
        />
      </div>
      {problem && (
        <p role="alert" className="text-xs text-red">
          {problem}
        </p>
      )}
    </>
  )
}

export function OrganizationDialog({
  organization,
  open,
  onOpenChange,
  onSaved,
}: {
  organization?: OrganizationSummary
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: (organization: OrganizationSummary) => void
}) {
  const client = useQueryClient()
  const [name, setName] = useState(organization?.name ?? '')
  const [domains, setDomains] = useState(organization?.domains ?? [])
  const [notes, setNotes] = useState(organization?.notes ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setErrors({})
    try {
      const body = { name, domains, notes }
      const result = organization
        ? await api.patch<OrganizationSummary>(`/organizations/${organization.id}`, body)
        : await api.post<OrganizationSummary>('/organizations', body)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['organizations'] }),
        client.invalidateQueries({ queryKey: ['organization', result.id] }),
        client.invalidateQueries({ queryKey: ['contacts'] }),
      ])
      toast(organization ? t('Organisation gespeichert') : t('Organisation angelegt'))
      onOpenChange(false)
      onSaved?.(result)
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length) setErrors(error.fields)
      else toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={organization ? t('Organisation bearbeiten') : t('Organisation anlegen')}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
            {organization ? t('Speichern') : t('Anlegen')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('Name')} error={errors.name}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field
          label={t('Domains')}
          optional
          hint={t('Neue Kunden mit einer Adresse dieser Domains werden automatisch zugeordnet.')}
          error={errors.domains}
        >
          <DomainsInput value={domains} onChange={setDomains} />
        </Field>
        <Field label={t('Notizen')} optional hint={t('Zum Beispiel Vertrag, Ansprechpersonen oder Besonderheiten.')} error={errors.notes}>
          <Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </Field>
      </div>
    </Dialog>
  )
}
