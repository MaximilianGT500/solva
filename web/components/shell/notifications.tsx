import { t } from '#shared/text.ts'
import type { Notification } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { AtSign, Bell, CircleAlert, Inbox, MailX, MessageSquare, Smile, TimerOff, UserRoundCheck, Zap } from 'lucide-react'
import type { ReactNode } from 'react'
import { api } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { useShortcuts } from '@/lib/hooks.ts'
import { notificationsQuery } from '@/lib/queries.ts'
import { createStore, useStore } from '@/lib/store.ts'
import { drawer } from '@/lib/ui.ts'
import { Time } from '../status.tsx'
import { Button } from '../ui/button.tsx'
import { Empty, Skeleton } from '../ui/misc.tsx'
import { Popover } from '../ui/popover.tsx'

const icons: Record<Notification['type'], ReactNode> = {
  assigned: <UserRoundCheck />,
  reply: <MessageSquare />,
  new: <Inbox />,
  mention: <AtSign />,
  sla: <TimerOff />,
  failed: <MailX />,
  mailbox: <CircleAlert />,
  survey: <Smile />,
  rule: <Zap />,
}

const opened = createStore(false)

export function NotificationsButton() {
  const open = useStore(opened)
  const client = useQueryClient()
  const navigate = useNavigate()
  const { data } = useQuery(notificationsQuery)
  useShortcuts({ b: () => opened.set(!open) })
  const read = async (ids?: number[]) => {
    await api.post('/notifications/read', ids ? { ids } : {})
    await client.invalidateQueries({ queryKey: notificationsQuery.queryKey })
  }
  const visit = (entry: Notification) => {
    opened.set(false)
    drawer.set(false)
    if (!entry.read) void read([entry.id])
    if (entry.ticketId) void navigate({ to: '/tickets/$id', params: { id: String(entry.ticketId) }, search: {} })
    else if (entry.type === 'mailbox') void navigate({ to: '/einstellungen/postfaecher' })
  }
  const unread = data?.unread ?? 0
  return (
    <Popover
      open={open}
      onOpenChange={opened.set}
      align="start"
      className="flex max-h-[min(32rem,var(--available-height))] w-[min(23rem,calc(100vw-1rem))] flex-col p-0"
      trigger={
        <Button variant="ghost" square aria-label={unread ? t('{unread} neue Benachrichtigungen', { unread }) : t('Benachrichtigungen')}>
          <span className="relative">
            <Bell />
            {unread > 0 && <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full border-2 border-bg bg-blue box-content" />}
          </span>
        </Button>
      }
    >
      <header className="flex h-11 shrink-0 items-center justify-between border-b pr-2 pl-3.5">
        <h2 className="text-sm font-medium">{t('Benachrichtigungen')}</h2>
        {unread > 0 && (
          <Button variant="ghost" size="sm" onClick={() => void read()}>
            {t('Alle gelesen')}
          </Button>
        )}
      </header>
      <div className="scroll-area min-h-0 flex-1 p-1">
        {!data && [0, 1, 2].map((index) => <Skeleton key={index} className="m-2 h-10" />)}
        {data?.items.length === 0 && (
          <Empty title={t('Alles gelesen')} body={t('Zuweisungen, Antworten und Fristen landen hier.')} className="py-10" />
        )}
        {data?.items.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => visit(entry)}
            className="flex w-full items-start gap-3 rounded-md px-2.5 py-2.5 text-left hover:bg-hover"
          >
            <span
              className={cn(
                'mt-0.5 [&_svg]:size-4',
                entry.type === 'failed' || entry.type === 'mailbox' ? 'text-red' : entry.type === 'sla' ? 'text-amber' : 'text-faint',
              )}
            >
              {icons[entry.type]}
            </span>
            <span className="min-w-0 flex-1">
              <span className={cn('block text-sm', entry.read ? 'text-dim' : 'font-medium text-fg')}>{entry.title}</span>
              {entry.body && <span className="block truncate text-xs text-dim">{entry.body}</span>}
            </span>
            <span className="flex shrink-0 items-center gap-2 pt-0.5">
              <Time value={entry.createdAt} className="text-xs text-faint" />
              <span className={cn('size-1.5 rounded-full', entry.read ? 'bg-transparent' : 'bg-blue')} />
            </span>
          </button>
        ))}
      </div>
    </Popover>
  )
}
