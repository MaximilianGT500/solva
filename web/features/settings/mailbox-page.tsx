import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from '@tanstack/react-router'
import { FolderSync, Mail, Pause, Play, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { count, t } from '#shared/text.ts'
import type { ConnectionTest, Mailbox } from '#shared/types.ts'
import { RichEditor } from '@/components/editor/rich-editor.tsx'
import { Page } from '@/components/shell/page.tsx'
import { Button, ButtonLink } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Field, Input, PasswordInput } from '@/components/ui/field.tsx'
import { Avatar, Empty, Notice, SettingsCard } from '@/components/ui/misc.tsx'
import { Select, type Option } from '@/components/ui/select.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { byName } from '@/lib/format.ts'
import { bootstrapQuery, useAppState, useBootstrap } from '@/lib/queries.ts'
import { usePageCommands, usePageTitle } from '@/lib/ui.ts'
import {
  ConnectionFields,
  Coupling,
  emptyConnection,
  toDraft,
  toServers,
  useConnectionTest,
  type ConnectionDraft,
  type LinkState,
} from './mailbox-connection.tsx'
import { LogList, mailboxLogsQuery, MailboxState, useMailboxPatch, useMailboxSync } from './mailbox-status.tsx'

const saved = () => toast(t('Postfach gespeichert'))

interface SaveBarProps {
  hint: string
  dirty: boolean
  busy: boolean
  label?: string
}

const SaveBar = ({ hint, dirty, busy, label = t('Speichern') }: SaveBarProps) => (
  <>
    <span className="min-w-0 flex-1 text-pretty">{hint}</span>
    <Button type="submit" variant="primary" disabled={!dirty} loading={busy}>
      {label}
    </Button>
  </>
)

function GeneralCard({ mailbox }: { mailbox: Mailbox }) {
  const { users, teams } = useBootstrap()
  const [name, setName] = useState(mailbox.name)
  const [assignee, setAssignee] = useState(mailbox.defaultAssignee)
  const [team, setTeam] = useState(mailbox.defaultTeam)
  const patch = useMailboxPatch(mailbox.id)
  const errors = patch.error instanceof ApiError ? patch.error.fields : {}
  const people: Option<number | null>[] = [
    { value: null, label: t('Niemand') },
    ...users
      .filter((user) => !user.disabled && !user.pending)
      .toSorted(byName)
      .map((user) => ({ value: user.id, label: user.name, icon: <Avatar name={user.name} size="xs" /> })),
  ]
  const groups: Option<number | null>[] = [
    { value: null, label: t('Kein Team') },
    ...teams.toSorted(byName).map((entry) => ({ value: entry.id, label: entry.name })),
  ]
  const dirty = name.trim() !== mailbox.name || assignee !== mailbox.defaultAssignee || team !== mailbox.defaultTeam
  return (
    <SettingsCard
      title={t('Allgemein')}
      description={t('Der Name steht als Absender in deinen Antworten.')}
      onSubmit={() => patch.mutate({ name, defaultAssignee: assignee, defaultTeam: team }, { onSuccess: saved })}
      footer={<SaveBar hint={t('Die Zuweisung gilt für neue Tickets aus diesem Postfach.')} dirty={dirty} busy={patch.isPending} />}
    >
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label={t('Name')} error={errors.name} className="sm:col-span-2 sm:max-w-md">
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t('Neue Tickets zuweisen an')}>
          <Select value={assignee} onChange={setAssignee} options={people} />
        </Field>
        <Field label={t('Team')}>
          <Select value={team} onChange={setTeam} options={groups} />
        </Field>
      </div>
    </SettingsCard>
  )
}

const draftOf = ({ email, imap, smtp, allowSelfSigned }: Mailbox): ConnectionDraft => ({
  ...emptyConnection(email),
  imap: toDraft('imap', imap, email),
  smtp: toDraft('smtp', smtp, email),
  sameLogin: smtp.user === imap.user,
  allowSelfSigned,
})

