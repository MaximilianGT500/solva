import { PRIORITY_LABELS, STATUS_LABELS, TYPE_LABELS, type FieldType, type Priority, type Status, type TicketType } from '#shared/domain.ts'
import { firstName } from '#shared/placeholders.ts'
import { plural, t } from '#shared/text.ts'
import type { EventItem, Named } from '#shared/types.ts'
import { Link } from '@tanstack/react-router'
import {
  ArrowRightLeft,
  Clock3,
  Flag,
  Inbox,
  MailX,
  Merge,
  Smile,
  Split,
  Tag,
  TextCursorInput,
  TimerOff,
  Trash2,
  UserRound,
  Zap,
} from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { StatusIcon, Time } from '@/components/status.tsx'
import { cn } from '@/lib/cn.ts'
import { fieldText } from '@/lib/fields.ts'
import { fullDate } from '@/lib/format.ts'
import { rich, nodes, enumerate } from '@/lib/rich.tsx'

interface Sentence {
  icon: ReactNode
  did: ReactNode
  plain: ReactNode
  tone?: 'red' | 'amber'
}

const Strong = ({ children }: { children: ReactNode }) => <span className="font-medium text-fg">{children}</span>

const TicketLink = ({ id }: { id: number }) => (
  <Link
    to="/tickets/$id"
    params={{ id: String(id) }}
    search={{}}
    className="font-mono text-fg tabular-nums underline-offset-2 hover:underline"
  >
    {id}
  </Link>
)

const both = (icon: ReactNode, did: ReactNode, plain: ReactNode, tone?: Sentence['tone']): Sentence => ({
  icon,
  did,
  plain,
  ...(tone ? { tone } : {}),
})

const strong = (text: unknown) => <Strong>{String(text)}</Strong>
const named = (value: unknown) => value as Named | null
const tagged = (names: string[]) => ({ tags: strong(names.join(', ')) })

function describe(event: EventItem): Sentence {
  const data = event.data
  switch (event.type) {
    case 'created': {
      const plain = {
        email: t('Ticket per E-Mail eingegangen'),
        form: t('Ticket über das Kontaktformular eingegangen'),
        api: t('Ticket über die API angelegt'),
      }[data.channel as string]
      return both(<Inbox />, t('das Ticket angelegt'), plain ?? t('Ticket angelegt'))
    }
    case 'status': {
      const to = data.to as Status
      const status = strong(STATUS_LABELS[to])
      const icon = <StatusIcon status={to} className="size-3.5" />
      if (event.source === 'contact') return both(icon, null, rich('Durch die Antwort wieder {status}', { status }))
      return both(icon, rich('den Status auf {status} gesetzt', { status }), rich('Status auf {status} gesetzt', { status }))
    }
    case 'priority': {
      const priority = strong(PRIORITY_LABELS[data.to as Priority])
      return both(
        <Flag />,
        rich('die Priorität auf {priority} gesetzt', { priority }),
        rich('Priorität auf {priority} gesetzt', { priority }),
      )
    }
    case 'type': {
      if (!data.to) return both(<Tag />, t('den Typ entfernt'), t('Typ entfernt'))
      const type = strong(TYPE_LABELS[data.to as TicketType])
      return both(<Tag />, rich('den Typ auf {type} gesetzt', { type }), rich('Typ auf {type} gesetzt', { type }))
    }
    case 'assignee': {
      const to = named(data.to)
      if (!to) return both(<UserRound />, t('die Zuweisung aufgehoben'), t('Zuweisung aufgehoben'))
      if (event.actor?.id === to.id) return both(<UserRound />, t('das Ticket übernommen'), t('Ticket übernommen'))
      const name = strong(to.name)
      return both(<UserRound />, rich('das Ticket {name} zugewiesen', { name }), rich('{name} zugewiesen', { name }))
    }
    case 'team': {
      const to = named(data.to)
      if (!to) return both(<ArrowRightLeft />, t('das Team entfernt'), t('Team entfernt'))
      const name = strong(to.name)
      return both(<ArrowRightLeft />, rich('das Ticket an {name} gegeben', { name }), rich('An {name} gegeben', { name }))
    }
    case 'tags': {
      const added = (data.added as string[] | undefined) ?? []
      const removed = (data.removed as string[] | undefined) ?? []
      const did = [
        added.length > 0 && nodes(plural(added.length, 'das Tag {tags} hinzugefügt', 'die Tags {tags} hinzugefügt'), tagged(added)),
        removed.length > 0 && nodes(plural(removed.length, 'das Tag {tags} entfernt', 'die Tags {tags} entfernt'), tagged(removed)),
      ].filter(Boolean)
      const plain = [
        added.length > 0 && nodes(plural(added.length, 'Tag {tags} hinzugefügt', 'Tags {tags} hinzugefügt'), tagged(added)),
        removed.length > 0 && nodes(plural(removed.length, 'Tag {tags} entfernt', 'Tags {tags} entfernt'), tagged(removed)),
      ].filter(Boolean)
      return both(<Tag />, enumerate(did), enumerate(plain))
    }
    case 'subject': {
      const before = String(data.from)
      return both(<Tag />, t('den Betreff geändert, vorher „{before}“', { before }), t('Betreff geändert, vorher „{before}“', { before }))
    }
    case 'contact': {
      const name = strong(named(data.to)?.name)
      return both(<UserRound />, rich('den Kunden auf {name} geändert', { name }), rich('Kunde auf {name} geändert', { name }))
    }
    case 'merged': {
      if (!data.into) {
        const ticket = String(data.from)
        return both(<Merge />, t('Ticket {ticket} hier zusammengeführt', { ticket }), t('Ticket {ticket} hier zusammengeführt', { ticket }))
      }
      const ticket = <TicketLink id={Number(data.into)} />
      return both(
        <Merge />,
        rich('dieses Ticket in {ticket} zusammengeführt', { ticket }),
        rich('In Ticket {ticket} zusammengeführt', { ticket }),
      )
    }
    case 'split': {
      const ticket = <TicketLink id={Number(data.into ?? data.from)} />
      return data.into
        ? both(
            <Split />,
            rich('eine Nachricht in Ticket {ticket} ausgelagert', { ticket }),
            rich('Nachricht in Ticket {ticket} ausgelagert', { ticket }),
          )
        : both(<Split />, rich('dieses Ticket aus {ticket} ausgelagert', { ticket }), rich('Aus Ticket {ticket} ausgelagert', { ticket }))
    }
    case 'snoozed': {
      if (!data.until) return both(<Clock3 />, t('das Zurückstellen aufgehoben'), t('Zurückstellen aufgehoben'))
      const date = fullDate(Number(data.until))
      return both(<Clock3 />, t('das Ticket bis {date} zurückgestellt', { date }), t('Zurückgestellt bis {date}', { date }))
    }
    case 'woken':
      return both(<Clock3 />, t('das Ticket geweckt'), t('Ticket ist wieder aktiv'))
    case 'spam':
      return data.value === false
        ? both(<Trash2 />, t('die Spam-Markierung entfernt'), t('Kein Spam mehr'))
        : both(<Trash2 />, t('das Ticket als Spam markiert'), t('Als Spam markiert'))
    case 'trash':
      return data.value === false
        ? both(<Trash2 />, t('das Ticket wiederhergestellt'), t('Wiederhergestellt'))
        : both(<Trash2 />, t('das Ticket in den Papierkorb gelegt'), t('In den Papierkorb gelegt'))
    case 'sla': {
      const text = data.kind === 'solve' ? t('Frist zur Lösung verpasst') : t('Frist zur Antwort verpasst')
      return both(<TimerOff />, text, text, 'red')
    }
    case 'bounce': {
      const email = strong(data.email ?? t('den Empfänger'))
      const text = data.reason
        ? rich('Mail an {email} kam zurück: {reason}', { email, reason: String(data.reason) })
        : rich('Mail an {email} kam zurück', { email })
      return both(<MailX />, text, text, 'red')
    }
    case 'survey': {
      const score = strong(data.score === 'good' ? t('Gut') : t('Nicht gut'))
      const did = data.comment
        ? rich('die Hilfe mit {score} bewertet: „{comment}“', { score, comment: String(data.comment) })
        : rich('die Hilfe mit {score} bewertet', { score })
      return both(<Smile />, did, rich('Bewertung: {score}', { score }))
    }
    case 'field': {
      const field = strong(data.field)
      if (data.to === null) return both(<TextCursorInput />, rich('{field} geleert', { field }), rich('{field} geleert', { field }))
      const value = strong(fieldText(data.type as FieldType, String(data.to)))
      return both(
        <TextCursorInput />,
        rich('{field} auf {value} gesetzt', { field, value }),
        rich('{field} auf {value} gesetzt', { field, value }),
      )
    }
    case 'rule':
      return both(
        <Zap />,
        String(data.text ?? t('das Ticket bearbeitet')),
        t('Regel „{name}“ ausgeführt', { name: event.sourceName ?? '' }),
      )
  }
}

