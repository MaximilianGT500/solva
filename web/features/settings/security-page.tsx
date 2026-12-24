import { DEMO_PASSWORD } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import type { SessionInfo } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Download, KeyRound, LogOut, Monitor, ShieldCheck, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { renderSVG } from 'uqr'
import { Page } from '@/components/shell/page.tsx'
import { Button } from '@/components/ui/button.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input, PasswordInput } from '@/components/ui/field.tsx'
import { Badge, LoadError, Notice, SettingsCard, Skeleton } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText, saveFile } from '@/lib/api.ts'
import { relative } from '@/lib/format.ts'
import { useNow } from '@/lib/hooks.ts'
import { stateQuery, useAppState, useMe } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { SaveBar, useForm } from './save.tsx'

export function SecurityPage() {
  usePageTitle(t('Sicherheit'))
  const { demo } = useAppState()
  return (
    <Page title={t('Sicherheit')} description={t('Passwort, zweiter Faktor und angemeldete Geräte.')} narrow>
      {demo && (
        <Notice className="mb-6">
          {t('In der Demo lautet das aktuelle Passwort „{password}“. Du kannst hier alles gefahrlos ausprobieren.', {
            password: DEMO_PASSWORD,
          })}
        </Notice>
      )}
      <div className="flex flex-col gap-6">
        <Password />
        <TwoFactor />
        <Sessions />
      </div>
    </Page>
  )
}

const blank = { current: '', next: '' }

function Password() {
  const client = useQueryClient()
  const form = useForm(
    blank,
    async (values) => {
      await api.post('/me/password', values)
      await client.invalidateQueries({ queryKey: ['sessions'] })
    },
    t('Passwort geändert'),
  )
  const short = form.values.next.length > 0 && form.values.next.length < 10
  const submit = async () => {
    if (await form.submit()) form.reset(blank)
  }
  return (
    <SettingsCard
      title={t('Passwort')}
      onSubmit={() => void submit()}
      footer={
        <SaveBar
          form={form}
          label={t('Passwort ändern')}
          hint={t('Alle anderen Geräte werden dabei abgemeldet.')}
          blocked={!form.values.current || form.values.next.length < 10}
        />
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('Aktuelles Passwort')} error={form.errors.current}>
          <PasswordInput
            autoComplete="current-password"
            value={form.values.current}
            onChange={(event) => form.set({ current: event.target.value })}
          />
        </Field>
        <Field
          label={t('Neues Passwort')}
          hint={
            short
              ? t('Noch {value} Zeichen', { value: 10 - form.values.next.length })
              : t('Mindestens 10 Zeichen. Ein paar zufällige Wörter sind besser als Sonderzeichen.')
          }
          error={form.errors.next}
        >
          <PasswordInput
            autoComplete="new-password"
            value={form.values.next}
            onChange={(event) => form.set({ next: event.target.value })}
          />
        </Field>
      </div>
    </SettingsCard>
  )
}

function TwoFactor() {
  const me = useMe()
  const [step, setStep] = useState<'setup' | 'disable' | null>(null)
  return (
    <>
      <SettingsCard
        title={t('Zweiter Faktor')}
        description={t(
          'Neben dem Passwort brauchst du dann einen Code aus einer Authenticator-App. Ein gestohlenes Passwort allein reicht nicht mehr.',
        )}
        actions={me.twoFactor ? <Badge tone="green">{t('Aktiv')}</Badge> : <Badge>{t('Aus')}</Badge>}
        footer={
          <>
            <span>
              {me.twoFactor
                ? t('Verlierst du dein Handy, helfen die Wiederherstellungscodes.')
                : t('Funktioniert mit jeder App für Einmalcodes, auch mit Passwortmanagern.')}
            </span>
            <Button
              variant={me.twoFactor ? 'secondary' : 'primary'}
              className="ml-auto"
              onClick={() => setStep(me.twoFactor ? 'disable' : 'setup')}
            >
              {me.twoFactor ? t('Ausschalten') : t('Einrichten')}
            </Button>
          </>
        }
      />
      {step === 'setup' && <SetupDialog onClose={() => setStep(null)} />}
      {step === 'disable' && <DisableDialog onClose={() => setStep(null)} />}
    </>
  )
}

function SetupDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient()
  const { workspace } = useAppState()
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<string>()
  const [recovery, setRecovery] = useState<string[] | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data, error } = useQuery({
    queryKey: ['two-factor'],
    queryFn: () => api.post<{ secret: string; uri: string }>('/me/2fa/start'),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  })
  const enable = async () => {
    setBusy(true)
    setProblem(undefined)
    try {
      const result = await api.post<{ recovery: string[] }>('/me/2fa/enable', { code: code.replace(/\s/g, '') })
      setRecovery(result.recovery)
      await client.invalidateQueries(stateQuery)
    } catch (failure) {
      setProblem(failure instanceof ApiError ? (failure.fields.code ?? failure.message) : errorText(failure))
    } finally {
      setBusy(false)
    }
  }
  const text = recovery?.join('\n') ?? ''
  const save = () =>
    saveFile(
      new Blob([t('Wiederherstellungscodes für {workspace}\nJeder Code funktioniert einmal.\n\n{text}\n', { workspace, text })], {
        type: 'text/plain',
      }),
      'wiederherstellungscodes.txt',
    )
  if (recovery) {
    return (
      <Dialog
        open
        onOpenChange={onClose}
        dismissable={false}
        title={t('Codes aufbewahren')}
        description={t('Jeder dieser Codes ersetzt einmal die App. Sie werden nur jetzt angezeigt.')}
        onSubmit={onClose}
        footer={
          <Button type="submit" variant="primary">
            {t('Ich habe sie gesichert')}
          </Button>
        }
      >
        <ul className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-md border bg-bg p-4 font-mono text-sm">
          {recovery.map((entry) => (
            <li key={entry}>{entry}</li>
          ))}
        </ul>
        <div className="mt-3 flex gap-2">
          <Button
            size="sm"
            icon={copied ? <Check className="text-green" /> : <Copy />}
            onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
          >
            {copied ? t('Kopiert') : t('Kopieren')}
          </Button>
          <Button size="sm" icon={<Download />} onClick={save}>
            {t('Als Datei speichern')}
          </Button>
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t('Zweiten Faktor einrichten')}
      description={t('Scanne den Code mit deiner Authenticator-App und gib die sechs Ziffern ein, die sie anzeigt.')}
      onSubmit={() => void enable()}
      footer={
        <>
          <Button onClick={onClose}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={code.replace(/\D/g, '').length < 6}>
            {t('Einschalten')}
          </Button>
        </>
      }
    >
      {error ? (
        <Notice tone="error">{errorText(error)}</Notice>
      ) : (
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
          {data ? (
            <div
              role="img"
              aria-label={t('QR-Code für die Authenticator-App')}
              className="size-44 shrink-0 rounded-lg bg-white p-2 [&_svg]:size-full"
              dangerouslySetInnerHTML={{ __html: renderSVG(data.uri, { border: 1 }) }}
            />
          ) : (
            <Skeleton className="size-44 shrink-0 rounded-lg" />
          )}
          <div className="w-full min-w-0">
            <Field label={t('Code')} error={problem}>
              <Input
                data-autofocus=""
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                placeholder="123456"
                className="font-mono tracking-widest"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <p className="mt-4 text-xs text-dim">{t('Kein Scan möglich? Gib diesen Schlüssel in der App ein:')}</p>
            <p className="mt-1 font-mono text-xs leading-relaxed select-all">{data?.secret.match(/.{1,4}/g)?.join(' ')}</p>
          </div>
        </div>
      )}
    </Dialog>
  )
}

function DisableDialog({ onClose }: { onClose: () => void }) {
  const client = useQueryClient()
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string>()
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setProblem(undefined)
    try {
      await api.post('/me/2fa/disable', { password })
      await client.invalidateQueries(stateQuery)
      toast(t('Zweiter Faktor ausgeschaltet'))
      onClose()
    } catch (error) {
      setProblem(error instanceof ApiError ? (error.fields.password ?? error.message) : errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      size="sm"
      onOpenChange={onClose}
      title={t('Zweiten Faktor ausschalten?')}
      description={t('Danach reicht zum Anmelden wieder das Passwort. Bestätige es einmal.')}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={onClose}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="danger" loading={busy} disabled={!password}>
            {t('Ausschalten')}
          </Button>
        </>
      }
    >
      <Field label={t('Passwort')} error={problem}>
        <PasswordInput autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
    </Dialog>
  )
}

function Sessions() {
  const client = useQueryClient()
  const now = useNow()
  const { data, error, refetch } = useQuery({ queryKey: ['sessions'], queryFn: () => api.get<SessionInfo[]>('/me/sessions') })
  const end = async (session?: SessionInfo) => {
    if (
      !session &&
      !(await confirm({
        title: t('Alle anderen Geräte abmelden?'),
        body: t('Dort ist danach eine neue Anmeldung nötig. Dieses Gerät bleibt angemeldet.'),
        action: t('Abmelden'),
      }))
    )
      return
    try {
      await api.delete(session ? `/me/sessions/${session.id}` : '/me/sessions')
      await client.invalidateQueries({ queryKey: ['sessions'] })
      toast(session ? t('Gerät abgemeldet') : t('Andere Geräte abgemeldet'))
    } catch (failure) {
      toast.error(errorText(failure))
    }
  }
  const others = data?.filter((session) => !session.current).length ?? 0
  return (
    <SettingsCard
      title={t('Angemeldete Geräte')}
      description={t('Kennst du eines nicht, melde es ab und ändere dein Passwort.')}
      footer={
        others > 0 && (
          <Button className="ml-auto" icon={<LogOut />} onClick={() => void end()}>
            {t('Alle anderen abmelden')}
          </Button>
        )
      }
    >
      {error ? (
        <LoadError error={error} retry={() => void refetch()} />
      ) : (
        <ul className="-my-1 divide-y">
          {!data && (
            <li className="flex h-15 items-center gap-3">
              <Skeleton className="size-5" />
              <Skeleton className="h-3 w-40" />
            </li>
          )}
          {data?.map((session) => (
            <li key={session.id} className="flex min-h-15 items-center gap-3 py-2">
              <span className="text-faint [&_svg]:size-5">
                {/iphone|ipad|android|handy/i.test(session.device) ? <Smartphone /> : session.device ? <Monitor /> : <KeyRound />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm">
                  <span className="truncate">{session.device || t('Unbekanntes Gerät')}</span>
                  {session.current && (
                    <Badge tone="green" icon={<ShieldCheck />}>
                      {t('Dieses Gerät')}
                    </Badge>
                  )}
                </span>
                <span className="block truncate text-xs text-dim">
                  {session.ip}
                  {session.current ? '' : `, zuletzt aktiv ${relative(session.lastSeenAt, now)}`}
                </span>
              </span>
              {!session.current && (
                <Button size="sm" onClick={() => void end(session)}>
                  {t('Abmelden')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  )
}
