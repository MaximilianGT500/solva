import { t } from '#shared/text.ts'
import type { WorkspaceSettings } from '#shared/types.ts'
import { ExternalLink } from 'lucide-react'
import { Page } from '@/components/shell/page.tsx'
import { buttonClass, ButtonLink } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { Field, Input, Textarea } from '@/components/ui/field.tsx'
import { SettingsCard } from '@/components/ui/misc.tsx'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { SaveBar, useForm, useSaveSettings } from './save.tsx'
import { CopyLine, usePublicUrl } from './tool-shared.tsx'

export function HelpPage() {
  usePageTitle(t('Hilfecenter'))
  const { settings } = useBootstrap()
  const { address } = usePublicUrl()
  const save = useSaveSettings()
  const form = useForm<WorkspaceSettings['help']>(settings.help, (values) => save({ help: values }), t('Hilfecenter gespeichert'))
  const { values, set, errors } = form
  return (
    <Page
      narrow
      title={t('Hilfecenter')}
      description={t('Eine öffentliche Seite mit deinen Anleitungen. Kunden finden dort Antworten, ohne zu schreiben.')}
      actions={<ButtonLink to="/artikel">{t('Artikel schreiben')}</ButtonLink>}
    >
      <div className="grid gap-6">
        <SettingsCard
          title={t('Seite')}
          onSubmit={() => void form.submit()}
          footer={<SaveBar form={form} blocked={!values.title.trim()} />}
        >
          <SwitchRow
            className="border-y"
            label={t('Hilfecenter einschalten')}
            hint={t('Sichtbar sind nur veröffentlichte Artikel. Das Kontaktformular schlägt passende vor.')}
            checked={values.enabled}
            onChange={(enabled) => set({ enabled })}
          />
          <div className="mt-5 grid gap-5">
            <Field label={t('Überschrift')} error={errors['help.title']}>
              <Input value={values.title} maxLength={120} onChange={(event) => set({ title: event.target.value })} />
            </Field>
            <Field label={t('Einleitung')} optional error={errors['help.intro']}>
              <Textarea rows={2} maxLength={1000} value={values.intro} onChange={(event) => set({ intro: event.target.value })} />
            </Field>
          </div>
        </SettingsCard>
        <SettingsCard
          title={t('Link')}
          description={
            settings.help.enabled
              ? t('Verlinke das Hilfecenter auf deiner Webseite.')
              : t('Schalte das Hilfecenter ein und speichere, dann funktioniert der Link.')
          }
          actions={
            settings.help.enabled && (
              <a href="/hilfe" target="_blank" rel="noreferrer" className={buttonClass({ size: 'sm' })}>
                <ExternalLink />
                {t('Öffnen')}
              </a>
            )
          }
        >
          <CopyLine text={`${address}/hilfe`} label={t('Link kopieren')} />
        </SettingsCard>
      </div>
    </Page>
  )
}
