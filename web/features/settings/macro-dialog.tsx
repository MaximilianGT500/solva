import { plural, t } from '#shared/text.ts'
import type { Macro, MacroActions } from '#shared/types.ts'
import { useQueryClient } from '@tanstack/react-query'
import { Copy, Trash2 } from 'lucide-react'
import { RichEditor } from '@/components/editor/rich-editor.tsx'
import { Button } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Notice } from '@/components/ui/misc.tsx'
import { describeActions } from '@/features/ticket/composer/macro-picker.tsx'
import { api } from '@/lib/api.ts'
import { bootstrapQuery, useBootstrap } from '@/lib/queries.ts'
import { MacroActionSlots } from './macro-actions.tsx'
import { useForm } from './save.tsx'
import { discard, fillExample, isBlank, useAction } from './tool-shared.tsx'

export interface MacroValues {
  title: string
  html: string
  actions: MacroActions
  shared: boolean
}

export const blankMacro: MacroValues = { title: '', html: '', actions: {}, shared: true }
export const copyOf = (macro: Macro): MacroValues => ({
  title: t('{title} (Kopie)', { title: macro.title }).slice(0, 120),
  html: macro.html,
  actions: macro.actions,
  shared: false,
})

interface MacroDialogProps {
  open: boolean
  close: () => void
  macro: Macro | null
  start: MacroValues
  editable: boolean
  onDuplicate: (macro: Macro) => void
}

function Preview({ values }: { values: MacroValues }) {
  const steps = describeActions(values.actions, useBootstrap())
  return (
    <aside aria-label={t('Vorschau')} className="min-w-0 border-t pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
      <p className="text-xs text-faint">{t('Vorschau mit Beispielwerten')}</p>
      {isBlank(values.html) ? (
        <p className="mt-3 text-sm text-pretty text-dim">{t('Hier siehst du, was der Kunde liest, sobald du schreibst.')}</p>
      ) : (
        <div className="prose-mail mt-3 text-sm" dangerouslySetInnerHTML={{ __html: fillExample(values.html) }} />
      )}
      {steps.length > 0 && (
        <div className="mt-5 border-t pt-3">
          <p className="text-xs text-faint">{t('Beim Senden')}</p>
          <ul className="mt-1.5 grid gap-1 text-sm">
            {steps.map((step) => (
              <li key={step.key}>{step.text}</li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  )
}

export function MacroDialog({ open, close, macro, start, editable, onDuplicate }: MacroDialogProps) {
  const client = useQueryClient()
  const act = useAction()
  const form = useForm(
    start,
    async (values) => {
      const body = { ...values, title: values.title.trim() }
      await (macro ? api.patch(`/macros/${macro.id}`, body) : api.post('/macros', body))
      await client.invalidateQueries({ queryKey: bootstrapQuery.queryKey })
    },
    macro ? t('Textbaustein gespeichert') : t('Textbaustein angelegt'),
  )
  const { values, set, errors } = form
  const complete = values.title.trim() !== '' && (!isBlank(values.html) || Object.keys(values.actions).length > 0)
  const leave = async () => {
    if (!form.dirty || (await discard())) close()
  }
  const submit = async () => {
    if (complete && (await form.submit())) close()
  }
  const remove = async () => {
    if (!macro) return
    const sure = await confirm({
      title: t('„{title}“ löschen?', { title: macro.title }),
      body: [
        macro.uses ? plural(macro.uses, 'Er wurde {n} Mal eingesetzt.', 'Er wurde {n} Mal eingesetzt.') : '',
        macro.shared ? t('Er verschwindet für alle im Team.') : '',
        t('Bereits verschickte Antworten bleiben unverändert.'),
      ]
        .filter(Boolean)
        .join(' '),
      action: t('Löschen'),
      danger: true,
    })
    if (sure && (await act(() => api.delete(`/macros/${macro.id}`), t('Textbaustein gelöscht')))) close()
  }
  if (!editable && macro) {
    return (
      <Dialog
        open={open}
        onOpenChange={close}
        size="lg"
        title={macro.title}
        footer={
          <>
            <Button onClick={close}>{t('Schließen')}</Button>
            <Button variant="primary" icon={<Copy />} onClick={() => onDuplicate(macro)}>
              {t('Duplizieren')}
            </Button>
          </>
        }
      >
        <Notice className="mb-5">
          {t('Diesen Textbaustein hat jemand anderes angelegt. Du kannst ihn einsetzen oder eine eigene Kopie ändern.')}
        </Notice>
        <Preview values={start} />
      </Dialog>
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && void leave()}
      dismissable={!form.dirty}
      size="xl"
      title={macro ? t('Textbaustein bearbeiten') : t('Textbaustein anlegen')}
      onSubmit={() => void submit()}
      footer={
        <>
          {macro && (
            <Button variant="quiet" icon={<Trash2 />} className="mr-auto -ml-3" onClick={() => void remove()}>
              {t('Löschen')}
            </Button>
          )}
          <Button onClick={() => void leave()}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" loading={form.busy} disabled={!complete || (macro !== null && !form.dirty)}>
            {macro ? t('Speichern') : t('Anlegen')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="grid grid-cols-1 content-start gap-5">
          <Field label={t('Titel')} error={errors.title}>
            <Input
              value={values.title}
              maxLength={120}
              autoComplete="off"
              placeholder={t('Zum Beispiel Rückfrage stellen')}
              onChange={(event) => set({ title: event.target.value })}
            />
          </Field>
          <Field label={t('Text')} error={errors.html}>
            <RichEditor
              framed
              placeholders
              label={t('Text')}
              toolbar="compact"
              placeholder={t('Guten Tag …')}
              minHeight={170}
              maxHeight={320}
              value={values.html}
              onChange={(html) => set({ html })}
              onSubmit={() => void submit()}
            />
          </Field>
          <div className="grid gap-2">
            <p className="text-sm font-medium">{t('Beim Einsetzen auch ändern')}</p>
            <MacroActionSlots value={values.actions} onChange={(actions) => set({ actions })} />
          </div>
          <SwitchRow
            className="border-t pb-0"
            label={t('Mit dem Team teilen')}
            hint={
              values.shared
                ? t('Alle können ihn einsetzen. Ändern können ihn nur du und die Verwaltung.')
                : t('Nur du siehst diesen Textbaustein.')
            }
            checked={values.shared}
            onChange={(shared) => set({ shared })}
          />
        </div>
        <Preview values={values} />
      </div>
    </Dialog>
  )
}