function AccessCard({ mailbox }: { mailbox: Mailbox }) {
  const { demo } = useAppState()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => draftOf(mailbox))
  const test = useConnectionTest({ id: mailbox.id, name: mailbox.name, email: mailbox.email })
  const patch = useMailboxPatch(mailbox.id)
  const link: LinkState = { connected: 'ok', syncing: 'ok', connecting: 'testing', error: 'error', paused: 'idle' }[
    mailbox.status
  ] as LinkState
  const result = test.resultFor(draft)
  const close = () => {
    setEditing(false)
    setDraft(draftOf(mailbox))
    test.reset()
  }
  const save = (force = false) => {
    const store = () =>
      patch.mutate(toServers(draft), {
        onSuccess: () => {
          toast(t('Zugangsdaten gespeichert'))
          setEditing(false)
          test.reset()
          setDraft((current) => ({ ...current, password: '', smtpPassword: '' }))
        },
      })
    if (force) return store()
    void test.run(draft).then((tested) => {
      if (tested?.imap.ok && tested.smtp.ok) store()
    })
  }
  if (!editing) {
    return (
      <SettingsCard
        title={t('Zugangsdaten')}
        description={t('Darüber holt Solva Mails ab und verschickt Antworten.')}
        footer={
          <>
            <span className="min-w-0 flex-1 text-pretty">
              {demo
                ? t('In der Demo lassen sich die Zugangsdaten nicht ändern.')
                : t('Passwörter liegen verschlüsselt in deiner Datenbank.')}
            </span>
            <Button disabled={demo} onClick={() => setEditing(true)}>
              {t('Ändern')}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {(['imap', 'smtp'] as const).map((kind) => (
            <div key={kind} className="grid min-w-0 gap-2">
              <p className="flex items-baseline justify-between gap-3 text-sm text-dim">
                {kind === 'imap' ? t('Empfang über IMAP') : t('Versand über SMTP')}
                {kind === 'smtp' && mailbox.enabled && <span className="text-xs text-faint">{t('verbindet bei Bedarf')}</span>}
              </p>
              <Coupling
                state={kind === 'imap' ? link : mailbox.enabled ? 'set' : 'idle'}
                host={mailbox[kind].host}
                port={String(mailbox[kind].port)}
              />
            </div>
          ))}
        </div>
      </SettingsCard>
    )
  }
  const failed = result && !(result.imap.ok && result.smtp.ok)
  return (
    <SettingsCard
      title={t('Zugangsdaten')}
      description={t('Solva testet die Verbindung, bevor etwas gespeichert wird.')}
      onSubmit={() => save()}
      footer={
        <>
          <Button variant="ghost" onClick={close} className="-ml-3">
            {t('Abbrechen')}
          </Button>
          <span className="flex flex-wrap gap-2">
            {failed && (
              <Button onClick={() => save(true)} loading={patch.isPending}>
                {t('Trotzdem speichern')}
              </Button>
            )}
            <Button type="submit" variant="primary" loading={test.busy || patch.isPending}>
              {test.busy ? t('Wird getestet') : failed ? t('Erneut testen') : t('Testen und speichern')}
            </Button>
          </span>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5">
        <Field
          label={t('Passwort')}
          hint={t('Leer lassen, um das gespeicherte zu behalten.')}
          error={test.errors['imap.password']}
          className="sm:max-w-md"
        >
          <PasswordInput
            autoFocus
            autoComplete="off"
            value={draft.password}
            onChange={(event) => setDraft({ ...draft, password: event.target.value })}
          />
        </Field>
        <ConnectionFields draft={draft} onChange={setDraft} test={test} startOpen keepsPassword />
      </div>
    </SettingsCard>
  )
}

function SignatureCard({ mailbox }: { mailbox: Mailbox }) {
  const [html, setHtml] = useState(mailbox.signature)
  const patch = useMailboxPatch(mailbox.id)
  return (
    <SettingsCard
      title={t('Signatur')}
      description={t('Steht unter jeder Antwort aus diesem Postfach, solange die Person keine eigene Signatur im Profil hat.')}
      onSubmit={() => patch.mutate({ signature: html }, { onSuccess: () => toast(t('Signatur gespeichert')) })}
      footer={
        <SaveBar
          hint={t('Platzhalter wie Name und Adresse füllt Solva beim Versand aus.')}
          dirty={html !== mailbox.signature}
          busy={patch.isPending}
        />
      }
    >
      <RichEditor
        label={t('Signatur')}
        value={html}
        onChange={setHtml}
        toolbar="compact"
        placeholders
        minHeight={110}
        placeholder={t('Freundliche Grüße')}
      />
    </SettingsCard>
  )
}

function AutoReplyCard({ mailbox }: { mailbox: Mailbox }) {
  const [reply, setReply] = useState(mailbox.autoReply)
  const patch = useMailboxPatch(mailbox.id)
  const dirty = JSON.stringify(reply) !== JSON.stringify(mailbox.autoReply)
  return (
    <SettingsCard
      title={t('Automatische Antwort')}
      description={t(
        'Bestätigt jedem Kunden sofort den Eingang seiner Nachricht. Newsletter, Abwesenheitsnotizen und Spam bekommen keine.',
      )}
      onSubmit={() => patch.mutate({ autoReply: reply }, { onSuccess: () => toast(t('Automatische Antwort gespeichert')) })}
      footer={
        <SaveBar
          hint={t('Geht nur bei neuen Tickets raus, höchstens dreimal pro Stunde an dieselbe Adresse.')}
          dirty={dirty}
          busy={patch.isPending}
        />
      }
    >
      <SwitchRow
        label={t('Eingang bestätigen')}
        checked={reply.enabled}
        onChange={(enabled) => setReply({ ...reply, enabled })}
        className="py-0"
      />
      {reply.enabled && (
        <div className="mt-5 grid grid-cols-1 gap-5">
          <Field label={t('Betreff')}>
            <Input
              value={reply.subject}
              onChange={(event) => setReply({ ...reply, subject: event.target.value })}
              placeholder={t('Wir haben Ihre Nachricht erhalten')}
            />
          </Field>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t('Text')}</span>
            <RichEditor
              label={t('Text der automatischen Antwort')}
              value={reply.html}
              onChange={(html) => setReply((current) => ({ ...current, html }))}
              toolbar="compact"
              placeholders
              minHeight={160}
            />
          </div>
        </div>
      )}
    </SettingsCard>
  )
}

