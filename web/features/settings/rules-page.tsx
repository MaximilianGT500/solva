import { plural, t } from '#shared/text.ts'
import type { Rule } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowDown, ArrowUp, Copy, Ellipsis, GripVertical, Plus, SquarePen, Trash2, Zap } from 'lucide-react'
import { useState } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { ButtonLink, IconButton } from '@/components/ui/button.tsx'
import { Switch } from '@/components/ui/controls.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Empty, LoadError, Skeleton } from '@/components/ui/misc.tsx'
import { api } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { relative } from '@/lib/format.ts'
import { useNow } from '@/lib/hooks.ts'
import { usePageCommands, usePageTitle } from '@/lib/ui.ts'
import { rulesQuery } from './rule-data.tsx'
import { RuleSentence, useRuleNames, type RuleNames } from './rule-text.tsx'
import { moved, useReorder } from './tool-reorder.ts'
import { useAction } from './tool-shared.tsx'

const CreateLink = ({ variant }: { variant?: 'primary' | 'secondary' }) => (
  <ButtonLink to="/einstellungen/regeln/$id" params={{ id: t('neu') }} variant={variant} icon={<Plus />}>
    {t('Regel anlegen')}
  </ButtonLink>
)

const runsOf = (rule: Rule, now: number) =>
  rule.runs && rule.lastRunAt
    ? plural(rule.runs, '{n} Mal gelaufen, zuletzt {when}', '{n} Mal gelaufen, zuletzt {when}', { when: relative(rule.lastRunAt, now) })
    : t('Noch nie gelaufen')

interface RowProps {
  rule: Rule
  names: RuleNames
  position: number
  last: boolean
  reorder: ReturnType<typeof useReorder>
  onMove: (from: number, to: number) => void
}

