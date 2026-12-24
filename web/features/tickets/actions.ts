import { PRIORITY_LABELS, STATUS_LABELS, type Priority, type Status } from '#shared/domain.ts'
import { plural, t } from '#shared/text.ts'
import type { TicketDetail, TicketPage } from '#shared/types.ts'
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { toast } from 'sonner'
import { confirm } from '@/components/ui/dialog.tsx'
import { api, errorText } from '@/lib/api.ts'
import { fullDate } from '@/lib/format.ts'
import { useBootstrap, useMe, useTicketPatch, type TicketPatchInput } from '@/lib/queries.ts'

interface Snapshot {
  id: number
  status: Status
  priority: Priority
  assignee: number | null
  team: number | null
  tags: number[]
  snoozedUntil: number | null
  spam: boolean
  trashed: boolean
}

export function useTicketActions() {
  const client = useQueryClient()
  const me = useMe()
  const { users, teams } = useBootstrap()
  const { mutateAsync } = useTicketPatch()

  const snapshot = (ids: number[]): Snapshot[] => {
    const found = new Map<number, Snapshot>()
    const keep = (ticket: Omit<TicketDetail, 'timeline' | 'contact' | 'draft'> | TicketPage['items'][number]) =>
      found.set(ticket.id, {
        id: ticket.id,
        status: ticket.status,
        priority: ticket.priority,
        assignee: ticket.assignee?.id ?? null,
        team: ticket.team?.id ?? null,
        tags: ticket.tags.map((tag) => tag.id),
        snoozedUntil: ticket.snoozedUntil,
        spam: ticket.spam,
        trashed: ticket.deleted,
      })
    for (const [, data] of client.getQueriesData<InfiniteData<TicketPage>>({ queryKey: ['tickets'] })) {
      for (const page of data?.pages ?? []) for (const item of page.items) if (ids.includes(item.id)) keep(item)
    }
    for (const id of ids) {
      const detail = client.getQueryData<TicketDetail>(['ticket', id])
      if (detail) keep(detail)
    }
    return [...found.values()]
  }

  const restore = async (before: Snapshot[], patch: TicketPatchInput) => {
    const groups = new Map<string, number[]>()
    for (const old of before) {
      const back: TicketPatchInput = {}
      if (patch.status || patch.assignee !== undefined) back.status = old.status
      if (patch.priority) back.priority = old.priority
      if (patch.assignee !== undefined) back.assignee = old.assignee
      if (patch.team !== undefined) back.team = old.team
      if (patch.tags || patch.addTags || patch.removeTags) back.tags = old.tags
      if (patch.snoozedUntil !== undefined || patch.status) back.snoozedUntil = old.snoozedUntil
      if (patch.spam !== undefined) back.spam = old.spam
      if (patch.trashed !== undefined) back.trashed = old.trashed
      const key = JSON.stringify(back)
      groups.set(key, [...(groups.get(key) ?? []), old.id])
    }
    await Promise.all([...groups].map(([key, ids]) => mutateAsync({ ids, patch: JSON.parse(key) as TicketPatchInput })))
    toast(t('Rückgängig gemacht'))
  }

  const apply = async (ids: number[], patch: TicketPatchInput, message: string | null) => {
    if (!ids.length) return
    const before = snapshot(ids)
    try {
      await mutateAsync({ ids, patch })
    } catch {
      return
    }
    if (message) toast(message, { action: { label: t('Rückgängig'), onClick: () => void restore(before, patch) } })
  }

  const refresh = () =>
    Promise.all([client.invalidateQueries({ queryKey: ['tickets'] }), client.invalidateQueries({ queryKey: ['counts'] })])

  return {
    apply,
    status: (ids: number[], status: Status) =>
      apply(
        ids,
        { status },
        status === 'solved'
          ? plural(ids.length, 'Ticket gelöst', '{n} Tickets gelöst')
          : plural(ids.length, 'Ticket auf {status} gesetzt', '{n} Tickets auf {status} gesetzt', { status: STATUS_LABELS[status] }),
      ),
    priority: (ids: number[], priority: Priority) =>
      apply(ids, { priority }, t('Priorität auf {priority} gesetzt', { priority: PRIORITY_LABELS[priority] })),
    assign: (ids: number[], assignee: number | null) => {
      const name = users.find((user) => user.id === assignee)?.name
      const message =
        assignee === me.id
          ? plural(ids.length, 'Ticket dir zugewiesen', '{n} Tickets dir zugewiesen')
          : name
            ? plural(ids.length, 'Ticket {name} zugewiesen', '{n} Tickets {name} zugewiesen', { name })
            : plural(ids.length, 'Ticket ohne Zuweisung', '{n} Tickets ohne Zuweisung')
      return apply(ids, { assignee }, message)
    },
    team: (ids: number[], team: number | null) =>
      apply(
        ids,
        { team },
        team
          ? plural(ids.length, 'Ticket an {name} gegeben', '{n} Tickets an {name} gegeben', {
              name: teams.find((entry) => entry.id === team)?.name ?? t('Team'),
            })
          : t('Team entfernt'),
      ),
    snooze: (ids: number[], until: number | null) =>
      apply(
        ids,
        { snoozedUntil: until },
        until
          ? plural(ids.length, 'Ticket zurückgestellt bis {date}', '{n} Tickets zurückgestellt bis {date}', { date: fullDate(until) })
          : plural(ids.length, 'Ticket wieder aktiv', '{n} Tickets wieder aktiv'),
      ),
    spam: (ids: number[], spam: boolean) =>
      apply(
        ids,
        { spam },
        spam
          ? plural(ids.length, 'Ticket als Spam markiert', '{n} Tickets als Spam markiert')
          : plural(ids.length, 'Ticket ist kein Spam', '{n} Tickets sind kein Spam'),
      ),
    trash: (ids: number[], trashed: boolean) =>
      apply(
        ids,
        { trashed },
        trashed
          ? plural(ids.length, 'Ticket in den Papierkorb gelegt', '{n} Tickets in den Papierkorb gelegt')
          : plural(ids.length, 'Ticket wiederhergestellt', '{n} Tickets wiederhergestellt'),
      ),
    async read(ids: number[], read: boolean) {
      await Promise.all(ids.map((id) => api.post(`/tickets/${id}/read`, { read })))
      await refresh()
      if (!read) toast(plural(ids.length, 'Ticket als ungelesen markiert', '{n} Tickets als ungelesen markiert'))
    },
    async purge(ids: number[]) {
      const ok = await confirm({
        title: plural(ids.length, 'Ticket endgültig löschen?', '{n} Tickets endgültig löschen?'),
        body: t('Nachrichten und Anhänge werden vom Server entfernt. Das lässt sich nicht rückgängig machen.'),
        action: t('Endgültig löschen'),
        danger: true,
      })
      if (!ok) return false
      try {
        await api.delete('/tickets', { ids })
        await refresh()
        toast(plural(ids.length, 'Ticket endgültig gelöscht', '{n} Tickets endgültig gelöscht'))
        return true
      } catch (error) {
        toast.error(errorText(error))
        return false
      }
    },
  }
}

export type TicketActions = ReturnType<typeof useTicketActions>
