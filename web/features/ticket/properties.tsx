import { CHANNEL_LABELS, PRIORITY_LABELS, TYPE_LABELS } from '#shared/domain.ts'
import { plural, t } from '#shared/text.ts'
import type { ContactSummary, TicketDetail } from '#shared/types.ts'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Building2, Check, Copy, Phone, Plus, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import {
  AssigneePicker,
  OrganizationPicker,
  PriorityPicker,
  StatusPicker,
  TagPicker,
  TeamPicker,
  TypePicker,
} from '@/components/pickers.tsx'
import { PriorityIcon, StatusIcon, StatusLabel, TagChip, Time } from '@/components/status.tsx'
import { Button, ButtonLink, IconButton } from '@/components/ui/button.tsx'
import { Textarea } from '@/components/ui/field.tsx'
import { Avatar, Badge } from '@/components/ui/misc.tsx'
import { Tip } from '@/components/ui/tooltip.tsx'
import type { TicketActions } from '@/features/tickets/actions.ts'
import { api, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { compactSpan, date, fullDate, relative } from '@/lib/format.ts'
import { useNow } from '@/lib/hooks.ts'
import { useMe } from '@/lib/queries.ts'
import { openNewTicket } from '@/lib/ui.ts'
import { Row, Section, Value } from './property-parts.tsx'
import { FieldsSection } from './ticket-fields.tsx'
import { TimeSection } from './ticket-time.tsx'

export type OpenPicker = 'assign' | 'status' | 'priority' | 'tags' | null

function Deadline({ label, due, breached }: { label: string; due: number | null; breached: boolean }) {
  const now = useNow()
  if (due === null)
    return breached ? (
      <Row label={label}>
        <span className="text-sm text-dim">{t('Einmal verpasst')}</span>
      </Row>
    ) : null
  const late = due < now
  const soon = due - now < 3_600_000
  return (
    <Row label={label}>
      <Tip label={fullDate(due)}>
        <span className={cn('text-sm tabular-nums', late ? 'text-red' : soon ? 'text-amber' : 'text-fg')}>
          {late ? t('{compactSpan} überfällig', { compactSpan: compactSpan(due - now) }) : relative(due, now)}
        </span>
      </Tip>
    </Row>
  )
}

interface PropertiesProps {
  ticket: TicketDetail
  actions: TicketActions
  picker: OpenPicker
  onPicker: (picker: OpenPicker) => void
}

export function Properties({ ticket, actions, picker, onPicker }: PropertiesProps) {
  const me = useMe()
  const ids = [ticket.id]
  const bind = (name: Exclude<OpenPicker, null>) => ({
    open: picker === name,
    onOpenChange: (open: boolean) => onPicker(open ? name : null),
    align: 'end' as const,
  })
  const tagIds = ticket.tags.map((tag) => tag.id)
  return (
    <div className="flex flex-col">
      <Section title={t('Eigenschaften')}>
        <dl>
          <Row label={t('Status')}>
            <StatusPicker
              {...bind('status')}
              value={ticket.status}
              onChange={(status) => void actions.status(ids, status)}
              trigger={
                <Value>
                  <StatusLabel status={ticket.status} />
                </Value>
              }
            />
          </Row>
          <Row label={t('Zuständig')}>
            <div className="flex items-center gap-1">
              <AssigneePicker
                {...bind('assign')}
                value={ticket.assignee?.id ?? null}
                onChange={(id) => void actions.assign(ids, id)}
                trigger={
                  <Value>
                    {ticket.assignee ? (
                      <>
                        <Avatar name={ticket.assignee.name} size="xs" />
                        <span className="truncate">{ticket.assignee.name}</span>
                      </>
                    ) : (
                      <span className="text-faint">{t('Niemand')}</span>
                    )}
                  </Value>
                }
              />
              {!ticket.assignee && (
                <Button variant="ghost" size="xs" onClick={() => void actions.assign(ids, me.id)}>
                  {t('Übernehmen')}
                </Button>
              )}
            </div>
          </Row>
          <Row label={t('Priorität')}>
            <PriorityPicker
              {...bind('priority')}
              value={ticket.priority}
              onChange={(priority) => void actions.priority(ids, priority)}
              trigger={
                <Value>
                  <PriorityIcon priority={ticket.priority} />
                  {PRIORITY_LABELS[ticket.priority]}
                </Value>
              }
            />
          </Row>
          <Row label={t('Typ')}>
            <TypePicker
              align="end"
              value={ticket.type}
              onChange={(type) => void actions.apply(ids, { type }, null)}
              trigger={<Value>{ticket.type ? TYPE_LABELS[ticket.type] : <span className="text-faint">{t('Festlegen')}</span>}</Value>}
            />
          </Row>
          <Row label={t('Team')}>
            <TeamPicker
              align="end"
              value={ticket.team?.id ?? null}
              onChange={(team) => void actions.team(ids, team)}
              trigger={
                <Value>
                  {ticket.team ? (
                    <span className="truncate">{ticket.team.name}</span>
                  ) : (
                    <span className="text-faint">{t('Festlegen')}</span>
                  )}
                </Value>
              }
            />
          </Row>
          <Deadline label={t('Antwort')} due={ticket.sla.replyDue} breached={false} />
          <Deadline label={t('Lösung')} due={ticket.sla.solveDue} breached={false} />
        </dl>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {ticket.tags.map((tag) => (
            <TagChip key={tag.id} tag={tag} onRemove={() => void actions.apply(ids, { removeTags: [tag.id] }, null)} />
          ))}
          <TagPicker
            {...bind('tags')}
            value={tagIds}
            onChange={(tags) => void actions.apply(ids, { tags }, null)}
            trigger={
              <button
                type="button"
                className="inline-flex h-5.5 items-center gap-1 rounded-full border border-dashed border-line-strong px-2 text-xs text-dim hover:bg-hover hover:text-fg touch:h-9 touch:px-3"
              >
                <Plus className="size-3" />
                {t('Tag')}
              </button>
            }
          />
        </div>
      </Section>

      <FieldsSection ticket={ticket} actions={actions} />
      <CustomerSection key={ticket.contact.id} contact={ticket.contact} related={ticket.related} />
      <TimeSection key={ticket.id} ticket={ticket} />

      <Section title={t('Verlauf|Ticket')}>
        <dl>
          <Row label={t('Erstellt')}>
            <span className="text-sm" title={fullDate(ticket.createdAt)}>
              {date(ticket.createdAt)}
            </span>
          </Row>
          <Row label={t('Kanal')}>
            <span className="text-sm">{CHANNEL_LABELS[ticket.channel]}</span>
          </Row>
          {ticket.mailbox && (
            <Row label={t('Postfach')}>
              <Tip label={ticket.mailbox.email}>
                <span className="block truncate text-sm">{ticket.mailbox.name}</span>
              </Tip>
            </Row>
          )}
          {ticket.cc.length > 0 && (
            <Row label={t('Kopie')}>
              <span className="text-sm break-words">{ticket.cc.map((entry) => entry.name || entry.email).join(', ')}</span>
            </Row>
          )}
          {ticket.followers.length > 0 && (
            <Row label={t('Folgen')}>
              <span className="flex -space-x-1.5">
                {ticket.followers.map((person) => (
                  <Tip key={person.id} label={person.name}>
                    <span className="rounded-full ring-2 ring-bg">
                      <Avatar name={person.name} />
                    </span>
                  </Tip>
                ))}
              </span>
            </Row>
          )}
          {ticket.survey.score && (
            <Row label={t('Bewertung')}>
              <Badge
                tone={ticket.survey.score === 'good' ? 'green' : 'red'}
                icon={ticket.survey.score === 'good' ? <ThumbsUp /> : <ThumbsDown />}
              >
                {ticket.survey.score === 'good' ? t('Gut') : t('Nicht gut')}
              </Badge>
            </Row>
          )}
        </dl>
        {ticket.survey.comment && (
          <p className="mt-1.5 border-l-2 border-line-strong pl-3 text-sm text-pretty text-dim">{ticket.survey.comment}</p>
        )}
      </Section>
    </div>
  )
}

function CustomerSection({ contact, related }: { contact: ContactSummary; related: TicketDetail['related'] }) {
  const client = useQueryClient()
  const [notes, setNotes] = useState(contact.notes)
  const [editing, setEditing] = useState(false)
  const [copied, setCopied] = useState(false)
  const save = async (patch: Record<string, unknown>, text: string) => {
    try {
      await api.patch(`/contacts/${contact.id}`, patch)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['ticket'] }),
        client.invalidateQueries({ queryKey: ['contact', contact.id] }),
      ])
      toast(text)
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
    <Section
      title={t('Kunde')}
      action={
        <Button variant="ghost" size="xs" onClick={() => openNewTicket({ to: { name: contact.name, email: contact.email } })}>
          {t('Neues Ticket')}
        </Button>
      }
    >
      <div className="flex items-center gap-3 py-1">
        <Avatar name={contact.name} size="md" />
        <div className="min-w-0 flex-1">
          <Link to="/kunden/$id" params={{ id: String(contact.id) }} className="block truncate rounded text-sm font-medium hover:underline">
            {contact.name}
          </Link>
          <p className="truncate text-xs text-dim">{contact.email}</p>
        </div>
        <IconButton label={copied ? t('Kopiert') : t('Adresse kopieren')} size="sm" onClick={copy}>
          {copied ? <Check className="text-green" /> : <Copy />}
        </IconButton>
      </div>
      {contact.blocked && (
        <Badge tone="red" className="mt-1">
          {t('Blockiert')}
        </Badge>
      )}
      <div className="mt-1.5 flex flex-col">
        <OrganizationPicker
          align="end"
          value={contact.organization?.id ?? null}
          onChange={(organizationId) => void save({ organizationId }, t('Organisation gespeichert'))}
          trigger={
            <Value className="ml-0 text-dim">
              <Building2 className="size-4 shrink-0 text-faint" />
              <span className={cn('truncate', contact.organization ? 'text-fg' : 'text-faint')}>
                {contact.organization?.name ?? t('Organisation zuordnen')}
              </span>
            </Value>
          }
        />
        {contact.phone && (
          <a href={`tel:${contact.phone}`} className="flex min-h-7 items-center gap-2 rounded-md px-2 text-sm hover:bg-hover">
            <Phone className="size-4 text-faint" />
            {contact.phone}
          </a>
        )}
      </div>
      {editing ? (
        <form
          className="mt-2 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            setEditing(false)
            if (notes !== contact.notes) void save({ notes }, t('Notiz zum Kunden gespeichert'))
          }}
        >
          <Textarea
            autoFocus
            rows={3}
            value={notes}
            aria-label={t('Notiz zum Kunden')}
            onChange={(event) => setNotes(event.target.value)}
            className="text-sm"
          />
          <div className="flex gap-1.5">
            <Button type="submit" size="sm" variant="primary">
              {t('Speichern')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setNotes(contact.notes)
                setEditing(false)
              }}
            >
              {t('Abbrechen')}
            </Button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={cn(
            'mt-1 w-full rounded-md px-2 py-1.5 text-left text-sm text-pretty whitespace-pre-line hover:bg-hover',
            contact.notes ? 'text-dim' : 'text-faint',
          )}
        >
          {contact.notes || t('Notiz zum Kunden hinzufügen')}
        </button>
      )}
      {related.length > 0 && (
        <div className="mt-3">
          <h3 className="mb-1 px-2 text-xs text-faint">{t('Weitere Tickets')}</h3>
          <ul>
            {related.map((entry) => (
              <li key={entry.id}>
                <Link
                  to="/tickets/$id"
                  params={{ id: String(entry.id) }}
                  search={{}}
                  className="flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-hover touch:h-10"
                >
                  <StatusIcon status={entry.status} label className="size-3.5" />
                  <span className="min-w-0 flex-1 truncate">{entry.subject}</span>
                  <Time value={entry.createdAt} className="text-xs text-faint" />
                </Link>
              </li>
            ))}
          </ul>
          {contact.ticketCount > related.length + 1 && (
            <ButtonLink to="/kunden/$id" params={{ id: String(contact.id) }} variant="ghost" size="xs" className="mt-0.5">
              {plural(contact.ticketCount, '{n} Ticket ansehen', 'Alle {n} Tickets')}
            </ButtonLink>
          )}
        </div>
      )}
    </Section>
  )
}