function RuleRow({ rule, names, position, last, reorder, onMove }: RowProps) {
  const act = useAction([rulesQuery.queryKey])
  const navigate = useNavigate()
  const now = useNow()
  const [pending, setPending] = useState<boolean | null>(null)
  const enabled = pending ?? rule.enabled
  const toggle = async (next: boolean) => {
    setPending(next)
    await act(() => api.patch(`/rules/${rule.id}`, { enabled: next }), next ? t('Regel eingeschaltet') : t('Regel ausgeschaltet'))
    setPending(null)
  }
  const duplicate = async () => {
    const { name, event, match, conditions, actions } = rule
    await act(
      () => api.post('/rules', { name: t('{name} (Kopie)', { name }).slice(0, 100), enabled: false, event, match, conditions, actions }),
      t('Regel dupliziert'),
    )
  }
  const remove = async () => {
    const sure = await confirm({
      title: t('„{name}“ löschen?', { name: rule.name }),
      body: t('Bereits geänderte Tickets bleiben, wie sie sind.'),
      action: t('Löschen'),
      danger: true,
    })
    if (sure) await act(() => api.delete(`/rules/${rule.id}`), t('Regel gelöscht'))
  }
  return (
    <li
      {...reorder.row(position)}
      className="relative -mx-2 flex items-start gap-2 rounded-lg bg-bg px-2 py-4 transition-colors duration-75 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-line hover:bg-[#0f0f0f] data-dragging:bg-raised data-dragging:shadow-popup data-dragging:after:hidden sm:-mx-3 sm:gap-3 sm:px-3 sm:after:inset-x-3"
    >
      <button
        type="button"
        aria-label={t('{name} verschieben, Platz {value}. Mit den Pfeiltasten bewegen.', { name: rule.name, value: position + 1 })}
        {...reorder.handle(position)}
        className="relative z-10 -mt-1 -ml-1.5 flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-faint hover:text-fg active:cursor-grabbing touch:size-10"
      >
        <GripVertical className="size-4" />
      </button>
      <div className={cn('min-w-0 flex-1 transition-opacity duration-150', !enabled && 'opacity-55')}>
        <Link
          to="/einstellungen/regeln/$id"
          params={{ id: String(rule.id) }}
          className="rounded text-base font-medium before:absolute before:inset-0 before:rounded-lg"
        >
          {rule.name}
        </Link>
        <RuleSentence rule={rule} names={names} className="mt-1 max-w-[80ch] text-sm" />
        <p className="mt-2 text-xs text-faint tabular-nums">{enabled ? runsOf(rule, now) : t('Ausgeschaltet')}</p>
      </div>
      <div className="relative z-10 flex items-center gap-2">
        <Switch label={t('{name} einschalten', { name: rule.name })} checked={enabled} onChange={(next) => void toggle(next)} />
        <Menu
          align="end"
          trigger={
            <IconButton label={t('Weitere Aktionen')}>
              <Ellipsis />
            </IconButton>
          }
          items={[
            {
              label: t('Bearbeiten'),
              icon: <SquarePen />,
              onSelect: () => void navigate({ to: '/einstellungen/regeln/$id', params: { id: String(rule.id) } }),
            },
            { label: t('Duplizieren'), icon: <Copy />, onSelect: () => void duplicate() },
            'separator',
            { label: t('Nach oben'), icon: <ArrowUp />, disabled: position === 0, onSelect: () => onMove(position, position - 1) },
            { label: t('Nach unten'), icon: <ArrowDown />, disabled: last, onSelect: () => onMove(position, position + 1) },
            'separator',
            { label: t('Löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove() },
          ]}
        />
      </div>
    </li>
  )
}

function RuleList({ rules }: { rules: Rule[] }) {
  const client = useQueryClient()
  const act = useAction([rulesQuery.queryKey])
  const names = useRuleNames()
  const [said, setSaid] = useState('')
  const move = (from: number, to: number) => {
    const next = moved(rules, from, to)
    client.setQueryData(rulesQuery.queryKey, next)
    setSaid(t('{name} steht jetzt auf Platz {value} von {n}.', { name: rules[from]!.name, value: to + 1, n: rules.length }))
    void act(() => api.post('/rules/order', { ids: next.map((rule) => rule.id) }))
  }
  const reorder = useReorder(rules.length, move)
  return (
    <>
      <ol className="border-t">
        {rules.map((rule, index) => (
          <RuleRow
            key={rule.id}
            rule={rule}
            names={names}
            position={index}
            last={index === rules.length - 1}
            reorder={reorder}
            onMove={move}
          />
        ))}
      </ol>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
      {rules.length > 1 && (
        <p className="mt-4 text-xs text-pretty text-faint">
          {t('Regeln laufen von oben nach unten. Zieh eine Regel am Griff, um die Reihenfolge zu ändern.')}
        </p>
      )}
    </>
  )
}

export function RulesPage() {
  usePageTitle(t('Automatisierung'))
  const navigate = useNavigate()
  const { data, error, refetch } = useQuery(rulesQuery)
  usePageCommands(t('Automatisierung'), [
    {
      id: 'rule-new',
      label: t('Regel anlegen'),
      icon: <Plus />,
      run: () => void navigate({ to: '/einstellungen/regeln/$id', params: { id: t('neu') } }),
    },
  ])
  return (
    <Page
      title={t('Automatisierung')}
      description={t('Regeln nehmen dir Handgriffe ab: sortieren, zuweisen, antworten, erinnern.')}
      actions={Boolean(data?.length) && <CreateLink variant="primary" />}
    >
      {error ? (
        <LoadError error={error} retry={() => void refetch()} />
      ) : !data ? (
        <div className="border-t">
          {[0, 1, 2].map((index) => (
            <div key={index} className="grid gap-2.5 border-b py-5 pl-10">
              <Skeleton className="h-3.5 w-56" />
              <Skeleton className="h-3 w-full max-w-lg" />
              <Skeleton className="h-2.5 w-40" />
            </div>
          ))}
        </div>
      ) : data.length ? (
        <RuleList rules={data} />
      ) : (
        <Empty
          className="border-t"
          icon={<Zap />}
          title={t('Noch keine Regeln')}
          body={t('Sag Solva einmal, was bei bestimmten Tickets passieren soll. Danach geht es von selbst.')}
          action={<CreateLink />}
        />
      )}
    </Page>
  )
}
