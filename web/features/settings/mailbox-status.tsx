import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { t } from '#shared/text.ts'
import type { Mailbox, MailboxLog, MailboxStatus } from '#shared/types.ts'
import { api } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { clockTime, dayLabel } from '@/lib/format.ts'
import { bootstrapQuery } from '@/lib/queries.ts'
import { Skeleton } from '@/components/ui/misc.tsx'

const looks: Record<MailboxStatus, { label: string; dot: string }> = {
  connected: { label: t('Verbunden'), dot: 'bg-green' },
  connecting: { label: t('Verbindet'), dot: 'bg-amber animate-pulse motion-reduce:animate-none' },
  syncing: { label: t('Import läuft'), dot: 'bg-blue animate-pulse motion-reduce:animate-none' },
  error: { label: t('Nicht verbunden'), dot: 'bg-red' },
  paused: { label: t('Pausiert'), dot: 'bg-faint' },
}

export function MailboxState({ status, className }: { status: MailboxStatus; className?: string }) {
  const { label, dot } = looks[status]
  return (
    <span
      className={cn('inline-flex items-center gap-2 text-sm whitespace-nowrap', status === 'error' ? 'text-red' : 'text-dim', className)}
    >
      <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', dot)} />
      {label}
    </span>
  )
}

export const mailboxLogsQuery = (id: number, every = 5000) =>
  queryOptions({
    queryKey: ['mailbox-logs', id],
    queryFn: () => api.get<MailboxLog[]>(`/mailboxes/${id}/logs`),
    refetchInterval: every,
  })

export function useMailboxPatch(id: number) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (patch: object) => api.patch<Mailbox>(`/mailboxes/${id}`, patch),
    onSuccess: () => client.invalidateQueries({ queryKey: bootstrapQuery.queryKey }),
  })
}

export function useMailboxSync() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (mailbox: Mailbox) => api.post(`/mailboxes/${mailbox.id}/sync`),
    onSuccess: (_result, mailbox) => {
      toast(t('{name} wird abgerufen', { name: mailbox.name }))
      void client.invalidateQueries({ queryKey: ['mailbox-logs', mailbox.id] })
    },
  })
}

export function LogList({ entries, limit }: { entries: MailboxLog[] | undefined; limit?: number }) {
  if (!entries) {
    return (
      <div className="grid gap-3 py-1">
        {[64, 48, 56].map((width) => (
          <Skeleton key={width} className="h-4" />
        ))}
      </div>
    )
  }
  if (!entries.length)
    return <p className="py-1 text-sm text-dim">{t('Noch keine Einträge. Sobald Solva das Postfach abruft, steht es hier.')}</p>
  const shown = limit ? entries.slice(0, limit) : entries
  return (
    <ol className="grid gap-2 text-sm">
      {shown.map((entry, index) => {
        const day = dayLabel(entry.at)
        const above = shown[index - 1]
        return (
          <li key={`${entry.at}-${index}`} className="grid grid-cols-[3.25rem_1fr] gap-x-2">
            {day !== t('Heute') && (!above || dayLabel(above.at) !== day) && (
              <span className="col-span-2 pt-2 pb-1 text-xs font-medium text-faint">{day}</span>
            )}
            <time className="text-faint tabular-nums" dateTime={new Date(entry.at).toISOString()}>
              {clockTime(entry.at)}
            </time>
            <span className={cn('min-w-0 text-pretty wrap-anywhere', entry.level === 'error' ? 'text-red' : 'text-dim')}>{entry.text}</span>
          </li>
        )
      })}
    </ol>
  )
}
