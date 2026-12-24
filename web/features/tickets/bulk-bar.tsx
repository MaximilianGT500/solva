import {
  ArchiveRestore,
  CircleCheck,
  Clock3,
  Ellipsis,
  MailOpen,
  Mail,
  Merge,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Trash2,
  UserRoundPlus,
  X,
} from 'lucide-react'
import { AssigneePicker, PriorityPicker, StatusPicker, TagPicker } from '@/components/pickers.tsx'
import { PriorityIcon, StatusIcon } from '@/components/status.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { t } from '#shared/text.ts'
import type { TicketListItem } from '#shared/types.ts'
import { number } from '@/lib/format.ts'
import { useIsAdmin } from '@/lib/queries.ts'
import type { TicketActions } from './actions.ts'

export type BulkPicker = 'assign' | 'status' | 'priority' | 'tags' | null

interface BulkBarProps {
  tickets: TicketListItem[]
  view: string
  picker: BulkPicker
  onPicker: (picker: BulkPicker) => void
  actions: TicketActions
  onSnooze: () => void
  onMerge: () => void
  onClear: () => void
}

const same = <T,>(values: T[]) => (values.length && values.every((value) => value === values[0]) ? values[0] : undefined)

export function BulkBar({ tickets, view, picker, onPicker, actions, onSnooze, onMerge, onClear }: BulkBarProps) {
  const isAdmin = useIsAdmin()
  const ids = tickets.map((ticket) => ticket.id)
  const bind = (name: Exclude<BulkPicker, null>) => ({
    open: picker === name,
    onOpenChange: (open: boolean) => onPicker(open ? name : null),
    side: 'top' as const,
  })
  const common = tickets.map((ticket) => ticket.tags.map((tag) => tag.id))
  const shared = common.length ? common[0]!.filter((id) => common.every((list) => list.includes(id))) : []
  const label = 'max-md:hidden'
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-2 pb-[max(1rem,env(safe-area-inset-bottom))] lg:left-60">
      <div
        role="toolbar"
        aria-label={t('Aktionen für die Auswahl')}
        className="pointer-events-auto flex max-w-full animate-appear items-center gap-1 rounded-xl bg-raised p-1.5 shadow-popup"
      >
        <span className="px-2.5 text-sm font-medium whitespace-nowrap tabular-nums">
          {number(ids.length)} <span className="text-dim">{t('ausgewählt')}</span>
        </span>
        <span className="mx-1 h-5 w-px bg-line-strong" />
        {view === 'trash' ? (
          <>
            <Button variant="ghost" icon={<ArchiveRestore />} onClick={() => void actions.trash(ids, false).then(onClear)}>
              {t('Wiederherstellen')}
            </Button>
            {isAdmin && (
              <Button variant="quiet" icon={<Trash2 />} onClick={() => void actions.purge(ids).then((ok) => ok && onClear())}>
                {t('Endgültig löschen')}
              </Button>
            )}
          </>
        ) : view === 'spam' ? (
          <>
            <Button variant="ghost" icon={<ShieldCheck />} onClick={() => void actions.spam(ids, false).then(onClear)}>
              {t('Kein Spam')}
            </Button>
            <Button variant="ghost" icon={<Trash2 />} onClick={() => void actions.trash(ids, true).then(onClear)}>
              {t('Papierkorb')}
            </Button>
          </>
        ) : (
          <>
            <AssigneePicker
              {...bind('assign')}
              value={same(tickets.map((ticket) => ticket.assignee?.id ?? null))}
              onChange={(value) => void actions.assign(ids, value)}
              trigger={
                <Button variant="ghost" icon={<UserRoundPlus />} aria-label={t('Zuweisen')}>
                  <span className={label}>{t('Zuweisen')}</span>
                </Button>
              }
            />
            <StatusPicker
              {...bind('status')}
              value={same(tickets.map((ticket) => ticket.status))}
              onChange={(value) => void actions.status(ids, value)}
              trigger={
                <Button variant="ghost" icon={<StatusIcon status="open" />} aria-label={t('Status')}>
                  <span className={label}>{t('Status')}</span>
                </Button>
              }
            />
            <PriorityPicker
              {...bind('priority')}
              value={same(tickets.map((ticket) => ticket.priority))}
              onChange={(value) => void actions.priority(ids, value)}
              trigger={
                <Button variant="ghost" icon={<PriorityIcon priority="high" />} aria-label={t('Priorität')} className="max-sm:hidden">
                  <span className={label}>{t('Priorität')}</span>
                </Button>
              }
            />
            <TagPicker
              {...bind('tags')}
              value={shared}
              onChange={(value) => {
                const addTags = value.filter((id) => !shared.includes(id))
                const removeTags = shared.filter((id) => !value.includes(id))
                void actions.apply(ids, { ...(addTags.length ? { addTags } : {}), ...(removeTags.length ? { removeTags } : {}) }, null)
              }}
              trigger={
                <Button variant="ghost" icon={<Tag />} aria-label={t('Tags')} className="max-sm:hidden">
                  <span className={label}>{t('Tags')}</span>
                </Button>
              }
            />
            <Button
              variant="ghost"
              icon={<CircleCheck />}
              aria-label={t('Lösen')}
              onClick={() => void actions.status(ids, 'solved').then(onClear)}
            >
              <span className={label}>{t('Lösen')}</span>
            </Button>
            <Menu
              side="top"
              align="end"
              trigger={
                <Button variant="ghost" square aria-label={t('Weitere Aktionen')}>
                  <Ellipsis />
                </Button>
              }
              items={[
                { label: t('Zurückstellen'), icon: <Clock3 />, keys: 'z', onSelect: onSnooze },
                { label: t('Zusammenführen'), icon: <Merge />, onSelect: onMerge },
                'separator',
                { label: t('Als gelesen markieren'), icon: <MailOpen />, onSelect: () => void actions.read(ids, true) },
                { label: t('Als ungelesen markieren'), icon: <Mail />, keys: 'u', onSelect: () => void actions.read(ids, false) },
                'separator',
                {
                  label: t('Als Spam markieren'),
                  icon: <ShieldAlert />,
                  keys: '!',
                  onSelect: () => void actions.spam(ids, true).then(onClear),
                },
                {
                  label: t('In den Papierkorb'),
                  icon: <Trash2 />,
                  keys: '#',
                  danger: true,
                  onSelect: () => void actions.trash(ids, true).then(onClear),
                },
              ]}
            />
          </>
        )}
        <span className="mx-1 h-5 w-px bg-line-strong" />
        <IconButton label={t('Auswahl aufheben')} keys="escape" onClick={onClear}>
          <X />
        </IconButton>
      </div>
    </div>
  )
}
