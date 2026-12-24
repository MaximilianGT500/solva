import { t } from '#shared/text.ts'
import type { WorkspaceSettings } from '#shared/types.ts'
import { useQueryClient } from '@tanstack/react-query'
import { languageOptions } from '@/components/language-select.tsx'
import { Page } from '@/components/shell/page.tsx'
import { RadioCards, SwitchRow } from '@/components/ui/controls.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Notice, SettingsCard } from '@/components/ui/misc.tsx'
import { Select } from '@/components/ui/select.tsx'
import { useBootstrap, useMe, stateQuery } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { SaveBar, useForm, useSaveSettings } from './save.tsx'

export function WorkspacePage() {
  usePageTitle(t('Allgemein'))
  const { settings } = useBootstrap()
  return (
    <Page title={t('Allgemein')} description={t('Gilt für alle im Team.')} narrow>
      <div className="flex flex-col gap-6">
        <Identity settings={settings} />
        <CustomerLanguage settings={settings} />
        <Address settings={settings} />
        <Replies settings={settings} />
      </div>
    </Page>
  )
}

function Identity({ settings }: { settings: WorkspaceSettings }) {
  const save = useSaveSettings()
  const client = useQueryClient()
  const form = useForm(
    { workspace: settings.workspace },
    async ({ workspace }) => {
      await save({ workspace: workspace.trim() })
      await client.invalidateQueries(stateQuery)
    },
    t('Name gespeichert'),
  )
  return (
    <SettingsCard
      title={t('Name')}
      description={t('Steht links oben, im Browser-Tab, auf der Anmeldeseite und auf den Seiten für deine Kunden.')}
      onSubmit={() => void form.submit()}
      footer={<SaveBar form={form} hint={t('Höchstens 80 Zeichen.')} blocked={!form.values.workspace.trim()} />}
    >
      <Field label={t('Name des Arbeitsbereichs')} error={form.errors.workspace}>
        <Input
          maxLength={80}
          className="max-w-sm"
          value={form.values.workspace}
          onChange={(event) => form.set({ workspace: event.target.value })}
        />
      </Field>
    </SettingsCard>
  )
}

function CustomerLanguage({ settings }: { settings: WorkspaceSettings }) {
  const save = useSaveSettings()
  const form = useForm({ language: settings.language }, (values) => save(values), t('Sprache gespeichert'))
  return (
    <SettingsCard
      title={t('Sprache für Kunden')}
      description={t(
        'Gilt für Kontaktformular, Umfrage und feste Texte in Mails. Eigene Texte wie Signaturen und Textbausteine übersetzt Solva nicht.',
      )}
      onSubmit={() => void form.submit()}
      footer={<SaveBar form={form} hint={t('Deine eigene Sprache stellst du im Profil ein.')} />}
    >
      <div className="max-w-sm">
        <Select
          label={t('Sprache für Kunden')}
          value={form.values.language}
          onChange={(language) => form.set({ language })}
          options={languageOptions}
        />
      </div>
    </SettingsCard>
  )
}

function Address({ settings }: { settings: WorkspaceSettings }) {
  const save = useSaveSettings()
  const { fixedUrl } = useBootstrap()
  const form = useForm({ publicUrl: settings.publicUrl }, (values) => save(values), t('Adresse gespeichert'))
  const here = window.location.origin
  const local = /localhost|127\.0\.0\.1|\[::1\]/.test(form.values.publicUrl)
  return (
    <SettingsCard
      title={t('Öffentliche Adresse')}
      description={t(
        'Unter dieser Adresse erreichen dich deine Kunden. Sie steckt in Bewertungslinks, im Kontaktformular und in Einladungen.',
      )}
      onSubmit={() => void form.submit()}
      footer={
        <SaveBar
          form={form}
          hint={
            fixedUrl ? (
              t('Festgelegt über PUBLIC_URL auf dem Server.')
            ) : form.values.publicUrl !== here ? (
              <button
                type="button"
                className="tap rounded text-left underline decoration-line-strong underline-offset-4 hover:text-fg"
                onClick={() => form.set({ publicUrl: here })}
              >
                {t('Aktuelle Adresse einsetzen')}
              </button>
            ) : (
              t('Das ist die Adresse, unter der du gerade hier bist.')
            )
          }
        />
      }
    >
      <Field label={t('Adresse')} optional error={form.errors.publicUrl}>
        <Input
          type="url"
          inputMode="url"
          readOnly={fixedUrl}
          placeholder="https://support.example.com"
          className="max-w-sm"
          value={form.values.publicUrl}
          onChange={(event) => form.set({ publicUrl: event.target.value })}
        />
      </Field>
      {local && (
        <Notice tone="warning" className="mt-4">
          {t('Diese Adresse funktioniert nur auf diesem Rechner. Links in Mails kann damit sonst niemand öffnen.')}
        </Notice>
      )}
    </SettingsCard>
  )
}

function Replies({ settings }: { settings: WorkspaceSettings }) {
  const save = useSaveSettings()
  const me = useMe()
  const { mailboxes } = useBootstrap()
  const mailbox = mailboxes.toSorted((left, right) => left.id - right.id)[0]?.name ?? t('Support')
  const form = useForm(
    { senderName: settings.senderName, subjectToken: settings.subjectToken, quoteHistory: settings.quoteHistory },
    (values) => save(values),
    t('Antworten gespeichert'),
  )
  const names = { both: `${me.name} (${mailbox})`, agent: me.name, mailbox }
  return (
    <SettingsCard
      title={t('Antworten|Anzahl')}
      description={t('So sehen deine Mails im Postfach der Kunden aus.')}
      onSubmit={() => void form.submit()}
      footer={<SaveBar form={form} />}
    >
      <p className="mb-2 text-sm font-medium">{t('Absendername')}</p>
      <RadioCards
        label={t('Absendername')}
        value={form.values.senderName}
        onChange={(senderName) => form.set({ senderName })}
        options={[
          { value: 'both', label: t('Person und Postfach'), hint: names.both },
          { value: 'agent', label: t('Nur die Person'), hint: names.agent },
          { value: 'mailbox', label: t('Nur das Postfach'), hint: names.mailbox },
        ]}
      />
      <div className="mt-4 divide-y border-t">
        <SwitchRow
          label={t('Ticketnummer im Betreff')}
          hint={t('Hilft, wenn ein Mailprogramm den Bezug zur ursprünglichen Mail verliert.')}
          checked={form.values.subjectToken}
          onChange={(subjectToken) => form.set({ subjectToken })}
        />
        <SwitchRow
          label={t('Bisherigen Verlauf anhängen')}
          hint={t('Kunden sehen unter deiner Antwort, worum es ging. Notizen gehen nie mit raus.')}
          checked={form.values.quoteHistory}
          onChange={(quoteHistory) => form.set({ quoteHistory })}
        />
      </div>
      <dl className="mt-4 grid grid-cols-[4rem_minmax(0,1fr)] gap-y-1 rounded-md border bg-bg px-4 py-3 text-sm">
        <dt className="text-faint">{t('Von')}</dt>
        <dd className="truncate">{names[form.values.senderName]}</dd>
        <dt className="text-faint">{t('Betreff')}</dt>
        <dd className="truncate">
          {t('Re: Rechnung nicht erhalten')}
          {form.values.subjectToken && <span className="text-dim"> [#1042]</span>}
        </dd>
      </dl>
    </SettingsCard>
  )
}
