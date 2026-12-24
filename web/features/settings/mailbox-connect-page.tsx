import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { CheckCircle2, ExternalLink, Mail, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Discovery, Mailbox } from '#shared/types.ts'
import { firstName } from '#shared/placeholders.ts'
import { t } from '#shared/text.ts'
import { Page } from '@/components/shell/page.tsx'
import { Button, ButtonLink, buttonClass } from '@/components/ui/button.tsx'
import { RadioCards, type Choice } from '@/components/ui/controls.tsx'
import { Field, Input, PasswordInput } from '@/components/ui/field.tsx'
import { Card, Notice } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { bootstrapQuery, useAppState, useBootstrap, useMe } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import {
  ConnectionFields,
  Coupling,
  emptyConnection,
  toDraft,
  toServers,
  useConnectionTest,
  type ConnectionDraft,
} from './mailbox-connection.tsx'
import { LogList, mailboxLogsQuery, MailboxState } from './mailbox-status.tsx'

type ImportDays = '0' | '7' | '30' | '90'

const IMPORTS: Choice<ImportDays>[] = [
  { value: '0', label: t('Nur neue Mails'), hint: t('Alles ab jetzt') },
  { value: '7', label: t('7 Tage'), hint: t('Die letzte Woche') },
  { value: '30', label: t('30 Tage'), hint: t('Der letzte Monat') },
  { value: '90', label: t('90 Tage'), hint: t('Das letzte Quartal') },
]

const nameFrom = (email: string) => {
  const local =
    email
      .split('@')[0]
      ?.replace(/[._-]+/g, ' ')
      .trim() ?? ''
  return local.replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase())
}

function HelpLink({ link, label }: { link: string | null; label: string }) {
  if (!link) return null
  return (
    <a href={link} target="_blank" rel="noreferrer" className={buttonClass({ size: 'sm' })}>
      {label}
      <ExternalLink />
    </a>
  )
}

interface AddressStepProps {
  email: string
  name: string
  onFound: (address: { email: string; name: string }, found: Discovery) => void
}

function AddressStep({ email: initialEmail, name: initialName, onFound }: AddressStepProps) {
  const { mailboxes } = useBootstrap()
  const [email, setEmail] = useState(initialEmail)
  const [name, setName] = useState(initialName)
  const search = useMutation({
    mutationFn: async (address: string) => {
      if (mailboxes.some((mailbox) => mailbox.email.toLowerCase() === address)) {
        throw new ApiError(409, '', { email: t('Dieses Postfach ist schon verbunden.') })
      }
      return api.post<Discovery>('/mailboxes/discover', { email: address })
    },
    onSuccess: (found, address) => onFound({ email: address, name: name.trim() || nameFrom(address) }, found),
    onError: () => undefined,
  })
  const fieldError = search.error instanceof ApiError ? search.error.fields.email : undefined
  return (
    <Card className="p-5 sm:p-6">
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          search.mutate(email.trim().toLowerCase())
        }}
      >
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Field label={t('E-Mail-Adresse')} hint={t('An diese Adresse schreiben deine Kunden.')} error={fieldError}>
            <Input
              autoFocus
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="support@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Field label={t('Name des Postfachs')} hint={t('Steht als Absender in deinen Antworten.')}>
            <Input placeholder={nameFrom(email) || t('Support')} value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
        </div>
        {search.error && !fieldError && <Notice tone="error">{errorText(search.error)}</Notice>}
        <Button type="submit" variant="primary" size="lg" loading={search.isPending} className="justify-self-start">
          {search.isPending ? t('Server werden gesucht') : t('Weiter')}
        </Button>
      </form>
    </Card>
  )
}

function foundText({ provider, source }: Discovery) {
  if (source === 'none') return t('Keine Serverdaten gefunden')
  if (source === 'guess') return t('Server gefunden')
  return provider ? t('{name} erkannt', { name: provider }) : t('Server erkannt')
}

function AddressSummary({ email, name, found, onEdit }: { email: string; name: string; found: Discovery; onEdit: () => void }) {
  const good = found.source !== 'none' && !found.blocked
  return (
    <Card className="flex items-center gap-4 p-4 sm:px-6">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-line-strong bg-bg text-dim">
        <Mail className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-medium">{name}</p>
        <p className="truncate text-sm text-dim">{email}</p>
      </div>
      <p className="hidden items-center gap-1.5 text-sm text-dim sm:flex">
        {good ? <CheckCircle2 className="size-4 text-green" /> : <TriangleAlert className="size-4 text-amber" />}
        {foundText(found)}
      </p>
      <Button size="sm" onClick={onEdit}>
        {t('Ändern')}
      </Button>
    </Card>
  )
}

interface AccessStepProps {
  address: { email: string; name: string }
  found: Discovery
  onConnected: (mailbox: Mailbox, sends: boolean) => void
}

