import { PRIORITIES, PRIORITY_LABELS, type Priority } from '#shared/domain.ts'
import type { BusinessHours } from '#shared/hours.ts'
import { t } from '#shared/text.ts'
import type { SlaPolicy, SlaTargets } from '#shared/types.ts'
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronsUpDown, Ellipsis, Trash2 } from 'lucide-react'
import { Fragment, useState } from 'react'
import { PriorityIcon } from '@/components/status.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { Switch } from '@/components/ui/controls.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { SettingsCard } from '@/components/ui/misc.tsx'
import { Picker, type PickerItem } from '@/components/ui/picker.tsx'
import { api } from '@/lib/api.ts'
import { number } from '@/lib/format.ts'
import { organizationsQuery, useBootstrap } from '@/lib/queries.ts'
import { useForm } from './save.tsx'
import { DurationInput, SlaExample, workdayMinutes } from './sla-duration.tsx'
import { useAction } from './tool-shared.tsx'

export const slaQuery = queryOptions({ queryKey: ['sla'], queryFn: () => api.get<SlaPolicy[]>('/sla') })

type PolicyValues = Omit<SlaPolicy, 'id'>

const goals = (reply: number, solve: number | null): SlaTargets => ({ reply, next: reply, solve })

const blankPolicy: PolicyValues = {
  name: '',
  enabled: true,
  mailboxIds: [],
  organizationIds: [],
  targets: { urgent: goals(60, 480), high: goals(240, 960), normal: goals(480, 2400), low: goals(960, null) },
}

const COLUMNS: { key: keyof SlaTargets; label: string }[] = [
  { key: 'reply', label: t('Erste Antwort') },
  { key: 'next', label: t('Weitere Antworten') },
  { key: 'solve', label: t('Lösung') },
]

interface ScopeProps {
  items: PickerItem<number>[]
  value: number[]
  onChange: (value: number[]) => void
  all: string
  placeholder: string
}

function ScopePicker({ items, value, onChange, all, placeholder }: ScopeProps) {
  const names = items.filter((item) => value.includes(item.value)).map((item) => item.label)
  return (
    <Picker
      multiple
      items={items}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      empty={t('Noch nichts angelegt')}
      trigger={
        <button type="button" className="field flex h-10 items-center justify-between gap-2 px-3 text-left">
          <span className="truncate">{names.join(', ') || all}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-faint" />
        </button>
      }
    />
  )
}

interface PolicyCardProps {
  policy: SlaPolicy | null
  hours: BusinessHours
  onClose?: () => void
}

