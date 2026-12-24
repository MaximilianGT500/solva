import { Popover as Base } from '@base-ui/react/popover'
import { useRef, type ReactElement, type ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

interface PopoverProps {
  trigger: ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  className?: string
  children: ReactNode | ((close: () => void) => ReactNode)
}

export function Popover({ trigger, open, onOpenChange, align = 'start', side = 'bottom', className, children }: PopoverProps) {
  const actions = useRef<Base.Root.Actions | null>(null)
  return (
    <Base.Root {...(open === undefined ? {} : { open })} onOpenChange={onOpenChange} actionsRef={actions}>
      <Base.Trigger render={trigger} />
      <Base.Portal>
        <Base.Positioner align={align} side={side} sideOffset={6} collisionPadding={8} className="z-50 outline-none">
          <Base.Popup className={cn('popup max-h-(--available-height) w-72 overflow-y-auto p-3', className)}>
            {typeof children === 'function' ? children(() => actions.current?.close()) : children}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  )
}