function AccessStep({ address, found, onConnected }: AccessStepProps) {
  const client = useQueryClient()
  const { demo } = useAppState()
  const [draft, setDraft] = useState<ConnectionDraft>(() => ({
    ...emptyConnection(address.email),
    imap: toDraft('imap', found.imap, address.email),
    smtp: toDraft('smtp', found.smtp, address.email),
    sameLogin: !found.imap || !found.smtp || found.imap.user === found.smtp.user || found.smtp.user === address.email,
  }))
  const [days, setDays] = useState<ImportDays>('0')
  const test = useConnectionTest(address)
  const result = test.resultFor(draft)
  const ready = Boolean(result?.imap.ok && result.smtp.ok)
  const receives = Boolean(result?.imap.ok && !result.smtp.ok)
  const password = useRef<HTMLInputElement>(null)
  const next = useRef<HTMLDivElement>(null)
  const connect = useMutation({
    mutationFn: () => api.post<Mailbox>('/mailboxes', { ...address, ...toServers(draft), importDays: Number(days) }),
    onSuccess: async (mailbox) => {
      await client.invalidateQueries({ queryKey: bootstrapQuery.queryKey })
      onConnected(mailbox, ready)
    },
  })
  useEffect(() => {
    if (ready) next.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [ready])
  const submit = () => {
    if (!draft.password) return password.current?.focus()
    void test.run(draft)
  }
  return (
    <>
      <Card className="p-5 sm:p-6">
        <form
          noValidate
          className="grid gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          {found.hint && !(ready && found.source === 'none') && (
            <Notice tone={found.source === 'none' ? 'warning' : 'info'} action={<HelpLink link={found.link} label={t('Anleitung')} />}>
              {found.hint}
            </Notice>
          )}
          <Field
            label={t('Passwort')}
            hint={t('Wird verschlüsselt gespeichert und nur für dieses Postfach benutzt.')}
            error={test.errors['imap.password']}
            className="sm:max-w-md"
          >
            <PasswordInput
              ref={password}
              autoFocus
              autoComplete="off"
              value={draft.password}
              onChange={(event) => setDraft({ ...draft, password: event.target.value })}
            />
          </Field>
          <ConnectionFields draft={draft} onChange={setDraft} test={test} startOpen={!found.imap || !found.smtp} />
          {demo && (
            <Notice>
              {t('In der Demo sind echte Postfächer abgeschaltet. Installiere Solva auf deinem Server, um dein Konto zu verbinden.')}
            </Notice>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant={ready ? 'secondary' : 'primary'} size="lg" loading={test.busy} disabled={demo}>
              {test.busy ? t('Wird getestet') : result ? t('Erneut testen') : t('Verbindung testen')}
            </Button>
            {receives && (
              <Button variant="ghost" size="lg" loading={connect.isPending} onClick={() => connect.mutate()}>
                {t('Nur mit Empfang verbinden')}
              </Button>
            )}
          </div>
          {receives && (
            <p className="-mt-2 text-sm text-pretty text-dim">
              {t('Tickets kommen dann an, deine Antworten schlagen aber fehl, bis der Versand funktioniert.')}
            </p>
          )}
        </form>
      </Card>
      {ready && (
        <div ref={next} className="animate-appear scroll-mb-6 motion-reduce:animate-none">
          <Card className="p-5 sm:p-6">
            <form
              className="grid gap-5"
              onSubmit={(event) => {
                event.preventDefault()
                connect.mutate()
              }}
            >
              <div>
                <h2 className="text-lg font-semibold tracking-tight">{t('Vorhandene Mails übernehmen?')}</h2>
                <p className="mt-1 text-sm text-pretty text-dim">
                  {t(
                    'Übernommene Mails werden Tickets, auch deine bisherigen Antworten kommen mit. In deinem Postfach ändert sich nichts.',
                  )}
                </p>
              </div>
              <RadioCards
                label={t('Vorhandene Mails')}
                value={days}
                onChange={setDays}
                options={IMPORTS}
                className="grid-cols-2 sm:grid-cols-4"
              />
              <Button type="submit" variant="primary" size="lg" loading={connect.isPending} className="justify-self-start">
                {t('Postfach verbinden')}
              </Button>
            </form>
          </Card>
        </div>
      )}
    </>
  )
}

function BlockedStep({ found, onEdit, onForce }: { found: Discovery; onEdit: () => void; onForce: () => void }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-amber" aria-hidden="true" />
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            {found.provider
              ? t('{provider} lässt sich nicht verbinden', { provider: found.provider })
              : t('Dieser Anbieter lässt sich nicht verbinden')}
          </h2>
          <p className="mt-1.5 max-w-[65ch] text-base text-pretty text-dim">{found.hint}</p>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-2 sm:pl-8">
        <Button variant="primary" onClick={onEdit}>
          {t('Andere Adresse nehmen')}
        </Button>
        {found.link && (
          <a href={found.link} target="_blank" rel="noreferrer" className={buttonClass()}>
            {t('Erklärung bei Microsoft')}
            <ExternalLink />
          </a>
        )}
        <Button variant="ghost" onClick={onForce}>
          {t('Server selbst eintragen')}
        </Button>
      </div>
    </Card>
  )
}

