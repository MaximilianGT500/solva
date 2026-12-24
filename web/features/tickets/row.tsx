import { t } from '#shared/text.ts'
import type { TicketListItem } from '#shared/types.ts'
import { Link } from '@tanstack/react-router'
import { MailX, Paperclip, PencilLine } from 'lucide-react'
import { memo, type MouseEvent, type ReactNode } from 'react'
import { PriorityIcon, SlaChip, StatusIcon, TagChip, Time } from '@/components/status.tsx'
import { Checkbox } from '@/components/ui/controls.tsx'
import { Avatar, Skeleton } from '@/components/ui/misc.tsx'
import { Tip } from '@/components/ui/tooltip.tsx'
import { cn } from '@/lib/cn.ts'
import type { TicketSearch } from '@/lib/ticket-search.ts'

interface TicketRowProps {
  ticket: TicketListItem
  search: TicketSearch
  selected: boolean
  selecting: boolean
  marked: boolean
  onSelect: (id: number, checked: boolean, range: boolean) => void
}

const Mark = ({ label, children }: { label: string; children: ReactNode }) => (
  <Tip label={label}>
    <span
      className="pointer-events-auto relative z-10 flex size-4 items-center justify-center [&_svg]:size-3.5"
      role="img"
      aria-label={label}
    >
      {children}
    </span>
  </Tip>
)

