import { t } from '#shared/text.ts'
import { ContextMenu as BaseContext } from '@base-ui/react/context-menu'
import { Menu as Base } from '@base-ui/react/menu'
import { Check, ChevronRight } from 'lucide-react'
import type { ReactElement, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'
import { Keys } from './kbd.tsx'

interface MenuAction {
  label: string
  icon?: ReactNode
  hint?: string
  keys?: string
  checked?: boolean
  danger?: boolean
  disabled?: boolean
  onSelect?: () => void
  items?: MenuEntry[]
}

export type MenuEntry = MenuAction | { heading: string } | 'separator' | false | null | undefined

interface MenuProps {
  trigger: ReactElement
  items: MenuEntry[]
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom'
  className?: string
}

function Row({ item }: { item: MenuAction }) {
  return (
    <>
      {item.icon && (
        <span className={cn('flex size-4 shrink-0 items-center justify-center text-dim [&_svg]:size-4', item.danger && 'text-red')}>
          {item.icon}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{item.label}</span>
        {item.hint && <span className="text-xs text-pretty text-dim">{item.hint}</span>}
      </span>
      {item.checked && <Check className="size-4 shrink-0" aria-label={t('ausgewählt')} />}
      {item.keys && <Keys combo={item.keys} />}
    </>
  )
}

function Entries({ items }: { items: MenuEntry[] }) {
  return items.map((item, index) => {
    if (!item) return null
    if (item === 'separator') return <Base.Separator key={index} className="-mx-1 my-1 h-px bg-line" />
    if ('heading' in item) {
      return (
        <div key={index} className="px-2 pt-2 pb-1 text-xs text-faint">
          {item.heading}
        </div>
      )
    }
    if (item.items) {
      return (
        <Base.SubmenuRoot key={index}>
          <Base.SubmenuTrigger className="row-item data-popup-open:bg-active" disabled={item.disabled}>
            <Row item={{ ...item, items: undefined }} />
            <ChevronRight className="size-4 shrink-0 text-faint" />
          </Base.SubmenuTrigger>
          <Surface sideOffset={6} alignOffset={-4}>
            <Entries items={item.items} />
          </Surface>
        </Base.SubmenuRoot>
      )
    }
    return (
      <Base.Item
        key={index}
        disabled={item.disabled}
        onClick={item.onSelect}
        className={cn('row-item', item.danger && 'text-red data-highlighted:bg-red-soft')}
      >
        <Row item={item} />
      </Base.Item>
    )
  })
}

function Surface({
  children,
  className,
  ...position
}: { children: ReactNode; className?: string } & Pick<Base.Positioner.Props, 'align' | 'side' | 'sideOffset' | 'alignOffset'>) {
  return (
    <Base.Portal>
      <Base.Positioner {...position} collisionPadding={8} className="z-50 outline-none">
        <Base.Popup className={cn('popup max-h-(--available-height) max-w-80 min-w-48 overflow-y-auto p-1', className)}>
          {children}
        </Base.Popup>
      </Base.Positioner>
    </Base.Portal>
  )
}

export function Menu({ trigger, items, align = 'start', side = 'bottom', className }: MenuProps) {
  return (
    <Base.Root>
      <Base.Trigger render={trigger} />
      <Surface align={align} side={side} sideOffset={6} className={className}>
        <Entries items={items} />
      </Surface>
    </Base.Root>
  )
}

export function ContextMenu({
  trigger,
  items,
  onOpenChange,
}: {
  trigger: ReactElement
  items: MenuEntry[]
  onOpenChange?: (open: boolean) => void
}) {
  return (
    <BaseContext.Root onOpenChange={onOpenChange}>
      <BaseContext.Trigger render={trigger} />
      <Surface>
        <Entries items={items} />
      </Surface>
    </BaseContext.Root>
  )
}
