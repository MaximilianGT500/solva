import { t } from '#shared/text.ts'
import type { WorkspaceSettings } from '#shared/types.ts'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Page } from '@/components/shell/page.tsx'
import { Button } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Field } from '@/components/ui/field.tsx'
import { SettingsCard } from '@/components/ui/misc.tsx'
import { Select } from '@/components/ui/select.tsx'
import { download, errorText } from '@/lib/api.ts'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { SaveBar, useForm, useSaveSettings } from './save.tsx'

const today = () => new Date().toLocaleDateString('sv')

function DownloadButton({ path, name, children }: { path: string; name: string; children: string }) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await download(path, name)
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button icon={<Download />} loading={busy} onClick={() => void run()}>
      {children}
    </Button>
  )
}

const MONTHS = [3, 6, 12, 24, 36, 60, 120]
const span = (months: number) =>
  months % 12 ? t('{months} Monate', { months }) : months === 12 ? t('1 Jahr') : t('{value} Jahre', { value: months / 12 })

function Retention({ retention }: { retention: WorkspaceSettings['retention'] }) {
  const save = useSaveSettings()
  const form = useForm(retention, (values) => save({ retention: values }), t('Aufbewahrung gespeichert'))
  const { values, set, errors } = form
  const options = MONTHS.includes(values.months) ? MONTHS : [...MONTHS, values.months].sort((left, right) => left - right)
  const stricter = values.enabled && (!retention.enabled || values.months < retention.months)
  const submit = async () => {
    const sure =
      !stricter ||
      (await confirm({
        title: t('Alte Tickets endgültig löschen?'),
        body: t(
          'Gelöste Tickets, in denen sich {months} nichts getan hat, verschwinden mit allen Nachrichten und Dateien. Das beginnt innerhalb der nächsten Stunde und lässt sich nicht rückgängig machen.',
          { months: span(values.months) },
        ),
        action: t('Löschen erlauben'),
        danger: true,
      }))
    if (sure) await form.submit()
  }
  return (
    <SettingsCard
      title={t('Aufbewahrung')}
      description={t('Kundendaten nur so lange behalten, wie du sie brauchst. Das verlangt auch die DSGVO.')}
      onSubmit={() => void submit()}
      footer={<SaveBar form={form} hint={t('Offene Tickets werden nie automatisch gelöscht.')} />}
    >
      <SwitchRow
        className="border-y"
        label={t('Alte Tickets automatisch löschen')}
        hint={t('Betrifft gelöste und geschlossene Tickets samt Nachrichten und Dateien. Kunden bleiben in deiner Liste.')}
        checked={values.enabled}
        onChange={(enabled) => set({ enabled })}
      />
      {values.enabled && (
        <Field
          label={t('Löschen nach')}
          hint={t('Gezählt ab der letzten Nachricht im Ticket.')}
          error={errors['retention.months']}
          className="mt-5 max-w-xs"
        >
          <Select
            value={values.months}
            onChange={(months) => set({ months })}
            options={options.map((months) => ({ value: months, label: span(months) }))}
          />
        </Field>
      )}
    </SettingsCard>
  )
}

export function DataPage() {
  usePageTitle(t('Daten'))
  const { settings } = useBootstrap()
  return (
    <Page narrow title={t('Daten')} description={t('Alles gehört dir. Nimm es mit, sichere es oder räum auf.')}>
      <div className="grid gap-6">
        <SettingsCard
          title={t('Sicherung')}
          description={t(
            'Eine SQLite-Datei mit Tickets, Kunden und Einstellungen. Anhänge und der Schlüssel für die Passwörter liegen im Datenordner auf deinem Server. Sichere den ganzen Ordner, wenn du umziehst.',
          )}
          footer={
            <>
              <span className="min-w-44 flex-1 text-pretty">{t('Enthält alle Kundendaten. Bewahr die Datei sicher auf.')}</span>
              <DownloadButton path="/data/backup" name={`solva-${today()}.sqlite`}>
                {t('Sicherung herunterladen')}
              </DownloadButton>
            </>
          }
        />
        <SettingsCard title={t('Export')} description={t('Als CSV für Excel, Numbers oder andere Programme.')}>
          <ul className="-mb-2 divide-y border-t">
            <li className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{t('Tickets')}</p>
                <p className="mt-0.5 text-xs text-pretty text-dim">
                  {t('Alle Tickets mit Status, Zuständigen, Tags und Zeiten, ohne Nachrichten.')}
                </p>
              </div>
              <DownloadButton path="/tickets/export?view=all" name={`tickets-${today()}.csv`}>
                {t('CSV herunterladen')}
              </DownloadButton>
            </li>
            <li className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">{t('Kunden')}</p>
                <p className="mt-0.5 text-xs text-pretty text-dim">{t('Namen, Adressen, Organisationen und Notizen.')}</p>
              </div>
              <DownloadButton path="/contacts/export" name={`kunden-${today()}.csv`}>
                {t('CSV herunterladen')}
              </DownloadButton>
            </li>
          </ul>
        </SettingsCard>
        <Retention retention={settings.retention} />
      </div>
    </Page>
  )
}
