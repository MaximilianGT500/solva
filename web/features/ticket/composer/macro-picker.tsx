import { PRIORITY_LABELS, STATUS_LABELS, TYPE_LABELS } from '#shared/domain.ts'
import { fillPlaceholders, firstName, type PlaceholderValues } from '#shared/placeholders.ts'
import { t } from '#shared/text.ts'
import type { Bootstrap, Macro, MacroActions, Me } from '#shared/types.ts'
import { Command } from 'cmdk'
import { X } from 'lucide-react'
import { useState, type ReactElement } from 'react'
import { ButtonLink } from '@/components/ui/button.tsx'
import { Popover } from '@/components/ui/popover.tsx'
import { useBootstrap } from '@/lib/queries.ts'

interface MacroPickerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  values: PlaceholderValues
  onPick: (macro: Macro) => void
  trigger: ReactElement
}

export function MacroPicker({ open, onOpenChange, values, onPick, trigger }: MacroPickerProps) {
  const { macros } = useBootstrap()
  const sorted = macros.toSorted((left, right) => right.uses - left.uses)
  const [active, setActive] = useState('')
  const current = sorted.find((macro) => String(macro.id) === active) ?? sorted[0]
  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      trigger={trigger}
      side="top"
      align="start"
      className="w-[min(38rem,calc(100vw-1rem))] p-0"
    >
      <Command
        label={t('Textbausteine')}
        value={active || String(sorted[0]?.id ?? '')}
        onValueChange={setActive}
        filter={(_value, search, keywords) => ((keywords ?? []).join(' ').toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}
      >
        <Command.Input
          autoFocus
          placeholder={t('Textbaustein suchen')}
          className="h-10 w-full border-b bg-transparent px-3.5 text-sm outline-none touch:text-lg"
        />
        <div className="flex h-72">
          <Command.List className="scroll-area w-full shrink-0 p-1 sm:w-60 sm:border-r">
            <Command.Empty className="px-3 py-8 text-center text-sm text-dim">{t('Kein Textbaustein gefunden.')}</Command.Empty>
            {sorted.map((macro) => (
              <Command.Item
                key={macro.id}
                value={String(macro.id)}
                keywords={[macro.title, macro.html.replace(/<[^>]+>/g, ' ')]}
                onSelect={() => {
                  onOpenChange(false)
                  onPick(macro)
                }}
                className="row-item data-[selected=true]:bg-active"
              >
                <span className="truncate">{macro.title}</span>
              </Command.Item>
            ))}
          </Command.List>
          <div className="scroll-area hidden min-w-0 flex-1 px-4 py-3 sm:block">
            {current && (
              <div className="prose-mail text-sm text-dim" dangerouslySetInnerHTML={{ __html: fillPlaceholders(current.html, values) }} />
            )}
          </div>
        </div>
        <div className="flex items-center justify-end border-t p-1.5">
          <ButtonLink to="/einstellungen/textbausteine" variant="ghost" size="sm">
            {t('Textbausteine verwalten')}
          </ButtonLink>
        </div>
      </Command>
    </Popover>
  )
}

interface ValueSource {
  contact?: { name: string; email: string } | undefined
  ticket?: { id: number; subject: string } | undefined
  mailbox?: { name: string; email: string } | null | undefined
  me: Me
}

export const placeholderValues = ({ contact, ticket, mailbox, me }: ValueSource): PlaceholderValues => ({
  'agent.vorname': firstName(me.name),
  'agent.name': me.name,
  ...(contact ? { 'kunde.vorname': firstName(contact.name), 'kunde.name': contact.name, 'kunde.email': contact.email } : {}),
  ...(ticket ? { 'ticket.nummer': `#${ticket.id}`, 'ticket.betreff': ticket.subject } : {}),
  ...(mailbox ? { 'postfach.name': mailbox.name, 'postfach.email': mailbox.email } : {}),
})

export function describeActions(actions: MacroActions, data: Bootstrap): { key: keyof MacroActions; text: string }[] {
  const list: { key: keyof MacroActions; text: string }[] = []
  if (actions.status) list.push({ key: 'status', text: t('Status {value}', { value: STATUS_LABELS[actions.status] }) })
  if (actions.priority) list.push({ key: 'priority', text: t('Priorität {value}', { value: PRIORITY_LABELS[actions.priority] }) })
  if (actions.type) list.push({ key: 'type', text: t('Typ {value}', { value: TYPE_LABELS[actions.type] }) })
  if (actions.assign) {
    list.push({
      key: 'assign',
      text:
        actions.assign === 'me'
          ? t('Mir zuweisen')
          : t('An {name}', { name: data.users.find((user) => user.id === actions.assign)?.name ?? t('Unbekannt') }),
    })
  }
  if (actions.addTags?.length) {
    const names = actions.addTags.flatMap((id) => data.tags.find((tag) => tag.id === id)?.name ?? [])
    if (names.length) list.push({ key: 'addTags', text: `${names.length === 1 ? t('Tag') : t('Tags')} ${names.join(', ')}` })
  }
  return list
}

export function ActionChips({ actions, onChange }: { actions: MacroActions; onChange: (actions: MacroActions) => void }) {
  const data = useBootstrap()
  const list = describeActions(actions, data)
  if (!list.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-dim">{t('Beim Senden:')}</span>
      {list.map((entry) => (
        <span key={entry.key} className="inline-flex h-6 items-center gap-1 rounded-md bg-active pr-0.5 pl-2">
          {entry.text}
          <button
            type="button"
            aria-label={t('{name} weglassen', { name: entry.text })}
            onClick={() => {
              const { [entry.key]: _dropped, ...rest } = actions
              onChange(rest)
            }}
            className="flex size-5 items-center justify-center rounded text-faint hover:text-fg"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
    </div>
  )
}
