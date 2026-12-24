import { t } from '#shared/text.ts'
import type { Me, Prefs } from '#shared/types.ts'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, BellOff, Volume2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { RichEditor } from '@/components/editor/rich-editor.tsx'
import { languageOptions } from '@/components/language-select.tsx'
import { Page } from '@/components/shell/page.tsx'
import { Button } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Notice, SettingsCard } from '@/components/ui/misc.tsx'
import { Select } from '@/components/ui/select.tsx'
import { api } from '@/lib/api.ts'
import { switchLanguage } from '@/lib/language.ts'
import { chime } from '@/lib/live.ts'
import { stateQuery, useIsAdmin, useMe } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { SaveBar, useForm } from './save.tsx'

function useSaveMe() {
  const client = useQueryClient()
  return async (patch: { name?: string; signature?: string; away?: boolean; prefs?: Partial<Prefs> }) => {
    const me = await api.patch<Me>('/me', patch)
    client.setQueryData(stateQuery.queryKey, (current) => current && { ...current, me })
  }
}

export function ProfilePage() {
  usePageTitle(t('Profil'))
  const me = useMe()
  return (
    <Page title={t('Profil')} description={t('Nur für dich, nicht für das Team.')} narrow>
      <div className="flex flex-col gap-6">
        <Person me={me} />
        <OwnLanguage me={me} />
        <Signature me={me} />
        <Alerts me={me} />
        <Replying me={me} />
      </div>
    </Page>
  )
}

function Person({ me }: { me: Me }) {
  const save = useSaveMe()
  const admin = useIsAdmin()
  const form = useForm({ name: me.name, away: me.away }, ({ name, away }) => save({ name: name.trim(), away }), t('Profil gespeichert'))
  return (
    <SettingsCard
      title={t('Person')}
      onSubmit={() => void form.submit()}
      footer={<SaveBar form={form} blocked={!form.values.name.trim()} />}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('Name')} hint={t('Steht unter deinen Antworten.')} error={form.errors.name}>
          <Input autoComplete="name" value={form.values.name} onChange={(event) => form.set({ name: event.target.value })} />
        </Field>
        <Field
          label={t('E-Mail')}
          hint={admin ? t('Zum Anmelden. Ändern kannst du sie unter Team.') : t('Zum Anmelden. Ändern kann sie die Verwaltung.')}
        >
          <Input value={me.email} readOnly className="text-dim" />
        </Field>
      </div>
      <div className="mt-4 border-t">
        <SwitchRow
          className="pb-0"
          label={t('Abwesend')}
          hint={t('Regeln und automatische Zuweisungen lassen dich dann aus.')}
          checked={form.values.away}
          onChange={(away) => form.set({ away })}
        />
      </div>
    </SettingsCard>
  )
}

function OwnLanguage({ me }: { me: Me }) {
  const save = useSaveMe()
  const form = useForm({ language: me.language }, async ({ language }) => {
    await save({ prefs: { language } })
    switchLanguage(language)
  })
  return (
    <SettingsCard
      title={t('Sprache')}
      description={t('Oberfläche und Benachrichtigungen. Deine Kunden merken davon nichts.')}
      onSubmit={() => void form.submit()}
      footer={<SaveBar form={form} />}
    >
      <div className="max-w-sm">
        <Select
          label={t('Sprache')}
          value={form.values.language}
          onChange={(language) => form.set({ language })}
          options={languageOptions}
        />
      </div>
    </SettingsCard>
  )
}

function Signature({ me }: { me: Me }) {
  const save = useSaveMe()
  const form = useForm({ signature: me.signature }, (values) => save(values), t('Signatur gespeichert'))
  return (
    <SettingsCard
      title={t('Signatur')}
      description={t('Kommt unter deine Antworten, noch vor der Signatur des Postfachs.')}
      onSubmit={() => void form.submit()}
      footer={<SaveBar form={form} hint={t('Leer lassen, wenn die Signatur des Postfachs reicht.')} />}
    >
      <RichEditor
        framed
        label={t('Signatur')}
        placeholder={t('Viele Grüße, Mia')}
        minHeight={96}
        value={form.values.signature}
        onChange={(signature) => form.set({ signature })}
        onSubmit={() => void form.submit()}
      />
    </SettingsCard>
  )
}

