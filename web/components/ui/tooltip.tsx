import { Tooltip } from '@base-ui/react/tooltip'
import type { ReactElement, ReactNode } from 'react'
import { Keys } from './kbd.tsx'

export function TipProvider({ children }: { children: ReactNode }) {
  return (
    <Tooltip.Provider delay={450} timeout={300}>
      {children}
    </Tooltip.Provider>
  )
}

interface TipProps {
  label: ReactNode
  keys?: string
  side?: 'top' | 'bottom' | 'left' | 'right'
  children: ReactElement
}

export function Tip({ label, keys, side = 'top', children }: TipProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={6} className="z-60">
          <Tooltip.Popup className="popup flex max-w-72 items-center gap-2 rounded-md bg-fg px-2 py-1 text-xs font-medium text-black">
            {label}
            {keys && <Keys combo={keys} inverted />}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
