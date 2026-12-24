import { FIELD_LABELS, FIELD_TYPES, type FieldType } from '#shared/domain.ts'
import { count, plural, t } from '#shared/text.ts'
import type { CustomField } from '#shared/types.ts'
import { ArrowDown, ArrowUp, Ellipsis, Plus, SquarePen, TextCursorInput, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input, Textarea } from '@/components/ui/field.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Badge, Empty } from '@/components/ui/misc.tsx'
import { Select } from '@/components/ui/select.tsx'
import { api } from '@/lib/api.ts'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { useForm } from './save.tsx'
import { discard, useAction } from './tool-shared.tsx'

interface Values {
  name: string
  type: FieldType
  options: string
  inForm: boolean
  required: boolean
}

const blank: Values = { name: '', type: 'text', options: '', inForm: false, required: false }
const lines = (text: string) => [
  ...new Set(
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  ),
]

function FieldDialog({ field, open, close }: { field: CustomField | null; open: boolean; close: () => void }) {
  const act = useAction()
  const form = useForm<Values>(
    field ? { ...field, options: field.options.join('\n') } : blank,
    async ({ name, type, options, inForm, required }) => {
      const body = { name: name.trim(), options: lines(options), inForm, required }
      await (field ? api.patch(`/fields/${field.id}`, body) : api.post('/fields', { ...body, type }))
    },
  )
  const { values, set, errors } = form
  const complete = values.name.trim() !== '' && (values.type !== 'select' || lines(values.options).length > 0)
  const leave = async () => {
    if (!form.dirty || (await discard())) close()
  }
  const submit = async () => {
    if (!complete || !(await form.submit())) return
    await act(() => Promise.resolve(), field ? t('Feld gespeichert') : t('Feld angelegt'))
    close()
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && void leave()}
      dismissable={!form.dirty}
      title={field ? t('Feld bearbeiten') : t('Feld anlegen')}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={() => void leave()}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" loading={form.busy} disabled={!complete || (field !== null && !form.dirty)}>
            {field ? t('Speichern') : t('Anlegen')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <Field label={t('Name')} error={errors.name}>
          <Input
            value={values.name}
            maxLength={60}
            autoComplete="off"
            placeholder={t('Zum Beispiel Bestellnummer')}
            onChange={(event) => set({ name: event.target.value })}
          />
        </Field>
        <Field label={t('Art')} hint={field ? t('Die Art eines Felds lässt sich später nicht ändern.') : undefined}>
          <Select
            value={values.type}
            disabled={field !== null}
            onChange={(type) => set({ type })}
            options={FIELD_TYPES.map((type) => ({ value: type, label: FIELD_LABELS[type] }))}
          />
        </Field>
        {values.type === 'select' && (
          <Field label={t('Möglichkeiten')} hint={t('Eine pro Zeile.')} error={errors.options}>
            <Textarea rows={5} value={values.options} onChange={(event) => set({ options: event.target.value })} />
          </Field>
        )}
        <div className="divide-y border-t">
          <SwitchRow
            label={t('Im Kontaktformular abfragen')}
            hint={t('Kunden füllen das Feld selbst aus.')}
            checked={values.inForm}
            onChange={(inForm) => set({ inForm })}
          />
          {values.inForm && (
            <SwitchRow
              label={t('Pflichtfeld')}
              hint={t('Ohne Angabe lässt sich das Formular nicht absenden.')}
              checked={values.required}
              onChange={(required) => set({ required })}
            />
          )}
        </div>
      </div>
    </Dialog>
  )
}

export function FieldsPage() {
  usePageTitle(t('Eigene Felder'))
  const { fields } = useBootstrap()
  const act = useAction()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<{ key: number; field: CustomField | null }>({ key: 0, field: null })
  const show = (field: CustomField | null) => {
    setTarget({ key: target.key + 1, field })
    setOpen(true)
  }
  const swap = (index: number, by: number) => {
    const ids = fields.map((field) => field.id)
    ;[ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!]
    void act(() => api.put('/fields/order', { ids }))
  }
  const remove = async (field: CustomField) => {
    const sure = await confirm({
      title: t('„{name}“ löschen?', { name: field.name }),
      body: field.tickets
        ? plural(field.tickets, 'Die Angabe in {n} Ticket geht dabei verloren.', 'Die Angaben in {n} Tickets gehen dabei verloren.')
        : t('Kein Ticket benutzt dieses Feld.'),
      action: t('Löschen'),
      danger: true,
    })
    if (sure) await act(() => api.delete(`/fields/${field.id}`), t('Feld gelöscht'))
  }
  return (
    <Page
      narrow
      title={t('Eigene Felder')}
      description={t('Angaben, die du an jedem Ticket brauchst, zum Beispiel eine Bestellnummer. Die Suche findet sie auch.')}
      actions={
        fields.length > 0 && (
          <Button variant="primary" icon={<Plus />} onClick={() => show(null)}>
            {t('Feld anlegen')}
          </Button>
        )
      }
    >
      {fields.length ? (
        <ul className="border-t">
          {fields.map((field, index) => (
            <li
              key={field.id}
              className="relative -mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-line hover:bg-hover"
            >
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => show(field)}
                  className="block max-w-full truncate rounded text-left text-sm font-medium before:absolute before:inset-0 before:rounded-md"
                >
                  {field.name}
                </button>
                <span className="block truncate text-xs text-dim">
                  {FIELD_LABELS[field.type]}
                  {field.type === 'select' && `: ${field.options.join(', ')}`}
                </span>
              </div>
              {field.inForm && <Badge className="max-sm:hidden">{field.required ? t('Pflicht im Formular') : t('Im Formular')}</Badge>}
              <span className="text-sm text-dim tabular-nums max-sm:hidden">
                {field.tickets ? count(field.tickets, 'Ticket', 'Tickets') : <span className="text-faint">{t('Unbenutzt')}</span>}
              </span>
              <Menu
                align="end"
                trigger={
                  <IconButton label={t('Aktionen für {name}', { name: field.name })} className="relative">
                    <Ellipsis />
                  </IconButton>
                }
                items={[
                  { label: t('Bearbeiten'), icon: <SquarePen />, onSelect: () => show(field) },
                  index > 0 && { label: t('Nach oben'), icon: <ArrowUp />, onSelect: () => swap(index, -1) },
                  index < fields.length - 1 && { label: t('Nach unten'), icon: <ArrowDown />, onSelect: () => swap(index, 1) },
                  'separator',
                  { label: t('Löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove(field) },
                ]}
              />
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          className="border-t"
          icon={<TextCursorInput />}
          title={t('Noch keine eigenen Felder')}
          body={t('Leg fest, was du dir zu jedem Ticket merken willst. Auf Wunsch fragt das Kontaktformular danach.')}
          action={<Button onClick={() => show(null)}>{t('Feld anlegen')}</Button>}
        />
      )}
      <FieldDialog key={target.key} field={target.field} open={open} close={() => setOpen(false)} />
    </Page>
  )
}