function ConnectedStep({ id, sends, onAnother }: { id: number; sends: boolean; onAnother: () => void }) {
  const mailbox = useBootstrap().mailboxes.find((entry) => entry.id === id)
  const { data: logs } = useQuery(mailboxLogsQuery(id, 1500))
  if (!mailbox) return null
  const progress = mailbox.status === 'syncing' ? mailbox.progress : null
  const failed = mailbox.status === 'error'
  const link = failed ? 'error' : mailbox.status === 'connecting' ? 'testing' : 'ok'
  return (
    <Card>
      <div className="grid gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold tracking-tight">{mailbox.name}</h2>
            <p className="truncate text-sm text-dim">{mailbox.email}</p>
          </div>
          <MailboxState status={mailbox.status} />
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Coupling state={link} host={mailbox.imap.host} port={String(mailbox.imap.port)} />
          <Coupling state={sends ? 'ok' : 'error'} host={mailbox.smtp.host} port={String(mailbox.smtp.port)} />
        </div>
        {progress !== null && (
          <div className="grid gap-2">
            <div
              role="progressbar"
              aria-label={t('Import')}
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-1 overflow-hidden rounded-full bg-active"
            >
              <div className="h-full rounded-full bg-fg transition-[width] duration-180" style={{ width: `${progress}%` }} />
            </div>
            <p className="text-sm text-dim tabular-nums">{mailbox.statusDetail}</p>
          </div>
        )}
        {failed && <Notice tone="error">{mailbox.statusDetail}</Notice>}
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/tickets" search={{ view: 'open' }} variant="primary" size="lg">
            {t('Zu den Tickets')}
          </ButtonLink>
          <ButtonLink to="/einstellungen/postfaecher/$id" params={{ id: String(id) }} size="lg">
            {sends ? t('Signatur festlegen') : t('Versand einrichten')}
          </ButtonLink>
          <Button variant="ghost" size="lg" onClick={onAnother}>
            {t('Weiteres Postfach')}
          </Button>
        </div>
      </div>
      <div className="border-t p-5 sm:px-6">
        <h3 className="mb-3 text-sm font-medium">{t('Protokoll')}</h3>
        <LogList entries={logs} limit={6} />
      </div>
    </Card>
  )
}

type Step = { at: 'address' } | { at: 'access'; forced?: boolean } | { at: 'done'; id: number; sends: boolean }

export function MailboxConnectPage() {
  usePageTitle(t('Postfach verbinden'))
  const navigate = useNavigate()
  const welcome = useSearch({ strict: false }).start === '1'
  const me = useMe()
  const [step, setStep] = useState<Step>({ at: 'address' })
  const [address, setAddress] = useState({ email: '', name: '' })
  const [found, setFound] = useState<Discovery | null>(null)
  const again = () => {
    setAddress({ email: '', name: '' })
    setFound(null)
    setStep({ at: 'address' })
  }
  const done = step.at === 'done'
  return (
    <Page
      narrow
      title={done ? t('Postfach verbunden') : welcome ? t('Willkommen, {name}', { name: firstName(me.name) }) : t('Postfach verbinden')}
      description={
        done
          ? step.sends
            ? t('Neue Mails werden ab jetzt von selbst zu Tickets. Deine Antworten gehen über dieses Postfach raus.')
            : t('Neue Mails werden ab jetzt von selbst zu Tickets. Deine Antworten schlagen fehl, bis der Versand funktioniert.')
          : welcome
            ? t('Verbinde dein erstes Postfach. Jede Mail, die dort ankommt, wird dann ein Ticket.')
            : t('Solva holt Mails über IMAP ab und verschickt deine Antworten über SMTP.')
      }
      {...(welcome || done ? {} : { back: { to: '/einstellungen/postfaecher', label: t('Postfächer') } })}
      actions={
        welcome &&
        !done && (
          <Button
            variant="ghost"
            onClick={() => void navigate({ to: '/tickets', search: { view: 'open' } })}
            className="-ml-3 sm:-mr-3 sm:-mb-1 sm:ml-0"
          >
            {t('Später erledigen')}
          </Button>
        )
      }
    >
      <div className="grid gap-4">
        {step.at === 'address' && (
          <AddressStep
            {...address}
            onFound={(next, discovery) => {
              setAddress(next)
              setFound(discovery)
              setStep({ at: 'access' })
            }}
          />
        )}
        {step.at === 'access' && found && (
          <>
            <AddressSummary {...address} found={found} onEdit={() => setStep({ at: 'address' })} />
            {found.blocked && !step.forced ? (
              <BlockedStep
                found={found}
                onEdit={() => setStep({ at: 'address' })}
                onForce={() => setStep({ at: 'access', forced: true })}
              />
            ) : (
              <AccessStep
                address={address}
                found={found}
                onConnected={(mailbox, sends) => setStep({ at: 'done', id: mailbox.id, sends })}
              />
            )}
          </>
        )}
        {done && <ConnectedStep id={step.id} sends={step.sends} onAnother={again} />}
      </div>
    </Page>
  )
}
