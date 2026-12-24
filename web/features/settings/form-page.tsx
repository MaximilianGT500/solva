import { t } from '#shared/text.ts'
import type { WorkspaceSettings } from '#shared/types.ts'
import { ExternalLink, Inbox } from 'lucide-react'
import { Page } from '@/components/shell/page.tsx'
import { Button, buttonClass, ButtonLink } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { Field, Input, Textarea } from '@/components/ui/field.tsx'
import { Notice, SettingsCard } from '@/components/ui/misc.tsx'
import { Select } from '@/components/ui/select.tsx'
import { emptyForm, FormFields } from '@/features/public/form-fields.tsx'
import { PublicBody } from '@/features/public/shared.tsx'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { SaveBar, useForm, useSaveSettings } from './save.tsx'
import { CodeBlock, CopyLine, usePublicUrl } from './tool-shared.tsx'

type FormSettings = WorkspaceSettings['form']

function Preview({ values }: { values: FormSettings }) {
  const { fields } = useBootstrap()
  return (
    <aside aria-label={t('Vorschau')} className="min-w-0 lg:sticky lg:top-8 lg:self-start">
      <p className="mb-3 text-xs text-faint">{t('So sehen es deine Kunden')}</p>
      <div inert className="rounded-xl border border-line-strong bg-raised p-6 [&_.sm\:grid-cols-2]:grid-cols-1">
        <PublicBody heading="h3" title={values.title || t('Kontakt')} description={values.intro}>
          <FormFields
            values={emptyForm}
            onChange={() => {}}
            errors={{}}
            files={[]}
            onFiles={() => {}}
            fields={fields.filter((field) => field.inForm)}
          />
          <Button variant="primary" size="lg" className="mt-6 w-full">
            {t('Nachricht senden')}
          </Button>
        </PublicBody>
      </div>
    </aside>
  )
}

function Publish({ enabled }: { enabled: boolean }) {
  const { address, missing } = usePublicUrl()
  const link = `${address}/kontakt`
  const code = `<iframe\n  src="${link}"\n  title="Kontakt"\n  style="width: 100%; height: 720px; border: 0"\n></iframe>`
  return (
    <SettingsCard
      title={t('Link und Einbettung')}
      description={
        enabled
          ? t('Verlinke das Formular oder setz es direkt in deine Webseite.')
          : t('Schalte das Formular ein und speichere, dann funktioniert der Link.')
      }
      actions={
        enabled && (
          <a href="/kontakt" target="_blank" rel="noreferrer" className={buttonClass({ size: 'sm' })}>
            <ExternalLink />
            {t('Öffnen')}
          </a>
        )
      }
    >
      <CopyLine text={link} label={t('Link kopieren')} />
      <CodeBlock title={t('HTML für deine Webseite')} code={code} className="mt-4" />
      {missing && (
        <Notice
          className="mt-4"
          action={
            <ButtonLink to="/einstellungen/allgemein" size="sm">
              {t('Festlegen')}
            </ButtonLink>
          }
        >
          {t('Hier steht die Adresse, unter der du gerade arbeitest. Leg unter Allgemein fest, wie Kunden dich erreichen.')}
        </Notice>
      )}
    </SettingsCard>
  )
}

export function FormPage() {
  usePageTitle(t('Kontaktformular'))
  const { settings, mailboxes } = useBootstrap()
  const save = useSaveSettings()
  const form = useForm<FormSettings>(settings.form, (values) => save({ form: values }), t('Kontaktformular gespeichert'))
  const { values, set, errors } = form
  const field = (name: string) => errors[`form.${name}`]
  return (
    <Page
      title={t('Kontaktformular')}
      description={t('Eine Seite, auf der Kunden dir ohne eigenes Mailprogramm schreiben. Jede Anfrage wird ein Ticket.')}
    >
      {!mailboxes.length && (
        <Notice
          tone="warning"
          icon={<Inbox />}
          className="mb-6"
          action={
            <ButtonLink to="/einstellungen/postfaecher" size="sm">
              {t('Postfach verbinden')}
            </ButtonLink>
          }
        >
          {t('Deine Antworten gehen über ein Postfach raus. Verbinde zuerst eins.')}
        </Notice>
      )}
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="grid grid-cols-1 content-start gap-6">
          <SettingsCard
            title={t('Formular')}
            onSubmit={() => void form.submit()}
            footer={<SaveBar form={form} blocked={!values.title.trim() || !values.success.trim()} />}
          >
            <SwitchRow
              className="border-y"
              label={t('Formular einschalten')}
              hint={t('Ausgeschaltet sehen Besucher nur einen Hinweis.')}
              checked={values.enabled}
              onChange={(enabled) => set({ enabled, mailboxId: values.mailboxId ?? mailboxes[0]?.id ?? null })}
            />
            <div className="mt-5 grid gap-5">
              <Field label={t('Postfach')} hint={t('Von dieser Adresse antwortest du auf die Anfragen.')} error={field('mailboxId')}>
                <Select
                  value={values.mailboxId}
                  onChange={(mailboxId) => set({ mailboxId })}
                  placeholder={t('Postfach wählen')}
                  options={mailboxes.map((mailbox) => ({ value: mailbox.id, label: mailbox.name, hint: mailbox.email }))}
                />
              </Field>
              <Field label={t('Überschrift')} error={field('title')}>
                <Input value={values.title} maxLength={120} onChange={(event) => set({ title: event.target.value })} />
              </Field>
              <Field label={t('Einleitung')} optional error={field('intro')}>
                <Textarea rows={2} maxLength={1000} value={values.intro} onChange={(event) => set({ intro: event.target.value })} />
              </Field>
              <Field label={t('Dank nach dem Absenden')} error={field('success')}>
                <Textarea rows={2} maxLength={1000} value={values.success} onChange={(event) => set({ success: event.target.value })} />
              </Field>
            </div>
          </SettingsCard>
          <Publish enabled={settings.form.enabled} />
        </div>
        <Preview values={values} />
      </div>
    </Page>
  )
}
