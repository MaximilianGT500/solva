import { plural, t } from '#shared/text.ts'
import type { SearchHit } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { TicketStub } from '@/components/logo.tsx'
import { StatusIcon, Time } from '@/components/status.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { SearchInput } from '@/components/ui/field.tsx'
import { api, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { useDebounced } from '@/lib/hooks.ts'
import { searchQuery } from '@/lib/queries.ts'

interface MergeSource {
  id: number
  subject: string
  status: SearchHit['status']
  contact: { name: string }
  lastMessageAt: number
}

interface MergeDialogProps {
  sources: MergeSource[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onMerged?: (into: number) => void
}

type Candidate = Pick<SearchHit, 'id' | 'subject' | 'status' | 'contact' | 'lastMessageAt'>

export function MergeDialog({ sources, open, onOpenChange, onMerged }: MergeDialogProps) {
  const client = useQueryClient()
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const term = useDebounced(query)
  const { data } = useQuery(searchQuery(open ? term : ''))
  const several = sources.length > 1
  const own: Candidate[] = sources.map((source) => ({ ...source, contact: source.contact.name }))
  const found: Candidate[] =
    term.trim().length > 1 ? (data?.tickets ?? []).filter((hit) => !sources.some((source) => source.id === hit.id)) : []
  const candidates = several && !term ? own.toSorted((left, right) => left.id - right.id) : found
  const chosen = target ?? (several && !term ? (candidates[0]?.id ?? null) : null)
  const moving = sources.filter((source) => source.id !== chosen)

  const close = (next: boolean) => {
    onOpenChange(next)
    if (next) return
    setQuery('')
    setTarget(null)
  }

  const merge = async () => {
    if (!chosen) return
    setBusy(true)
    try {
      for (const source of moving) await api.post(`/tickets/${source.id}/merge`, { into: chosen })
      await client.invalidateQueries()
      toast(t('In Ticket {chosen} zusammengeführt', { chosen }))
      close(false)
      onMerged?.(chosen)
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={several ? t('{n} Tickets zusammenführen', { n: sources.length }) : t('Ticket zusammenführen')}
      description={
        several
          ? t('Wähle das Ticket, das bestehen bleibt. Alle Nachrichten der anderen wandern hinein.')
          : t('Such das Ticket, in das alle Nachrichten wandern sollen.')
      }
      onSubmit={() => void merge()}
      footer={
        <>
          <p className="mr-auto text-sm text-dim">
            {chosen
              ? plural(moving.length, '{n} Ticket wird in {chosen} aufgehen.', '{n} Tickets werden in {chosen} aufgehen.', { chosen })
              : ''}
          </p>
          <Button onClick={() => close(false)}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" disabled={!chosen} loading={busy}>
            {t('Zusammenführen')}
          </Button>
        </>
      }
    >
      <SearchInput
        size="md"
        value={query}
        onChange={setQuery}
        placeholder={several ? t('Oder ein anderes Ticket suchen') : t('Nummer, Betreff oder Kunde')}
      />
      <ul className="mt-3 flex min-h-40 flex-col gap-1">
        {candidates.map((candidate) => (
          <li key={candidate.id}>
            <button
              type="button"
              aria-pressed={candidate.id === chosen}
              onClick={() => setTarget(candidate.id)}
              className={cn(
                'flex w-full items-center gap-3 rounded-md border border-transparent px-3 py-2 text-left hover:bg-hover',
                candidate.id === chosen && 'border-fg bg-active hover:bg-active',
              )}
            >
              <TicketStub id={candidate.id} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{candidate.subject}</span>
                <span className="block truncate text-xs text-dim">{candidate.contact}</span>
              </span>
              <StatusIcon status={candidate.status} label />
              <Time value={candidate.lastMessageAt} className="w-14 text-right text-xs text-faint" />
            </button>
          </li>
        ))}
        {!candidates.length && (
          <li className="py-10 text-center text-sm text-dim">
            {term.trim().length > 1 ? t('Kein passendes Ticket gefunden.') : t('Gib mindestens zwei Zeichen ein.')}
          </li>
        )}
      </ul>
    </Dialog>
  )
}
