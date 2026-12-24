import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'

interface Drag {
  from: number
  to: number
  offset: number
  height: number
}

interface Measured {
  startY: number
  centers: number[]
  height: number
}

export const moved = <T>(list: T[], from: number, to: number) => {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function useReorder(size: number, onMove: (from: number, to: number) => void) {
  const rows = useRef<(HTMLElement | null)[]>([])
  const measured = useRef<Measured | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const finish = (commit: boolean) => {
    if (commit && drag && drag.to !== drag.from) onMove(drag.from, drag.to)
    measured.current = null
    setDrag(null)
  }
  const handle = (index: number) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      const boxes = rows.current.slice(0, size).map((row) => row!.getBoundingClientRect())
      event.currentTarget.setPointerCapture(event.pointerId)
      measured.current = { startY: event.clientY, centers: boxes.map((box) => box.top + box.height / 2), height: boxes[index]!.height }
      setDrag({ from: index, to: index, offset: 0, height: boxes[index]!.height })
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const start = measured.current
      if (!start) return
      const offset = event.clientY - start.startY
      const center = start.centers[index]! + offset
      const to = start.centers.filter((other, position) => position !== index && other < center).length
      setDrag({ from: index, to, offset, height: start.height })
    },
    onPointerUp: () => finish(true),
    onPointerCancel: () => finish(false),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
      if (event.key === 'Escape') finish(false)
      if (!step) return
      event.preventDefault()
      const to = index + step
      if (to >= 0 && to < size) onMove(index, to)
    },
  })
  const shift = (index: number) => {
    if (!drag) return 0
    if (index === drag.from) return drag.offset
    if (drag.from < index && index <= drag.to) return -drag.height
    if (drag.to <= index && index < drag.from) return drag.height
    return 0
  }
  const row = (index: number) => ({
    ref: (element: HTMLElement | null) => {
      rows.current[index] = element
    },
    'data-dragging': drag?.from === index || undefined,
    style: (drag
      ? {
          transform: `translateY(${shift(index)}px)`,
          transition: index === drag.from ? 'none' : 'transform 150ms var(--ease-out)',
          zIndex: index === drag.from ? 1 : undefined,
        }
      : undefined) as CSSProperties | undefined,
  })
  return { handle, row }
}
