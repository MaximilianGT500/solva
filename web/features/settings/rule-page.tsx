import { RULE_EVENTS, type RuleAction, type RuleCondition, type RuleEvent } from '#shared/rules.ts'
import { plural, t } from '#shared/text.ts'
import type { Rule } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import { CircleHelp, Filter, Plus, Trash2, TriangleAlert, Zap } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { StatusIcon } from '@/components/status.tsx'
import { Button, ButtonLink } from '@/components/ui/button.tsx'
import { Segmented, Switch } from '@/components/ui/controls.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Empty, LoadError, Notice, Skeleton } from '@/components/ui/misc.tsx'
import { Select } from '@/components/ui/select.tsx'
import { api, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { relative } from '@/lib/format.ts'
import { useDebounced, useShortcuts } from '@/lib/hooks.ts'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { actionReady, blankRule, conditionReady, newAction, newCondition, riskOf, rulesQuery, TEMPLATES } from './rule-data.tsx'
import { ActionRow, ConditionRow } from './rule-fields.tsx'
import { RuleSentence, ruleTitle, useRuleNames, type RuleInput } from './rule-text.tsx'
import { useForm } from './save.tsx'
import { useAction, useUnsaved } from './tool-shared.tsx'

const BACK = { to: '/einstellungen/regeln', label: t('Automatisierung') } as const

const EVENT_OPTIONS = RULE_EVENTS.map((event) => ({ value: event.id, label: event.label, hint: event.hint }))

interface Keyed<T> {
  key: number
  entry: T
}

interface Draft extends Omit<RuleInput, 'conditions' | 'actions'> {
  conditions: Keyed<RuleCondition>[]
  actions: Keyed<RuleAction>[]
}

let serial = 0
const keyed = <T,>(entry: T): Keyed<T> => ({ key: ++serial, entry })
const toDraft = (rule: RuleInput): Draft => ({ ...rule, conditions: rule.conditions.map(keyed), actions: rule.actions.map(keyed) })
const toInput = (draft: Draft): RuleInput => ({
  ...draft,
  conditions: draft.conditions.map(({ entry }) => entry),
  actions: draft.actions.map(({ entry }) => entry),
})
const replaced = <T,>(list: Keyed<T>[], key: number, entry: T) => list.map((item) => (item.key === key ? { key, entry } : item))
const dropped = <T,>(list: Keyed<T>[], key: number) => list.filter((item) => item.key !== key)

function Step({
  icon,
  title,
  aside,
  last,
  children,
}: {
  icon: ReactNode
  title: string
  aside?: ReactNode
  last?: boolean
  children: ReactNode
}) {
  return (
    <section className={cn('relative pl-11 max-sm:pl-0', !last && 'pb-10')}>
      {!last && <span aria-hidden="true" className="absolute top-9 bottom-1 left-3.5 w-px bg-line-strong max-sm:hidden" />}
      <span
        aria-hidden="true"
        className="absolute top-0 left-0 flex size-7 items-center justify-center rounded-full border border-line-strong bg-raised text-dim max-sm:hidden [&_svg]:size-3.5"
      >
        {icon}
      </span>
      <div className="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {aside}
      </div>
      <div className="grid gap-3">{children}</div>
    </section>
  )
}

function Templates({ onPick }: { onPick: (rule: RuleInput) => void }) {
  return (
    <section aria-label={t('Vorlagen')} className="mb-10">
      <p className="mb-3 text-sm text-dim">{t('Fang mit einer Vorlage an oder bau dir unten eine eigene Regel.')}</p>
      <ul className="grid border-t border-l sm:grid-cols-2">
        {TEMPLATES.map((template) => (
          <li key={template.title} className="border-r border-b">
            <button
              type="button"
              onClick={() => onPick(template.rule)}
              className="flex h-full w-full items-start gap-3 p-4 text-left transition-colors duration-100 hover:bg-hover"
            >
              <span className="mt-0.5 text-dim [&_svg]:size-4">{template.icon}</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{template.title}</span>
                <span className="mt-0.5 block text-xs text-pretty text-dim">{template.hint}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

interface Matches {
  matches: number
  sample: { id: number; subject: string }[]
}

function Preview({ rule }: { rule: RuleInput }) {
  const names = useRuleNames()
  const checked = JSON.stringify({ event: rule.event, match: rule.match, conditions: rule.conditions, actions: [] })
  const settled = useDebounced(checked, 350)
  const waiting = !rule.conditions.every(conditionReady) || (rule.event === 'time' && !rule.conditions.length)
  const { data, error, isFetching } = useQuery({
    queryKey: ['rule-preview', settled],
    queryFn: () => api.post<Matches>('/rules/preview', JSON.parse(settled)),
    enabled: !waiting && settled === checked,
    placeholderData: (previous) => previous,
    retry: false,
  })
  return (
    <aside aria-label={t('Vorschau')} className="lg:sticky lg:top-8 lg:self-start">
      <RuleSentence rule={rule} names={names} className="text-base leading-6" />
      <div className="mt-6 border-t pt-4" aria-live="polite">
        {waiting ? (
          <p className="text-sm text-pretty text-dim">
            {rule.conditions.length
              ? t('Füll die Bedingungen aus, dann siehst du, welche Tickets passen.')
              : t('Zeitgesteuerte Regeln brauchen mindestens eine Bedingung.')}
          </p>
        ) : error ? (
          <p className="text-sm text-red">{errorText(error)}</p>
        ) : !data ? (
          <Skeleton className="h-4 w-44" />
        ) : (
          <div className={cn('transition-opacity duration-150', isFetching && 'opacity-60')}>
            <p className="text-sm font-medium">
              {data.matches
                ? plural(data.matches, 'Passt gerade auf {n} Ticket', 'Passt gerade auf {n} Tickets')
                : t('Passt gerade auf kein Ticket')}
            </p>
            {data.sample.length > 0 && (
              <ul className="mt-2 border-t">
                {data.sample.map((ticket) => (
                  <li key={ticket.id} className="border-b">
                    <Link
                      to="/tickets/$id"
                      params={{ id: String(ticket.id) }}
                      search={{}}
                      target="_blank"
                      className="flex h-9 items-center gap-3 rounded text-sm text-dim hover:text-fg touch:h-11"
                    >
                      <span className="font-mono text-xs text-faint tabular-nums">{ticket.id}</span>
                      <span className="truncate">{ticket.subject}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-pretty text-faint">
              {rule.event === 'time'
                ? t('Läuft innerhalb einer Minute und je Ticket einmal, bis wieder etwas passiert.')
                : t('Nur zum Ausprobieren. Bestehende Tickets ändert die Regel nicht.')}
            </p>
          </div>
        )}
      </div>
    </aside>
  )
}

function Editor({ rule }: { rule: Rule | null }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const data = useBootstrap()
  const names = useRuleNames()
  const act = useAction([rulesQuery.queryKey])
  const [start] = useState(() => toDraft(rule ?? blankRule))
  const [picked, setPicked] = useState(false)
  const form = useForm(
    start,
    async (draft) => {
      const input = toInput(draft)
      const body = {
        name: input.name.trim() || ruleTitle(input, names).slice(0, 100),
        enabled: input.enabled,
        event: input.event,
        match: input.match,
        conditions: input.conditions,
        actions: input.actions,
      }
      await (rule ? api.patch(`/rules/${rule.id}`, body) : api.post('/rules', body))
      await client.invalidateQueries({ queryKey: rulesQuery.queryKey })
    },
    rule ? t('Regel gespeichert') : t('Regel angelegt'),
  )
  const { values, set, errors } = form
  const release = useUnsaved(form.dirty)
  const input = toInput(values)
  const title = values.name.trim() || (rule ? rule.name : t('Neue Regel'))
  usePageTitle(title)
  const risk = riskOf(input)
  const problem = !input.actions.length
    ? t('Füge mindestens eine Aktion hinzu.')
    : !input.actions.every(actionReady) || !input.conditions.every(conditionReady)
      ? t('Füll noch die leeren Felder aus.')
      : input.event === 'time' && !input.conditions.length
        ? t('Zeitgesteuerte Regeln brauchen eine Bedingung.')
        : null
  const ready = form.dirty && !problem

  const submit = async () => {
    if (!ready || form.busy) return
    if (
      risk &&
      input.enabled &&
      !(await confirm({
        title: t('Gilt für alle Tickets'),
        body: t('{risk} Soll das wirklich so sein?', { risk }),
        action: t('Trotzdem speichern'),
        danger: true,
      }))
    )
      return
    if (!(await form.submit())) return
    release()
    await navigate({ to: '/einstellungen/regeln' })
  }
  const remove = async () => {
    if (
      !rule ||
      !(await confirm({
        title: t('„{name}“ löschen?', { name: rule.name }),
        body: t('Bereits geänderte Tickets bleiben, wie sie sind.'),
        action: t('Löschen'),
        danger: true,
      }))
    )
      return
    if (!(await act(() => api.delete(`/rules/${rule.id}`), t('Regel gelöscht')))) return
    release()
    await navigate({ to: '/einstellungen/regeln' })
  }
  useShortcuts({ 'mod+s': () => void submit() })

  const rowError = (list: 'conditions' | 'actions', index: number) =>
    errors[`${list}.${index}.value`] ?? errors[`${list}.${index}.op`] ?? errors[`${list}.${index}`]
  const connector = values.match === 'any' ? t('oder') : t('und')

  return (
    <Page
      back={BACK}
      title={rule ? title : t('Neue Regel')}
      description={
        rule
          ? rule.runs && rule.lastRunAt
            ? plural(rule.runs, '{n} Mal gelaufen, zuletzt {when}', '{n} Mal gelaufen, zuletzt {when}', { when: relative(rule.lastRunAt) })
            : t('Noch nie gelaufen')
          : undefined
      }
      actions={
        <>
          <label className="mr-3 flex items-center gap-3 text-sm text-dim">
            {values.enabled ? t('Eingeschaltet') : t('Ausgeschaltet')}
            <Switch label={t('Regel einschalten')} checked={values.enabled} onChange={(enabled) => set({ enabled })} />
          </label>
          <Button variant="primary" loading={form.busy} disabled={!ready} onClick={() => void submit()}>
            {rule ? t('Speichern') : t('Anlegen')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          {!rule && !picked && !form.dirty && (
            <Templates
              onPick={(template) => {
                setPicked(true)
                set(toDraft(template))
              }}
            />
          )}
          <Field
            label={t('Name')}
            optional
            hint={t('Steht im Verlauf der Tickets, die diese Regel ändert.')}
            error={errors.name}
            className="mb-10 max-w-md"
          >
            <Input
              value={values.name}
              maxLength={100}
              autoComplete="off"
              placeholder={ruleTitle(input, names) || t('Zum Beispiel Dringendes nach oben')}
              onChange={(event) => set({ name: event.target.value })}
            />
          </Field>
          <Step icon={<Zap />} title={t('Wann')}>
            <div className="max-w-md">
              <Select label={t('Auslöser')} value={values.event} onChange={(event: RuleEvent) => set({ event })} options={EVENT_OPTIONS} />
            </div>
          </Step>
          <Step
            icon={<Filter />}
            title={t('Wenn')}
            aside={
              values.conditions.length > 1 && (
                <Segmented
                  label={t('Verknüpfung')}
                  value={values.match}
                  onChange={(match) => set({ match })}
                  options={[
                    { value: 'all', label: t('Alles zutrifft') },
                    { value: 'any', label: t('Eins zutrifft') },
                  ]}
                />
              )
            }
          >
            {!values.conditions.length && <p className="text-sm text-dim">{t('Keine Bedingung, die Regel gilt jedes Mal.')}</p>}
            {values.conditions.map(({ key, entry }, index) => (
              <div key={key} className="grid gap-3">
                {index > 0 && <span className="text-xs text-faint">{connector}</span>}
                <ConditionRow
                  condition={entry}
                  error={rowError('conditions', index)}
                  onChange={(condition) => set({ conditions: replaced(values.conditions, key, condition) })}
                  onRemove={() => set({ conditions: dropped(values.conditions, key) })}
                />
              </div>
            ))}
            {errors.conditions && <p className="text-xs text-red">{errors.conditions}</p>}
            <div>
              <Button
                icon={<Plus />}
                disabled={values.conditions.length >= 20}
                onClick={() => set({ conditions: [...values.conditions, keyed(newCondition('subject', data))] })}
              >
                {t('Bedingung hinzufügen')}
              </Button>
            </div>
          </Step>
          <Step icon={<StatusIcon status="solved" className="size-3.5 text-dim" />} title={t('Dann')} last>
            {values.actions.map(({ key, entry }, index) => (
              <ActionRow
                key={key}
                action={entry}
                error={rowError('actions', index)}
                onChange={(action) => set({ actions: replaced(values.actions, key, action) })}
                onRemove={() => set({ actions: dropped(values.actions, key) })}
              />
            ))}
            {errors.actions && <p className="text-xs text-red">{errors.actions}</p>}
            <div>
              <Button
                icon={<Plus />}
                disabled={values.actions.length >= 10}
                onClick={() => set({ actions: [...values.actions, keyed(newAction(values.actions.length ? 'addTag' : 'priority', data))] })}
              >
                {t('Aktion hinzufügen')}
              </Button>
            </div>
            {risk && (
              <Notice tone="warning" icon={<TriangleAlert />} className="mt-3">
                {risk}
              </Notice>
            )}
          </Step>
          <div className="mt-10 flex flex-wrap items-center gap-3 border-t pt-5">
            {rule && (
              <Button variant="quiet" icon={<Trash2 />} className="-ml-3" onClick={() => void remove()}>
                {t('Löschen')}
              </Button>
            )}
            <span className="ml-auto text-sm text-dim">{form.dirty && problem}</span>
            <Button variant="primary" loading={form.busy} disabled={!ready} onClick={() => void submit()}>
              {rule ? t('Speichern') : t('Anlegen')}
            </Button>
          </div>
        </div>
        <Preview rule={input} />
      </div>
    </Page>
  )
}

export function RulePage() {
  const { id } = useParams({ strict: false }) as { id: string }
  const creating = id === 'neu'
  const { data, error, refetch } = useQuery({ ...rulesQuery, enabled: !creating })
  if (creating) return <Editor key="neu" rule={null} />
  if (error) {
    return (
      <Page title={t('Regel')} back={BACK}>
        <LoadError error={error} retry={() => void refetch()} />
      </Page>
    )
  }
  if (!data) {
    return (
      <Page title={<Skeleton className="h-7 w-56" />} back={BACK}>
        <Skeleton className="h-10 w-full max-w-md" />
      </Page>
    )
  }
  const rule = data.find((entry) => String(entry.id) === id)
  if (rule) return <Editor key={rule.id} rule={rule} />
  return (
    <Page title={t('Regel')} back={BACK}>
      <Empty
        heading="h1"
        icon={<CircleHelp />}
        title={t('Diese Regel gibt es nicht mehr')}
        body={t('Sie wurde gelöscht oder der Link ist veraltet.')}
        action={<ButtonLink to="/einstellungen/regeln">{t('Zu den Regeln')}</ButtonLink>}
      />
    </Page>
  )
}
