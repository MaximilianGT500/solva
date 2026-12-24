import { count } from '#shared/text.ts'
import type { EventItem, MessageItem, TimelineItem } from '#shared/types.ts'
import { useMemo, useState } from 'react'
import { Skeleton } from '@/components/ui/misc.tsx'
import type { ComposerMode } from './composer/composer.tsx'
import { EventLine, groupEvents } from './events.tsx'
import { Message } from './message.tsx'

type Block = { kind: 'message'; message: MessageItem } | { kind: 'events'; key: number; events: EventItem[] }

const isMessage = (item: TimelineItem): item is MessageItem => item.kind === 'message'

function toBlocks(items: TimelineItem[]) {
  const blocks: Block[] = []
  let run: EventItem[] = []
  const flush = () => {
    for (const events of groupEvents(run)) blocks.push({ kind: 'events', key: events[0]!.id, events })
    run = []
  }
  for (const item of items) {
    if (isMessage(item)) {
      flush()
      blocks.push({ kind: 'message', message: item })
    } else run.push(item)
  }
  flush()
  return blocks
}

interface TimelineProps {
  items: TimelineItem[]
  ticketId: number
  onOpen: (mode: ComposerMode, message: MessageItem) => void
}

export function Timeline({ items, ticketId, onOpen }: TimelineProps) {
  const [whole, setWhole] = useState(false)
  const blocks = useMemo(() => toBlocks(items), [items])
  const positions = blocks.flatMap((block, index) => (block.kind === 'message' ? [index] : []))
  const folds = !whole && positions.length > 6
  const from = (positions[0] ?? 0) + 1
  const to = positions.at(-3) ?? 0
  const hidden = folds ? positions.length - 4 : 0
  const render = (block: Block) =>
    block.kind === 'message' ? (
      <Message key={`m${block.message.id}`} message={block.message} ticketId={ticketId} onOpen={onOpen} />
    ) : (
      <EventLine key={`e${block.key}`} events={block.events} />
    )
  return (
    <ol className="flex flex-col gap-3">
      {folds ? (
        <>
          {blocks.slice(0, from).map(render)}
          <li className="flex items-center gap-3 py-1">
            <span className="h-px flex-1 bg-line" />
            <button
              type="button"
              onClick={() => setWhole(true)}
              className="h-7 rounded-full border border-line-strong px-3 text-xs text-dim hover:bg-hover hover:text-fg touch:h-10"
            >
              {count(hidden, 'ältere Nachricht anzeigen', 'ältere Nachrichten anzeigen')}
            </button>
            <span className="h-px flex-1 bg-line" />
          </li>
          {blocks.slice(to).map(render)}
        </>
      ) : (
        blocks.map(render)
      )}
    </ol>
  )
}

export const TimelineSkeleton = () => (
  <div className="flex flex-col gap-3" aria-hidden="true">
    {[3, 2, 4].map((lines, index) => (
      <div key={index} className="rounded-lg border px-5 py-4">
        <div className="flex items-center gap-3">
          <Skeleton className="size-8 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-2.5 w-44" />
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-2.5 pl-11">
          {Array.from({ length: lines }, (_, line) => (
            <Skeleton key={line} className={line === lines - 1 ? 'h-3 w-2/5' : 'h-3 w-full'} />
          ))}
        </div>
      </div>
    ))}
  </div>
)
