import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, ChevronDown, CircleAlert } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { t } from '#shared/text.ts'
import type { ConnectionResult, ConnectionTest, MailboxInput, Security, ServerSettings } from '#shared/types.ts'
import { LogoMark } from '@/components/logo.tsx'
import { Button } from '@/components/ui/button.tsx'
import { CheckField } from '@/components/ui/controls.tsx'
import { Field, Input, PasswordInput } from '@/components/ui/field.tsx'
import { Select } from '@/components/ui/select.tsx'
import { api, ApiError } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { number } from '@/lib/format.ts'

export type Kind = 'imap' | 'smtp'

export interface ServerDraft {
  host: string
  port: string
  security: Security
  user: string
}

export interface ConnectionDraft {
  imap: ServerDraft
  smtp: ServerDraft
  password: string
  smtpPassword: string
  sameLogin: boolean
  allowSelfSigned: boolean
}

const PORTS: Record<Kind, Record<Security, string>> = {
  imap: { tls: '993', starttls: '143', none: '143' },
  smtp: { tls: '465', starttls: '587', none: '25' },
}
const NAMES: Record<Kind, { title: string; protocol: string }> = {
  imap: { title: t('Empfang'), protocol: 'IMAP' },
  smtp: { title: t('Versand'), protocol: 'SMTP' },
}
const SECURITIES: { value: Security; label: string }[] = [
  { value: 'tls', label: 'TLS' },
  { value: 'starttls', label: 'STARTTLS' },
  { value: 'none', label: t('Keine') },
]

export const toDraft = (kind: Kind, server: ServerSettings | null, user: string): ServerDraft =>
  server
    ? { host: server.host, port: String(server.port), security: server.security, user: server.user }
    : { host: '', port: PORTS[kind].tls, security: 'tls', user }

export const emptyConnection = (user: string): ConnectionDraft => ({
  imap: toDraft('imap', null, user),
  smtp: toDraft('smtp', null, user),
  password: '',
  smtpPassword: '',
  sameLogin: true,
  allowSelfSigned: false,
})

export function toServers(draft: ConnectionDraft): Pick<MailboxInput, 'imap' | 'smtp' | 'allowSelfSigned'> {
  const server = ({ host, port, security, user }: ServerDraft, password: string) => ({
    host: host.trim(),
    port: Number(port) || 0,
    security,
    user: user.trim(),
    ...(password ? { password } : {}),
  })
  return {
    imap: server(draft.imap, draft.password),
    smtp: server(
      draft.sameLogin ? { ...draft.smtp, user: draft.smtp.user || draft.imap.user } : draft.smtp,
      draft.sameLogin ? draft.password : draft.smtpPassword,
    ),
    allowSelfSigned: draft.allowSelfSigned,
  }
}

export type LinkState = 'idle' | 'testing' | 'set' | 'ok' | 'error'

export function useConnectionTest(identity: { id?: number; name: string; email: string }) {
  const [tested, setTested] = useState<{ key: string; result: ConnectionTest } | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const mutation = useMutation({
    mutationFn: (draft: ConnectionDraft) => api.post<ConnectionTest>('/mailboxes/test', { ...identity, ...toServers(draft) }),
    onMutate: () => setErrors({}),
    onSuccess: (result, draft) => setTested({ key: JSON.stringify(draft), result }),
    onError: (error) => {
      if (error instanceof ApiError) setErrors(error.fields)
    },
  })
  const resultFor = (draft: ConnectionDraft) => (tested?.key === JSON.stringify(draft) ? tested.result : null)
  return {
    run: (draft: ConnectionDraft) => mutation.mutateAsync(draft).catch(() => null),
    busy: mutation.isPending,
    failure: mutation.error,
    errors,
    resultFor,
    reset: () => {
      setTested(null)
      setErrors({})
      mutation.reset()
    },
  }
}

const strokes: Record<LinkState, string> = {
  idle: 'text-line-strong',
  testing: 'animate-pulse text-faint motion-reduce:animate-none',
  set: 'text-line-strong',
  ok: 'text-green',
  error: 'text-red/70',
}