export const TicketRow = memo(function TicketRow({ ticket, search, selected, selecting, marked, onSelect }: TicketRowProps) {
  const done = ticket.status === 'solved' || ticket.status === 'closed'
  return (
    <li
      data-ticket={ticket.id}
      className={cn(
        'group relative flex gap-3 border-b px-3 py-3 transition-colors duration-75 hover:bg-hover sm:px-4 lg:h-11 lg:items-center lg:py-0',
        '[contain-intrinsic-size:auto_44px] [content-visibility:auto]',
        'has-[a:focus-visible]:bg-hover has-[a:focus-visible]:before:absolute has-[a:focus-visible]:before:inset-y-0 has-[a:focus-visible]:before:left-0 has-[a:focus-visible]:before:w-0.5 has-[a:focus-visible]:before:bg-fg',
        marked && 'bg-hover',
        selected && 'bg-active hover:bg-active',
      )}
    >
      <Link
        to="/tickets/$id"
        params={{ id: String(ticket.id) }}
        search={search}
        className="absolute inset-0 outline-none"
        aria-label={`${ticket.unread ? t('Ungelesen: ') : ''}${ticket.subject}, ${ticket.contact.name}`}
        draggable={false}
      />
      <span className="relative z-10 flex size-5 shrink-0 items-center justify-center lg:size-4">
        <span
          aria-hidden="true"
          className={cn(
            'size-2 rounded-full bg-blue group-hover:hidden group-focus-within:hidden touch:group-hover:block',
            (!ticket.unread || selecting || selected) && 'hidden',
            selecting && 'touch:hidden',
          )}
        />
        <span
          className={cn('group-hover:block group-focus-within:block', selecting || selected ? 'block' : 'hidden touch:group-hover:hidden')}
          onClickCapture={(event: MouseEvent) => {
            if (!event.shiftKey) return
            event.preventDefault()
            event.stopPropagation()
            onSelect(ticket.id, !selected, true)
          }}
        >
          <Checkbox
            checked={selected}
            onChange={(checked) => onSelect(ticket.id, checked, false)}
            label={t('Ticket {id} auswählen', { id: ticket.id })}
          />
        </span>
      </span>

      <span className="pointer-events-none relative hidden min-w-0 flex-1 items-center gap-3 lg:flex">
        <PriorityIcon priority={ticket.priority} label />
        <StatusIcon status={ticket.status} label />
        <span className={cn('w-40 shrink-0 truncate text-sm xl:w-44', ticket.unread ? 'font-medium text-fg' : 'text-dim')}>
          {ticket.contact.name}
        </span>
        <span className="w-11 shrink-0 font-mono text-xs text-faint tabular-nums">{ticket.id}</span>
        <span className="min-w-0 flex-1 truncate text-sm">
          <span className={cn(ticket.unread ? 'font-medium text-white' : done ? 'text-dim' : 'text-fg')}>{ticket.subject}</span>
          <span className="ml-2 text-faint">{ticket.snippet}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {ticket.failed && (
            <Mark label={t('Eine Antwort wurde nicht zugestellt')}>
              <MailX className="text-red" />
            </Mark>
          )}
          {ticket.draft && (
            <Mark label={t('Du hast hier einen Entwurf')}>
              <PencilLine className="text-amber" />
            </Mark>
          )}
          {ticket.attachmentCount > 0 && (
            <Mark
              label={
                ticket.attachmentCount === 1 ? t('1 Anhang') : t('{attachmentCount} Anhänge', { attachmentCount: ticket.attachmentCount })
              }
            >
              <Paperclip className="text-faint" />
            </Mark>
          )}
          {ticket.tags.slice(0, 2).map((tag) => (
            <TagChip key={tag.id} tag={tag} className="hidden max-w-32 xl:inline-flex" />
          ))}
          {ticket.tags.length > 2 && <span className="hidden text-xs text-faint xl:inline">+{ticket.tags.length - 2}</span>}
          <span className="pointer-events-auto relative z-10 flex">
            <SlaChip sla={ticket.sla} />
          </span>
        </span>
        <span className="flex w-6 shrink-0 justify-center">
          {ticket.assignee ? (
            <Tip label={t('Zugewiesen an {name}', { name: ticket.assignee.name })}>
              <span className="pointer-events-auto relative z-10 flex">
                <Avatar name={ticket.assignee.name} />
              </span>
            </Tip>
          ) : (
            <span className="size-6 rounded-full border border-dashed border-line-strong" role="img" aria-label={t('Nicht zugewiesen')} />
          )}
        </span>
        <Time value={ticket.lastMessageAt} className={cn('w-14 shrink-0 text-right text-xs', ticket.unread ? 'text-fg' : 'text-faint')} />
      </span>

      <span className="pointer-events-none relative flex min-w-0 flex-1 flex-col gap-1 lg:hidden">
        <span className="flex items-center gap-2">
          <StatusIcon status={ticket.status} label />
          <span className={cn('min-w-0 flex-1 truncate text-sm', ticket.unread ? 'font-medium text-fg' : 'text-dim')}>
            {ticket.contact.name}
          </span>
          {ticket.priority !== 'normal' && ticket.priority !== 'low' && <PriorityIcon priority={ticket.priority} label />}
          {ticket.failed && <MailX className="size-3.5 text-red" aria-label={t('Nicht zugestellt')} />}
          <Time value={ticket.lastMessageAt} className={cn('text-xs', ticket.unread ? 'text-fg' : 'text-faint')} />
        </span>
        <span className={cn('truncate text-base', ticket.unread ? 'font-medium text-white' : done ? 'text-dim' : 'text-fg')}>
          {ticket.subject}
        </span>
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm text-faint">{ticket.snippet}</span>
          <SlaChip sla={ticket.sla} />
          {ticket.assignee && <Avatar name={ticket.assignee.name} size="xs" />}
        </span>
      </span>
    </li>
  )
})

const widths = ['w-2/3', 'w-1/2', 'w-3/4', 'w-5/12', 'w-3/5']

export const RowSkeletons = ({ rows = 14 }: { rows?: number }) =>
  Array.from({ length: rows }, (_, index) => (
    <li key={index} aria-hidden="true" className="flex h-19 items-center gap-3 border-b px-4 lg:h-11">
      <Skeleton className="size-4 rounded-full" />
      <Skeleton className="size-4 rounded-full" />
      <Skeleton className="hidden h-3 w-32 lg:block" />
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <Skeleton className={cn('h-3', widths[index % widths.length])} />
        <Skeleton className="h-3 w-1/3 lg:hidden" />
      </span>
      <Skeleton className="size-6 rounded-full" />
      <Skeleton className="hidden h-3 w-10 lg:block" />
    </li>
  ))
