import { t } from '#shared/text.ts'
import { Combobox } from '@base-ui/react/combobox'
import { Check, Plus } from 'lucide-react'
import { useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { lower } from '@/lib/format.ts'
import { useField } from './field.tsx'

export interface PickerItem<T> {
  value: T
  label: string
  icon?: ReactNode
  hint?: string
  keywords?: string
  keys?: string
}

interface BaseProps<T> {
  items: PickerItem<T>[]
  trigger: ReactElement
  placeholder?: string
  empty?: ReactNode
  searchable?: boolean
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  open?: boolean
  onOpenChange?: (open: boolean) => void
  query?: string
  onQueryChange?: (query: string) => void
  remote?: boolean
  footer?: ReactNode
  create?: { label: (query: string) => ReactNode; run: (query: string) => void }
  className?: string
}

export interface SinglePickerProps<T> extends BaseProps<T> {
  multiple?: false
  value: T | undefined
  onChange: (value: T) => void
}

export interface MultiPickerProps<T> extends BaseProps<T> {
  multiple: true
  value: T[]
  onChange: (value: T[]) => void
}

export function Picker<T extends string | number | null>(props: SinglePickerProps<T> | MultiPickerProps<T>) {
  const {
    items,
    trigger,
    placeholder = t('Suchen …'),
    empty = t('Nichts gefunden'),
    searchable = items.length > 6,
    align = 'start',
    side = 'bottom',
    remote,
    footer,
    create,
    className,
  } = props
  const field = useField({})
  const [innerOpen, setInnerOpen] = useState(false)
  const [innerQuery, setInnerQuery] = useState('')
  const open = props.open ?? innerOpen
  const query = props.query ?? innerQuery
  const setOpen = (next: boolean) => {
    setInnerOpen(next)
    props.onOpenChange?.(next)
    if (!next) setQuery('')
  }
  const setQuery = (next: string) => {
    setInnerQuery(next)
    props.onQueryChange?.(next)
  }
  const selected = useMemo(() => {
    const wanted = props.multiple ? props.value : props.value === undefined ? [] : [props.value]
    return items.filter((item) => wanted.includes(item.value))
  }, [items, props.multiple, props.value])
  const { contains } = Combobox.useFilter({ sensitivity: 'base' })
  const fits = (item: PickerItem<T>, text: string) => contains(`${item.label} ${item.hint ?? ''} ${item.keywords ?? ''}`, text)
  const typed = query.trim()
  const offer = create && typed && !items.some((item) => lower(item.label) === lower(typed)) ? create : null
  const make = () => {
    offer?.run(typed)
    setQuery('')
    if (!props.multiple) setOpen(false)
  }
  const change = (next: PickerItem<T> | PickerItem<T>[] | null) => {
    if (props.multiple) {
      const known = new Set(items.map((item) => item.value))
      const hidden = props.value.filter((value) => !known.has(value))
      props.onChange([...hidden, ...(next as PickerItem<T>[]).map((item) => item.value)])
    } else if (next) {
      props.onChange((next as PickerItem<T>).value)
      setOpen(false)
    }
  }
  return (
    <Combobox.Root<PickerItem<T>, boolean>
      items={items}
      multiple={props.multiple ?? false}
      value={props.multiple ? selected : (selected[0] ?? null)}
      onValueChange={change}
      open={open}
      onOpenChange={setOpen}
      inputValue={query}
      onInputValueChange={(next, details) => {
        if (details.reason !== 'item-press') setQuery(next)
      }}
      itemToStringLabel={(item) => item.label}
      isItemEqualToValue={(left, right) => left.value === right.value}
      filter={remote ? null : fits}
      autoHighlight
    >
      <Combobox.Trigger {...(field.id ? field : { 'aria-label': placeholder })} render={trigger} />
      <Combobox.Portal>
        <Combobox.Positioner align={align} side={side} sideOffset={6} collisionPadding={8} className="z-50 outline-none">
          <Combobox.Popup aria-label={placeholder} className={cn('popup flex w-64 flex-col overflow-hidden', className)}>
            <div className={cn('border-b', !searchable && 'sr-only')}>
              <Combobox.Input
                placeholder={placeholder}
                aria-label={placeholder}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || !offer || items.some((item) => fits(item, query))) return
                  event.preventDefault()
                  event.stopPropagation()
                  make()
                }}
                className="h-9.5 w-full bg-transparent px-3 text-sm outline-none touch:text-lg"
              />
            </div>
            <Combobox.Empty className="px-3 py-4 text-center text-sm text-dim empty:hidden">{empty}</Combobox.Empty>
            <Combobox.List className="scroll-area max-h-[min(18rem,calc(var(--available-height)-6rem))] p-1 data-empty:p-0">
              {(item: PickerItem<T>) => (
                <Combobox.Item key={String(item.value)} value={item} className="row-item group">
                  {props.multiple && (
                    <span className="flex size-4 shrink-0 items-center justify-center rounded border border-line-strong text-black group-data-selected:border-fg group-data-selected:bg-fg">
                      <Combobox.ItemIndicator>
                        <Check className="size-3" strokeWidth={3} />
                      </Combobox.ItemIndicator>
                    </span>
                  )}
                  {item.icon && <span className="flex size-4 shrink-0 items-center justify-center">{item.icon}</span>}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint && <span className="max-w-[45%] shrink-0 truncate text-xs text-faint">{item.hint}</span>}
                  {!props.multiple && (
                    <Combobox.ItemIndicator>
                      <Check className="size-4" />
                    </Combobox.ItemIndicator>
                  )}
                </Combobox.Item>
              )}
            </Combobox.List>
            {(offer || footer) && (
              <div className="border-t p-1">
                {offer && (
                  <button type="button" className="row-item w-full hover:bg-active focus-visible:bg-active" onClick={make}>
                    <Plus className="size-4 text-dim" />
                    <span className="truncate">{offer.label(typed)}</span>
                  </button>
                )}
                {footer}
              </div>
            )}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}