export function Coupling({ state, host, port, className }: { state: LinkState; host: string; port: string; className?: string }) {
  const closed = state === 'ok' || state === 'set'
  return (
    <div aria-hidden="true" className={cn('flex h-11 min-w-0 transition-colors duration-180', strokes[state], className)}>
      <span className="flex items-center gap-2 rounded-l-md border-y border-l border-current bg-bg pr-1 pl-3">
        <LogoMark className="size-4 text-fg" />
        <span className="text-xs font-medium text-fg">{'Solva'}</span>
      </span>
      <svg viewBox="0 0 13 44" className="h-11 w-[13px] shrink-0" fill="var(--color-bg)">
        <path d="M0 .5H12V14a8 8 0 0 0 0 16V43.500H0" stroke="currentColor" />
      </svg>
      <svg
        viewBox="0 0 11 44"
        className={cn(
          'relative h-11 w-[11px] shrink-0 transition-[margin] duration-180 ease-out motion-reduce:transition-none',
          closed ? '-ml-[11px]' : 'ml-1.5',
        )}
        fill="var(--color-bg)"
      >
        <path d="M11 .5H10V14a8 8 0 0 0 0 16V43.500H11" stroke="currentColor" />
      </svg>
      <span className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-r-md border-y border-r border-current bg-bg pr-3 pl-2 font-mono text-xs">
        <span className={cn('truncate', host ? 'text-fg' : 'text-faint')}>{host || t('Server fehlt')}</span>
        <span className="text-dim tabular-nums">{port}</span>
      </span>
    </div>
  )
}

function Result({ result, children }: { result: ConnectionResult; children?: ReactNode }) {
  const Icon = result.ok ? CheckCircle2 : CircleAlert
  return (
    <div className="flex animate-appear items-start gap-2 text-sm motion-reduce:animate-none">
      <Icon className={cn('mt-0.5 size-4 shrink-0', result.ok ? 'text-green' : 'text-red')} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-3">
          <span className={cn('font-medium', result.ok ? 'text-fg' : 'text-red')}>{result.title}</span>
          <span className="shrink-0 text-xs text-faint tabular-nums">{number(result.ms)} ms</span>
        </p>
        {result.hint && <p className="mt-0.5 text-pretty wrap-anywhere text-dim">{result.hint}</p>}
        {children}
      </div>
    </div>
  )
}

interface ServerBlockProps {
  kind: Kind
  draft: ConnectionDraft
  onChange: (draft: ConnectionDraft) => void
  open: boolean
  onToggle: () => void
  result: ConnectionResult | null
  busy: boolean
  errors: Record<string, string>
  keepsPassword?: boolean
}