export function PolicyCard({ policy, hours, onClose }: PolicyCardProps) {
  const client = useQueryClient()
  const act = useAction([slaQuery.queryKey])
  const { mailboxes } = useBootstrap()
  const { data: organizations = [] } = useQuery(organizationsQuery())
  const [wrong, setWrong] = useState<string[]>([])
  const { id: _id, ...known } = policy ?? { id: 0, ...blankPolicy }
  const form = useForm<PolicyValues>(
    known,
    async (values) => {
      const body = { ...values, name: values.name.trim() }
      await (policy ? api.patch(`/sla/${policy.id}`, body) : api.post('/sla', body))
      await client.invalidateQueries({ queryKey: slaQuery.queryKey })
    },
    policy ? t('Richtlinie gespeichert') : t('Richtlinie angelegt'),
  )
  const { values, set, errors } = form
  const day = workdayMinutes(hours)
  const change = (priority: Priority, key: keyof SlaTargets, minutes: number | null) =>
    set({ targets: { ...values.targets, [priority]: { ...values.targets[priority], [key]: minutes } } })
  const ready = values.name.trim() !== '' && !wrong.length && (form.dirty || !policy)
  const submit = async () => {
    if (ready && (await form.submit())) onClose?.()
  }
  const remove = async () => {
    if (!policy) return
    const sure = await confirm({
      title: t('„{name}“ löschen?', { name: policy.name }),
      body: t('Offene Tickets verlieren die Fristen aus dieser Richtlinie. Verpasste Fristen bleiben im Verlauf stehen.'),
      action: t('Löschen'),
      danger: true,
    })
    if (sure) await act(() => api.delete(`/sla/${policy.id}`), t('Richtlinie gelöscht'))
  }
  return (
    <SettingsCard
      title={policy?.name ?? t('Neue Richtlinie')}
      onSubmit={() => void submit()}
      actions={
        <span className="flex items-center gap-2">
          <Switch label={t('Richtlinie einschalten')} checked={values.enabled} onChange={(enabled) => set({ enabled })} />
          {policy && (
            <Menu
              align="end"
              trigger={
                <IconButton label={t('Weitere Aktionen')} className="-mr-2">
                  <Ellipsis />
                </IconButton>
              }
              items={[{ label: t('Löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove() }]}
            />
          )}
        </span>
      }
      footer={
        <>
          <SlaExample hours={hours} targets={values.targets} className="max-w-[60ch] flex-1" />
          <span className="ml-auto flex gap-2">
            {!policy && <Button onClick={onClose}>{t('Abbrechen')}</Button>}
            <Button type="submit" variant="primary" disabled={!ready} loading={form.busy}>
              {policy ? t('Speichern') : t('Anlegen')}
            </Button>
          </span>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <Field label={t('Name')} error={errors.name}>
          <Input
            value={values.name}
            maxLength={80}
            autoComplete="off"
            autoFocus={!policy}
            placeholder={t('Zum Beispiel Premium')}
            onChange={(event) => set({ name: event.target.value })}
          />
        </Field>
        <Field label={t('Postfächer')} error={errors.mailboxIds}>
          <ScopePicker
            all={t('Alle Postfächer')}
            placeholder={t('Postfach suchen')}
            items={mailboxes.map((mailbox) => ({ value: mailbox.id, label: mailbox.name, hint: mailbox.email }))}
            value={values.mailboxIds}
            onChange={(mailboxIds) => set({ mailboxIds })}
          />
        </Field>
        <Field label={t('Organisationen')} error={errors.organizationIds}>
          <ScopePicker
            all={t('Alle Kunden')}
            placeholder={t('Organisation suchen')}
            items={organizations.map((entry) => ({ value: entry.id, label: entry.name, hint: entry.domains[0] ?? '' }))}
            value={values.organizationIds}
            onChange={(organizationIds) => set({ organizationIds })}
          />
        </Field>
      </div>
      <div
        role="group"
        aria-label={t('Ziele je Priorität')}
        className="mt-6 grid grid-cols-3 items-center gap-x-2 gap-y-2 sm:grid-cols-[7rem_repeat(3,minmax(0,1fr))]"
      >
        <span className="max-sm:hidden" />
        {COLUMNS.map((column) => (
          <span key={column.key} className="self-end text-xs text-pretty text-dim">
            {column.label}
          </span>
        ))}
        {PRIORITIES.map((priority) => (
          <Fragment key={priority}>
            <span className="col-span-3 flex items-center gap-2 text-sm max-sm:mt-2 sm:col-span-1">
              <PriorityIcon priority={priority} />
              {PRIORITY_LABELS[priority]}
            </span>
            {COLUMNS.map((column) => {
              const cell = `${priority}.${column.key}`
              return (
                <DurationInput
                  key={cell}
                  day={day}
                  label={`${column.label}, ${PRIORITY_LABELS[priority]}`}
                  value={values.targets[priority][column.key]}
                  onChange={(minutes) => change(priority, column.key, minutes)}
                  onProblem={(problem) =>
                    setWrong((list) => (problem ? [...new Set([...list, cell])] : list.filter((entry) => entry !== cell)))
                  }
                />
              )
            })}
          </Fragment>
        ))}
      </div>
      <p className={wrong.length ? 'mt-3 text-xs text-red' : 'mt-3 text-xs text-pretty text-faint'}>
        {wrong.length
          ? t('Das verstehe ich nicht als Dauer. Schreib zum Beispiel 30 min, 4h oder 2 Tage.')
          : [
              t('Schreib einfach 30 min, 4h oder 2 Tage. Leer heißt keine Frist.'),
              hours.enabled && t('Ein Tag zählt {n} Stunden Geschäftszeit.', { n: number(day / 60) }),
            ]
              .filter(Boolean)
              .join(' ')}
      </p>
    </SettingsCard>
  )
}