function BehaviourCard({ mailbox }: { mailbox: Mailbox }) {
  const { demo } = useAppState()
  const patch = useMailboxPatch(mailbox.id)
  const folders = useMutation({
    mutationFn: async () => {
      const { id, name, email } = mailbox
      const tested = await api.post<ConnectionTest>('/mailboxes/test', { id, name, email, ...toServers(draftOf(mailbox)) })
      if (!tested.imap.ok) throw new Error(`${tested.imap.title}. ${tested.imap.hint ?? ''}`)
      return tested.imap.folders
    },
  })
  const options = [...new Set([mailbox.folder, ...(folders.data ?? [])])].map((folder) => ({
    value: folder,
    label: folder === 'INBOX' ? t('Posteingang') : folder,
  }))
  const toggle = (key: 'saveSent' | 'trackSent' | 'markSeen') => ({
    checked:
      patch.isPending && patch.variables && key in patch.variables
        ? Boolean((patch.variables as Record<string, unknown>)[key])
        : mailbox[key],
    onChange: (value: boolean) => patch.mutate({ [key]: value }),
  })
  return (
    <SettingsCard title={t('Verhalten')} description={t('So geht Solva mit den Mails in deinem Postfach um. Änderungen gelten sofort.')}>
      <div className="-mb-3 divide-y">
        <SwitchRow
          label={t('Antworten im Gesendet-Ordner ablegen')}
          hint={t('So siehst du sie auch in anderen Mailprogrammen. Gmail macht das von selbst.')}
          {...toggle('saveSent')}
          className="pt-0"
        />
        <SwitchRow
          label={t('Antworten aus anderen Mailprogrammen übernehmen')}
          hint={t('Schreibst du einem Kunden vom Handy aus, erscheint die Antwort auch im Ticket.')}
          {...toggle('trackSent')}
        />
        <SwitchRow
          label={t('Abgeholte Mails als gelesen markieren')}
          hint={t('Gilt im Postfach selbst, nicht für die Tickets.')}
          {...toggle('markSeen')}
        />
        <div className="flex flex-wrap items-end gap-3 py-4">
          <Field label={t('Überwachter Ordner')} hint={t('Nur Mails aus diesem Ordner werden Tickets.')} className="min-w-56 flex-1">
            <Select
              value={mailbox.folder}
              onChange={(folder) =>
                folder !== mailbox.folder &&
                patch.mutate({ folder }, { onSuccess: () => toast(t('Solva überwacht jetzt „{folder}“', { folder })) })
              }
              options={options}
            />
          </Field>
          {!folders.data && (
            <Button
              size="lg"
              icon={<FolderSync />}
              loading={folders.isPending}
              disabled={demo}
              onClick={() => folders.mutate()}
              className="sm:mb-6"
            >
              {t('Ordner laden')}
            </Button>
          )}
        </div>
      </div>
    </SettingsCard>
  )
}

function LogCard({ mailbox }: { mailbox: Mailbox }) {
  const { data, error } = useQuery(mailboxLogsQuery(mailbox.id))
  return (
    <SettingsCard title={t('Protokoll')} description={t('Die letzten 100 Ereignisse seit dem Start von Solva.')}>
      {error ? (
        <Notice tone="error">{errorText(error)}</Notice>
      ) : (
        <div className="scroll-area max-h-80">
          <LogList entries={data} />
        </div>
      )}
    </SettingsCard>
  )
}

