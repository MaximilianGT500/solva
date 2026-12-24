import { t } from '#shared/text.ts'
import type { Address } from '#shared/types.ts'
import { Combobox } from '@base-ui/react/combobox'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { api } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { useDebounced } from '@/lib/hooks.ts'
import type { ContactPage } from '@/lib/queries.ts'

const VALID = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/

function parseAddresses(text: string): Address[] {
  return text
    .split(/[,;\n]+/)
    .map((part) => {
      const match = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(part)
      return match ? { name: match[1]!.trim(), email: match[2]!.trim().toLowerCase() } : { name: '', email: part.trim().toLowerCase() }
    })
    .filter((entry) => entry.email)
}

export const isAddress = (value: string) => VALID.test(value)

interface RecipientsProps {
  label: string
  value: Address[]
  onChange: (value: Address[]) => void
  autoFocus?: boolean
  placeholder?: string
  single?: boolean
  aside?: ReactNode
  className?: string
}

export function Recipients({ label, value, onChange, autoFocus, placeholder, single, aside, className }: RecipientsProps) {
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const term = useDebounced(text, 150)
  const { data } = useQuery({
    queryKey: ['contacts', 'recipients', term],
    queryFn: () => api.get<ContactPage>('/contacts', { q: term, limit: 8 }),
    enabled: term.trim().length > 0,
    placeholderData: (previous) => previous,
  })
  const taken = new Set(value.map((entry) => entry.email))
  const people: Address[] = text.trim()
    ? (data?.items ?? []).filter((person) => !taken.has(person.email)).map(({ name, email }) => ({ name, email }))
    : []

  const add = (entries: Address[]) => {
    const fresh = entries.filter(
      (entry, index) => !taken.has(entry.email) && entries.findIndex((other) => other.email === entry.email) === index,
    )
    if (fresh.length) onChange(single ? fresh.slice(-1) : [...value, ...fresh])
    setText('')
    setOpen(false)
  }
  const commit = () => {
    const entries = parseAddresses(text)
    if (!entries.length || !entries.every((entry) => isAddress(entry.email))) return false
    add(entries)
    return true
  }

  return (
    <div className={cn('flex items-start gap-3 border-b px-3.5 py-1.5', className)}>
      <label htmlFor={id} className="w-10 shrink-0 pt-1 text-sm text-dim">
        {label}
      </label>
      <Combobox.Root
        items={people}
        multiple
        value={value}
        onValueChange={(next: Address[]) => {
          if (next.length > value.length) add(next.slice(value.length))
          else onChange(next)
        }}
        inputValue={text}
        onInputValueChange={(next, details) => {
          if (details.reason === 'item-press') return
          setText(next)
          setOpen(next.trim().length > 0)
        }}
        open={open && people.length > 0}
        onOpenChange={setOpen}
        itemToStringLabel={(entry: Address) => entry.name || entry.email}
        isItemEqualToValue={(left: Address, right: Address) => left.email === right.email}
        filter={null}
        autoHighlight
      >
        <Combobox.Chips className="flex min-h-7 min-w-0 flex-1 flex-wrap items-center gap-1">
          {value.map((entry) => {
            const valid = isAddress(entry.email)
            return (
              <Combobox.Chip
                key={entry.email}
                title={entry.email}
                className={cn(
                  'flex h-6 max-w-full items-center gap-1 rounded-md border bg-active pr-0.5 pl-2 text-xs outline-none data-highlighted:border-fg touch:h-8',
                  valid ? 'border-line-strong' : 'border-red/50 bg-red-soft text-red',
                )}
              >
                <span className="truncate">{entry.name || entry.email}</span>
                <Combobox.ChipRemove
                  aria-label={t('{name} entfernen', { name: entry.name || entry.email })}
                  className="flex size-5 items-center justify-center rounded text-faint hover:text-fg"
                >
                  <X className="size-3" />
                </Combobox.ChipRemove>
              </Combobox.Chip>
            )
          })}
          <Combobox.Input
            id={id}
            autoFocus={autoFocus}
            type="email"
            autoComplete="off"
            placeholder={value.length ? '' : placeholder}
            className="h-6 min-w-32 flex-1 bg-transparent text-sm outline-none touch:h-8 touch:text-lg"
            onKeyDown={(event) => {
              if (['Enter', ',', ';', 'Tab'].includes(event.key) && text.trim()) {
                const listed = open && people.length > 0 && event.key === 'Enter'
                if (listed && !isAddress(text.trim())) return
                if (commit()) event.preventDefault()
                else if (event.key !== 'Tab') event.preventDefault()
              }
            }}
            onBlur={() => {
              if (text.trim()) commit()
            }}
            onPaste={(event) => {
              const pasted = parseAddresses(event.clipboardData.getData('text'))
              if (!pasted.length || !pasted.every((entry) => isAddress(entry.email))) return
              event.preventDefault()
              add(pasted)
            }}
          />
        </Combobox.Chips>
        <Combobox.Portal>
          <Combobox.Positioner align="start" sideOffset={6} className="z-60 outline-none">
            <Combobox.Popup className="popup w-80 p-1">
              <Combobox.List>
                {(person: Address) => (
                  <Combobox.Item key={person.email} value={person} className="row-item">
                    <span className="min-w-0 flex-1 truncate">{person.name}</span>
                    <span className="max-w-[55%] truncate text-xs text-dim">{person.email}</span>
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
      {aside && <span className="flex shrink-0 items-center pt-0.5">{aside}</span>}
    </div>
  )
}
