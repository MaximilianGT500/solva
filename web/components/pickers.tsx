import {
  PRIORITIES,
  PRIORITY_LABELS,
  STATUS_LABELS,
  STATUSES,
  TICKET_TYPES,
  TYPE_LABELS,
  type Priority,
  type Status,
  type TicketType,
} from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import type { PersonRef, Tag } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Inbox, UserRound, UserRoundX, Users } from 'lucide-react'
import { useState, type ReactElement } from 'react'
import { toast } from 'sonner'
import { api, errorText } from '@/lib/api.ts'
import { byName } from '@/lib/format.ts'
import { useDebounced } from '@/lib/hooks.ts'
import { bootstrapQuery, organizationsQuery, useBootstrap, useMe, type ContactPage } from '@/lib/queries.ts'
import { Avatar } from './ui/misc.tsx'
import { Picker, type PickerItem } from './ui/picker.tsx'
import { PriorityIcon, StatusIcon, TagDot } from './status.tsx'

interface Shared {
  trigger: ReactElement
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

interface Single<T> extends Shared {
  value: T | undefined
  onChange: (value: T) => void
}

const statusItems: PickerItem<Status>[] = STATUSES.map((status) => ({
  value: status,
  label: STATUS_LABELS[status],
  icon: <StatusIcon status={status} />,
}))

export function StatusPicker({ without, ...props }: Single<Status> & { without?: Status[] }) {
  return (
    <Picker
      items={without ? statusItems.filter((item) => !without.includes(item.value)) : statusItems}
      placeholder={t('Status setzen')}
      {...props}
    />
  )
}

const priorityItems: PickerItem<Priority>[] = PRIORITIES.map((priority) => ({
  value: priority,
  label: PRIORITY_LABELS[priority],
  icon: <PriorityIcon priority={priority} />,
}))

export const PriorityPicker = (props: Single<Priority>) => <Picker items={priorityItems} placeholder={t('Priorität setzen')} {...props} />

const typeItems: PickerItem<TicketType | null>[] = [
  { value: null, label: t('Kein Typ') },
  ...TICKET_TYPES.map((type) => ({ value: type, label: TYPE_LABELS[type] })),
]

export const TypePicker = (props: Single<TicketType | null>) => <Picker items={typeItems} placeholder={t('Typ setzen')} {...props} />

export function AssigneePicker({ none = t('Niemand'), ...props }: Single<number | null> & { none?: string | false }) {
  const me = useMe()
  const { users } = useBootstrap()
  const active = users.filter((user) => !user.disabled && !user.pending)
  const items: PickerItem<number | null>[] = [
    ...active
      .toSorted((left, right) => Number(right.id === me.id) - Number(left.id === me.id) || byName(left, right))
      .map((user) => ({
        value: user.id,
        label: user.id === me.id ? t('{name} (ich)', { name: user.name }) : user.name,
        keywords: user.email,
        hint: user.away ? t('abwesend') : user.openTickets ? t('{n} offen', { n: user.openTickets }) : '',
        icon: <Avatar name={user.name} size="xs" />,
      })),
    ...(none ? [{ value: null, label: none, icon: <UserRoundX className="size-4 text-faint" /> }] : []),
  ]
  return <Picker items={items} placeholder={t('Zuweisen an …')} searchable {...props} />
}

export function TeamPicker({ none = t('Kein Team'), ...props }: Single<number | null> & { none?: string | false }) {
  const { teams } = useBootstrap()
  const items: PickerItem<number | null>[] = [
    ...teams.map((team) => ({ value: team.id, label: team.name, icon: <Users className="size-4 text-dim" /> })),
    ...(none ? [{ value: null, label: none }] : []),
  ]
  return <Picker items={items} placeholder={t('Team wählen')} empty={t('Noch keine Teams angelegt')} {...props} />
}

export function MailboxPicker(props: Single<number>) {
  const { mailboxes } = useBootstrap()
  const items = mailboxes.map((mailbox) => ({
    value: mailbox.id,
    label: mailbox.name,
    hint: mailbox.email,
    icon: <Inbox className="size-4 text-dim" />,
  }))
  return <Picker items={items} placeholder={t('Postfach wählen')} empty={t('Noch kein Postfach verbunden')} {...props} />
}

interface TagPickerProps extends Shared {
  value: number[]
  onChange: (value: number[]) => void
}

export function TagPicker({ value, onChange, ...props }: TagPickerProps) {
  const { tags } = useBootstrap()
  const client = useQueryClient()
  const items = tags.map((tag) => ({ value: tag.id, label: tag.name, icon: <TagDot color={tag.color} /> }))
  const create = async (name: string) => {
    try {
      const tag = await api.post<Tag>('/tags', { name, color: 'gray' })
      await client.invalidateQueries({ queryKey: bootstrapQuery.queryKey })
      onChange([...value, tag.id])
    } catch (error) {
      toast.error(errorText(error))
    }
  }
  return (
    <Picker
      multiple
      searchable
      items={items}
      value={value}
      onChange={onChange}
      placeholder={t('Tag suchen oder anlegen')}
      empty={t('Kein passendes Tag')}
      create={{ label: (name) => t('„{name}“ anlegen', { name }), run: (name) => void create(name) }}
      {...props}
    />
  )
}

export function OrganizationPicker(props: Single<number | null>) {
  const { data = [] } = useQuery(organizationsQuery())
  const items: PickerItem<number | null>[] = [
    ...data.map((entry) => ({ value: entry.id, label: entry.name, hint: entry.domains[0] ?? '' })),
    { value: null, label: t('Keine Organisation') },
  ]
  return <Picker items={items} placeholder={t('Organisation wählen')} searchable {...props} />
}

interface ContactPickerProps extends Shared {
  value: PersonRef | null
  onChange: (value: PersonRef) => void
}

export function ContactPicker({ value, onChange, ...props }: ContactPickerProps) {
  const [query, setQuery] = useState('')
  const term = useDebounced(query)
  const { data } = useQuery({
    queryKey: ['contacts', 'pick', term],
    queryFn: () => api.get<ContactPage>('/contacts', { q: term, limit: 20 }),
    placeholderData: (previous) => previous,
  })
  const people: PersonRef[] = data?.items ?? (value ? [value] : [])
  return (
    <Picker
      remote
      searchable
      query={query}
      onQueryChange={setQuery}
      items={people.map((person) => ({
        value: person.id,
        label: person.name,
        hint: person.email,
        icon: <UserRound className="size-4 text-dim" />,
      }))}
      value={value?.id}
      onChange={(id) => {
        const person = people.find((entry) => entry.id === id)
        if (person) onChange({ id: person.id, name: person.name, email: person.email })
      }}
      placeholder={t('Name oder Adresse')}
      className="w-80"
      {...props}
    />
  )
}