function DangerCard({ mailbox }: { mailbox: Mailbox }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const { demo } = useAppState()
  const patch = useMailboxPatch(mailbox.id)
  const remove = useMutation({
    mutationFn: () => api.delete(`/mailboxes/${mailbox.id}`),
    onSuccess: async () => {
      toast(t('{name} entfernt', { name: mailbox.name }))
      await navigate({ to: '/einstellungen/postfaecher', replace: true })
      await client.invalidateQueries({ queryKey: bootstrapQuery.queryKey })
    },
  })
  const paused = !mailbox.enabled
  const ask = async () => {
    const sure = await confirm({
      title: t('{name} entfernen?', { name: mailbox.name }),
      body: `${t('Solva trennt die Verbindung und löscht die Zugangsdaten.')} ${mailbox.tickets ? count(mailbox.tickets, 'Ticket bleibt erhalten, Antworten darauf sind aber nicht mehr möglich.', 'Tickets bleiben erhalten, Antworten darauf sind aber nicht mehr möglich.') : t('Deine Mails im Postfach bleiben unverändert.')}`,
      action: t('Postfach entfernen'),
      danger: true,
      typed: mailbox.email,
    })
    if (sure) remove.mutate()
  }
  return (
    <>
      <SettingsCard
        title={paused ? t('Postfach fortsetzen') : t('Postfach pausieren')}
        description={
          paused
            ? t('Solva holt dann alle Mails nach, die in der Pause angekommen sind.')
            : t(
                'Solva holt keine Mails mehr ab und verschickt keine Antworten. Neue Mails bleiben im Postfach liegen und kommen später nach.',
              )
        }
        footer={
          <>
            <span />
            <Button
              icon={paused ? <Play /> : <Pause />}
              loading={patch.isPending}
              onClick={() =>
                patch.mutate({ enabled: paused }, { onSuccess: () => toast(paused ? t('Postfach läuft wieder') : t('Postfach pausiert')) })
              }
            >
              {paused ? t('Fortsetzen') : t('Pausieren')}
            </Button>
          </>
        }
      />
      <SettingsCard
        tone="danger"
        title={t('Postfach entfernen')}
        description={t('Die Verbindung und die Zugangsdaten werden gelöscht. Tickets und die Mails in deinem Postfach bleiben erhalten.')}
        footer={
          <>
            <span className="min-w-0 flex-1 text-pretty">
              {demo ? t('In der Demo nicht möglich.') : t('Das lässt sich nicht rückgängig machen.')}
            </span>
            <Button variant="danger" disabled={demo} loading={remove.isPending} onClick={() => void ask()}>
              {t('Postfach entfernen')}
            </Button>
          </>
        }
      />
    </>
  )
}

function MailboxDetail({ mailbox }: { mailbox: Mailbox }) {
  usePageTitle(mailbox.name)
  const sync = useMailboxSync()
  usePageCommands(t('Postfach'), [
    { id: 'mailbox-sync', label: t('{name} jetzt abrufen', { name: mailbox.name }), icon: <RefreshCw />, run: () => sync.mutate(mailbox) },
  ])
  return (
    <Page
      narrow
      title={mailbox.name}
      description={mailbox.email}
      back={{ to: '/einstellungen/postfaecher', label: t('Postfächer') }}
      actions={
        <>
          <MailboxState status={mailbox.status} className="mr-2" />
          <Button icon={<RefreshCw />} loading={sync.isPending} disabled={!mailbox.enabled} onClick={() => sync.mutate(mailbox)}>
            {t('Jetzt abrufen')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-6">
        {mailbox.statusDetail && (mailbox.status === 'error' || mailbox.status === 'syncing') && (
          <Notice tone={mailbox.status === 'error' ? 'error' : 'info'}>{mailbox.statusDetail}</Notice>
        )}
        <GeneralCard mailbox={mailbox} />
        <AccessCard mailbox={mailbox} />
        <SignatureCard mailbox={mailbox} />
        <AutoReplyCard mailbox={mailbox} />
        <BehaviourCard mailbox={mailbox} />
        <LogCard mailbox={mailbox} />
        <DangerCard mailbox={mailbox} />
      </div>
    </Page>
  )
}

export function MailboxPage() {
  const id = Number(useParams({ strict: false }).id)
  const mailbox = useBootstrap().mailboxes.find((entry) => entry.id === id)
  if (mailbox) return <MailboxDetail key={mailbox.id} mailbox={mailbox} />
  return (
    <Page narrow title={t('Postfach')} back={{ to: '/einstellungen/postfaecher', label: t('Postfächer') }}>
      <Empty
        icon={<Mail />}
        title={t('Dieses Postfach gibt es nicht mehr')}
        body={t('Es wurde entfernt oder der Link ist veraltet.')}
        action={<ButtonLink to="/einstellungen/postfaecher">{t('Zu den Postfächern')}</ButtonLink>}
      />
    </Page>
  )
}