function ServerBlock({ kind, draft, onChange, open, onToggle, result, busy, errors, keepsPassword }: ServerBlockProps) {
  const panel = useId()
  const server = draft[kind]
  const { title, protocol } = NAMES[kind]
  const state: LinkState = busy ? 'testing' : result ? (result.ok ? 'ok' : 'error') : 'idle'
  const set = (patch: Partial<ServerDraft>) => onChange({ ...draft, [kind]: { ...server, ...patch } })
  const setSecurity = (security: Security) =>
    set({ security, ...(Object.values(PORTS[kind]).includes(server.port) || !server.port ? { port: PORTS[kind][security] } : {}) })
  const setPort = (port: string) => {
    const digits = port.replace(/\D/g, '').slice(0, 5)
    set({
      port: digits,
      ...(digits === PORTS[kind].tls ? { security: 'tls' } : digits === PORTS[kind].starttls ? { security: 'starttls' } : {}),
    })
  }
  const error = (name: string) => errors[`${kind}.${name}`]
  return (
    <section className="flex min-w-0 flex-col gap-4 rounded-lg border bg-raised p-4">
      <header className="flex items-center justify-between gap-3">
        <h3 className="flex items-baseline gap-2 text-sm font-medium">
          {title}
          <span className="font-normal text-faint">{protocol}</span>
        </h3>
        <Button variant="ghost" size="xs" aria-expanded={open} aria-controls={panel} onClick={onToggle} className="-mr-1.5">
          {open ? t('Einklappen') : t('Anpassen')}
          <ChevronDown className={cn('transition-transform duration-150', open && 'rotate-180')} />
        </Button>
      </header>
      <Coupling state={state} host={server.host} port={server.port} />
      <div id={panel} hidden={!open} className="grid gap-4">
        <Field label={t('Server')} error={error('host')}>
          <Input
            mono
            value={server.host}
            onChange={(event) => set({ host: event.target.value })}
            placeholder={kind === 'imap' ? 'imap.example.com' : 'smtp.example.com'}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </Field>
        <div className="grid grid-cols-[6rem_1fr] gap-3">
          <Field label={t('Port')} error={error('port')}>
            <Input mono inputMode="numeric" value={server.port} onChange={(event) => setPort(event.target.value)} />
          </Field>
          <Field label={t('Verschlüsselung')}>
            <Select value={server.security} onChange={setSecurity} options={SECURITIES} />
          </Field>
        </div>
        {server.security === 'none' && (
          <p className="text-xs text-pretty text-amber">
            {t('Ohne Verschlüsselung kann jeder im selben Netz das Passwort mitlesen. Nutze das nur im eigenen Netz.')}
          </p>
        )}
        {kind === 'smtp' && (
          <CheckField
            label={t('Gleiche Zugangsdaten wie beim Empfang')}
            checked={draft.sameLogin}
            onChange={(sameLogin) =>
              onChange({ ...draft, sameLogin, ...(sameLogin ? { smtp: { ...draft.smtp, user: draft.imap.user }, smtpPassword: '' } : {}) })
            }
          />
        )}
        {(kind === 'imap' || !draft.sameLogin) && (
          <Field
            label={t('Benutzer')}
            error={error('user')}
            hint={kind === 'imap' ? undefined : t('Leer lassen, wenn der Server keine Anmeldung verlangt.')}
          >
            <Input
              mono
              value={server.user}
              onChange={(event) => set({ user: event.target.value })}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
            />
          </Field>
        )}
        {kind === 'smtp' && !draft.sameLogin && (
          <Field
            label={t('Passwort für den Versand')}
            error={error('password')}
            hint={keepsPassword ? t('Leer lassen, um das gespeicherte zu behalten.') : undefined}
          >
            <PasswordInput
              autoComplete="off"
              value={draft.smtpPassword}
              onChange={(event) => onChange({ ...draft, smtpPassword: event.target.value })}
            />
          </Field>
        )}
      </div>
      <div aria-live="polite" className="empty:hidden">
        {busy ? <p className="text-sm text-dim">{t('Verbindung wird geprüft …')}</p> : result && <Result result={result} />}
      </div>
    </section>
  )
}

interface ConnectionFieldsProps {
  draft: ConnectionDraft
  onChange: (draft: ConnectionDraft) => void
  test: ReturnType<typeof useConnectionTest>
  startOpen: boolean
  keepsPassword?: boolean
}

export function ConnectionFields({ draft, onChange, test, startOpen, keepsPassword }: ConnectionFieldsProps) {
  const [open, setOpen] = useState<Record<Kind, boolean>>({ imap: startOpen, smtp: startOpen })
  const result = test.resultFor(draft)
  const wrong = (kind: Kind) => Object.keys(test.errors).some((key) => key.startsWith(`${kind}.`) && key !== 'imap.password')
  const untrusted = [result?.imap, result?.smtp].some((entry) => entry && !entry.ok && entry.certificate)
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {(['imap', 'smtp'] as const).map((kind) => (
          <ServerBlock
            key={kind}
            kind={kind}
            draft={draft}
            onChange={onChange}
            open={open[kind] || wrong(kind)}
            onToggle={() => setOpen({ ...open, [kind]: !open[kind] })}
            result={result?.[kind] ?? null}
            busy={test.busy}
            errors={test.errors}
            keepsPassword={keepsPassword}
          />
        ))}
      </div>
      {(untrusted || draft.allowSelfSigned) && (
        <div className="rounded-lg border border-amber/30 bg-amber-soft px-4 py-3">
          <CheckField
            label={t('Selbstsigniertes Zertifikat erlauben')}
            hint={t(
              'Solva prüft dann nicht mehr, ob es wirklich dein Server ist. Wähle das nur bei einem Server, den du selbst betreibst.',
            )}
            checked={draft.allowSelfSigned}
            onChange={(allowSelfSigned) => onChange({ ...draft, allowSelfSigned })}
          />
        </div>
      )}
    </div>
  )
}