function Alerts({ me }: { me: Me }) {
  const save = useSaveMe()
  const form = useForm(
    { desktop: me.prefs.desktop, sound: me.prefs.sound, notifyNew: me.prefs.notifyNew },
    (prefs) => save({ prefs }),
    t('Benachrichtigungen gespeichert'),
  )
  const supported = 'Notification' in window
  const [permission, setPermission] = useState(supported ? Notification.permission : 'denied')
  const testable = form.values.desktop && permission === 'granted'
  const allow = async () => {
    const next = await Notification.requestPermission()
    setPermission(next)
    if (next === 'granted') test()
  }
  const test = () => {
    try {
      new Notification(t('So sieht eine Benachrichtigung aus'), { body: t('Mia Krüger hat auf Ticket 1042 geantwortet.'), tag: 'test' })
    } catch {
      toast(t('Auf diesem Gerät zeigt der Browser Benachrichtigungen nur in der App an.'))
    }
  }
  return (
    <SettingsCard
      title={t('Benachrichtigungen')}
      description={t('Du hörst von neuen Antworten auf deine Tickets, von Zuweisungen, Erwähnungen und ablaufenden Fristen.')}
      onSubmit={() => void form.submit()}
      footer={<SaveBar form={form} />}
    >
      <div className="-my-3 divide-y">
        <SwitchRow
          label={t('Neue Tickets ohne Zuweisung')}
          hint={t('Sagt dir Bescheid, wenn etwas eintrifft, das noch niemand übernommen hat.')}
          checked={form.values.notifyNew}
          onChange={(notifyNew) => form.set({ notifyNew })}
        />
        <SwitchRow
          label={t('Hinweise auf dem Desktop')}
          hint={t('Wenn der Tab im Hintergrund liegt.')}
          checked={form.values.desktop}
          onChange={(desktop) => form.set({ desktop })}
        />
        <SwitchRow
          label={t('Ton')}
          hint={t('Ein kurzer, leiser Doppelton.')}
          checked={form.values.sound}
          onChange={(sound) => form.set({ sound })}
        />
      </div>
      {form.values.desktop && permission === 'default' && (
        <Notice
          className="mt-5"
          icon={<Bell />}
          action={
            <Button size="sm" onClick={() => void allow()}>
              {t('Erlauben')}
            </Button>
          }
        >
          {t('Dein Browser fragt einmal nach, ob diese Seite Hinweise zeigen darf.')}
        </Notice>
      )}
      {form.values.desktop && permission === 'denied' && (
        <Notice className="mt-5" tone="warning" icon={<BellOff />}>
          {supported
            ? t('Dein Browser blockiert Hinweise von dieser Seite. Erlaube sie über das Symbol neben der Adresszeile.')
            : t('Dieser Browser zeigt keine Hinweise auf dem Desktop.')}
        </Notice>
      )}
      {(testable || form.values.sound) && (
        <div className="mt-5 flex flex-wrap gap-2">
          {testable && (
            <Button size="sm" icon={<Bell />} onClick={test}>
              {t('Hinweis testen')}
            </Button>
          )}
          {form.values.sound && (
            <Button size="sm" icon={<Volume2 />} onClick={chime}>
              {t('Ton anhören')}
            </Button>
          )}
        </div>
      )}
    </SettingsCard>
  )
}

const undoOptions = [0, 5, 10, 20, 30].map((value) => ({ value, label: value ? t('{value} Sekunden', { value }) : t('Sofort senden') }))

function Replying({ me }: { me: Me }) {
  const save = useSaveMe()
  const form = useForm(
    { undoSeconds: me.prefs.undoSeconds, afterSend: me.prefs.afterSend },
    (prefs) => save({ prefs }),
    t('Verhalten gespeichert'),
  )
  const options = undoOptions.some((option) => option.value === form.values.undoSeconds)
    ? undoOptions
    : [...undoOptions, { value: form.values.undoSeconds, label: t('{undoSeconds} Sekunden', { undoSeconds: form.values.undoSeconds }) }]
  return (
    <SettingsCard title={t('Beim Antworten')} onSubmit={() => void form.submit()} footer={<SaveBar form={form} />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('Senden rückgängig machen')} hint={t('So lange wartet die Mail, bevor sie wirklich rausgeht.')}>
          <Select
            label={t('Senden rückgängig machen')}
            value={form.values.undoSeconds}
            options={options}
            onChange={(undoSeconds) => form.set({ undoSeconds })}
          />
        </Field>
        <Field label={t('Nach dem Senden')} hint={t('Wohin es geht, wenn deine Antwort raus ist.')}>
          <Select
            label={t('Nach dem Senden')}
            value={form.values.afterSend}
            onChange={(afterSend) => form.set({ afterSend })}
            options={[
              { value: 'stay', label: t('Beim Ticket bleiben') },
              { value: 'next', label: t('Nächstes Ticket öffnen') },
              { value: 'list', label: t('Zurück zur Liste') },
            ]}
          />
        </Field>
      </div>
    </SettingsCard>
  )
}