const speaker = (event: EventItem) => {
  if (event.type === 'sla' || event.type === 'bounce') return null
  if (event.source === 'user') return event.actor ? firstName(event.actor.name) : (event.sourceName ?? null)
  if (event.source === 'contact')
    return event.type === 'created' || event.type === 'status' ? null : (event.sourceName ?? event.actor?.name ?? null)
  if (event.source === 'rule')
    return event.type === 'rule' ? null : event.sourceName ? t('Regel „{name}“', { name: event.sourceName }) : null
  return null
}

export function groupEvents(events: EventItem[]) {
  const groups: EventItem[][] = []
  for (const event of events) {
    const last = groups.at(-1)
    const first = last?.[0]
    if (first && speaker(first) !== null && speaker(first) === speaker(event) && event.createdAt - first.createdAt < 180_000)
      last!.push(event)
    else groups.push([event])
  }
  return groups
}

export function EventLine({ events }: { events: EventItem[] }) {
  const sentences = events.map(describe)
  const who = speaker(events[0]!)
  const tone = sentences[0]!.tone
  return (
    <li className="flex items-start gap-3 px-1 py-1 text-xs text-dim sm:px-4">
      <span className={cn('flex h-4 w-8 shrink-0 items-center justify-center text-faint [&_svg]:size-3.5', tone === 'red' && 'text-red')}>
        {sentences[0]!.icon}
      </span>
      <span className={cn('min-w-0 flex-1 text-pretty', tone === 'red' && 'text-red')}>
        {who
          ? rich('{who} hat {what}', { who: <Strong>{who}</Strong>, what: enumerate(sentences.map((sentence) => sentence.did)) })
          : sentences.map((sentence, index) => (
              <Fragment key={index}>
                {index > 0 && ', '}
                {sentence.plain}
              </Fragment>
            ))}
      </span>
      <Time value={events.at(-1)!.createdAt} className="shrink-0 text-faint" />
    </li>
  )
}
