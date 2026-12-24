import { t } from '#shared/text.ts'
import type { WorkspaceSettings } from '#shared/types.ts'
import { Globe } from 'lucide-react'
import { RichEditor } from '@/components/editor/rich-editor.tsx'
import { Page } from '@/components/shell/page.tsx'
import { ButtonLink } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Notice, SettingsCard } from '@/components/ui/misc.tsx'
import { Select } from '@/components/ui/select.tsx'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { SaveBar, useForm, useSaveSettings } from './save.tsx'
import { fillExample, isBlank, usePublicUrl } from './tool-shared.tsx'

type SurveySettings = WorkspaceSettings['survey']

const DELAYS = [0, 1, 4, 24, 48, 72, 168]
const delayLabel = (hours: number) => {
  if (!hours) return t('Sofort nach dem Lösen')
  if (hours < 24) return hours === 1 ? t('1 Stunde nach dem Lösen') : t('{hours} Stunden nach dem Lösen', { hours })
  return hours === 24
    ? t('1 Tag nach dem Lösen')
    : t('{value} Tage nach dem Lösen', { value: Math.round((hours / 24) * 10) / 10 }).replace('.', ',')
}

function Preview({ values }: { values: SurveySettings }) {
  const { mailboxes } = useBootstrap()
  const mailbox = mailboxes[0]
  return (
    <aside aria-label={t('Vorschau')} className="min-w-0 lg:sticky lg:top-8 lg:self-start">
      <p className="mb-3 text-xs text-faint">{t('Diese Mail bekommen deine Kunden')}</p>
      <div className="overflow-hidden rounded-xl border border-line-strong bg-raised">
        <dl className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-y-1 border-b px-5 py-4 text-sm">
          <dt className="text-faint">{t('Von')}</dt>
          <dd className="truncate">{mailbox?.name ?? t('Support')}</dd>
          <dt className="text-faint">{t('An')}</dt>
          <dd className="truncate">{t('Mia Sommer')}</dd>
          <dt className="text-faint">{t('Betreff')}</dt>
          <dd className="font-medium text-pretty">{fillExample(values.subject, false)}</dd>
        </dl>
        <div className="px-5 py-5">
          <div className="prose-mail text-sm" dangerouslySetInnerHTML={{ __html: fillExample(values.html) }} />
          <div className="mt-4 flex gap-2 text-sm font-semibold">
            {[t('Gut'), t('Nicht gut')].map((label) => (
              <span key={label} className="rounded-md border border-[#8a8a8a] px-4.5 py-2">
                {label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-3 text-xs text-pretty text-faint">
        {t('Beide Knöpfe öffnen eine kurze Seite. Gezählt wird erst, wenn der Kunde dort bestätigt.')}
      </p>
    </aside>
  )
}

export function SurveyPage() {
  usePageTitle(t('Zufriedenheit'))
  const { settings } = useBootstrap()
  const { missing } = usePublicUrl()
  const save = useSaveSettings()
  const form = useForm<SurveySettings>(settings.survey, (values) => save({ survey: values }), t('Umfrage gespeichert'))
  const { values, set, errors } = form
  const delays = DELAYS.includes(values.delayHours) ? DELAYS : [...DELAYS, values.delayHours].sort((left, right) => left - right)
  return (
    <Page
      title={t('Zufriedenheit')}
      description={t('Fragt nach gelösten Tickets, ob die Hilfe gut war. Die Antworten stehen im Ticket und in den Berichten.')}
    >
      {missing && (
        <Notice
          tone="warning"
          icon={<Globe />}
          className="mb-6"
          title={t('Es fehlt die öffentliche Adresse')}
          action={
            <ButtonLink to="/einstellungen/allgemein" size="sm">
              {t('Zu Allgemein')}
            </ButtonLink>
          }
        >
          {t('Ohne sie weiß Solva nicht, wohin die Knöpfe in der Mail führen sollen. Solange verschickt es keine Umfragen.')}
        </Notice>
      )}
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <SettingsCard
          title={t('Umfrage')}
          className="self-start"
          onSubmit={() => void form.submit()}
          footer={
            <SaveBar
              form={form}
              blocked={!values.subject.trim() || isBlank(values.html)}
              hint={t('Jedes Ticket bekommt höchstens eine Umfrage. Spam, Import und Tickets ohne Antwort bleiben außen vor.')}
            />
          }
        >
          <SwitchRow
            className="border-y"
            label={t('Umfragen verschicken')}
            hint={t('Gilt ab jetzt. Früher gelöste Tickets werden nicht nachträglich angeschrieben.')}
            checked={values.enabled}
            onChange={(enabled) => set({ enabled })}
          />
          <div className="mt-5 grid gap-5">
            <Field
              label={t('Zeitpunkt')}
              hint={t('Öffnet der Kunde das Ticket vorher wieder, geht keine Umfrage raus.')}
              error={errors['survey.delayHours']}
            >
              <Select
                value={values.delayHours}
                onChange={(delayHours) => set({ delayHours })}
                options={delays.map((hours) => ({ value: hours, label: delayLabel(hours) }))}
              />
            </Field>
            <Field label={t('Betreff')} error={errors['survey.subject']}>
              <Input value={values.subject} maxLength={200} onChange={(event) => set({ subject: event.target.value })} />
            </Field>
            <Field label={t('Text')} error={errors['survey.html']}>
              <RichEditor
                framed
                placeholders
                label={t('Text der Umfrage')}
                toolbar="compact"
                minHeight={150}
                value={values.html}
                onChange={(html) => set({ html })}
                onSubmit={() => void form.submit()}
              />
            </Field>
          </div>
        </SettingsCard>
        <Preview values={values} />
      </div>
    </Page>
  )
}
