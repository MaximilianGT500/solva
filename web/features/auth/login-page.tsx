import { t } from '#shared/text.ts'
import type { AppState } from '#shared/types.ts'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Field, Input, PasswordInput } from '@/components/ui/field.tsx'
import { Notice } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { useAppState } from '@/lib/queries.ts'
import { adoptState, AuthFrame } from './shared.tsx'

type Step = 'login' | 'code' | 'forgot' | 'mailed'

export function LoginPage() {
  const { demo, canReset } = useAppState()
  const { weiter } = useSearch({ strict: false }) as { weiter?: string }
  const navigate = useNavigate()
  const form = useRef<HTMLFormElement>(null)
  const [step, setStep] = useState<Step>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; fields: Record<string, string> } | null>(null)

  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (failure) {
      setError({ text: errorText(failure), fields: failure instanceof ApiError ? failure.fields : {} })
      if (step === 'code') setCode('')
    } finally {
      setBusy(false)
    }
  }

  const enter = async (state: AppState) => {
    adoptState(state)
    await navigate({ to: weiter?.startsWith('/') && !weiter.startsWith('//') ? weiter : '/tickets', replace: true })
  }

  const signIn = () =>
    attempt(async () => {
      const result = await api.post<AppState | { twoFactor: true }>('/auth/login', { email, password, ...(code ? { code } : {}) })
      if ('twoFactor' in result) setStep('code')
      else await enter(result)
    })

  const forgot = () =>
    attempt(async () => {
      await api.post('/auth/forgot', { email })
      setStep('mailed')
    })

  const change = (next: Step) => {
    setError(null)
    setStep(next)
  }

  const problem = error && !Object.keys(error.fields).length && (
    <Notice tone="error" className="mb-5">
      {error.text}
    </Notice>
  )

  if (step === 'mailed') {
    return (
      <AuthFrame
        title={t('Schau in dein Postfach')}
        description={t('Falls es ein Konto mit {email} gibt, ist ein Link zum Zurücksetzen unterwegs. Er gilt eine Stunde.', { email })}
      >
        <Button size="lg" onClick={() => change('login')}>
          {t('Zurück zur Anmeldung')}
        </Button>
      </AuthFrame>
    )
  }

  if (step === 'forgot') {
    return (
      <AuthFrame title={t('Passwort zurücksetzen')} description={t('Du bekommst einen Link per E-Mail.')}>
        {problem}
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void forgot()
          }}
        >
          <Field label={t('E-Mail')} error={error?.fields.email}>
            <Input type="email" autoComplete="username" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="lg" loading={busy}>
              {t('Link anfordern')}
            </Button>
            <Button variant="ghost" size="lg" onClick={() => change('login')}>
              {t('Abbrechen')}
            </Button>
          </div>
        </form>
      </AuthFrame>
    )
  }

  if (step === 'code') {
    return (
      <AuthFrame
        title={t('Bestätigungscode')}
        description={t('Öffne deine Authenticator-App und gib den sechsstelligen Code ein. Ein Wiederherstellungscode geht auch.')}
      >
        {problem}
        <form
          ref={form}
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void signIn()
          }}
        >
          <Field label={t('Code')}>
            <Input
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="font-mono text-lg tracking-[0.2em]"
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="lg" loading={busy} disabled={code.trim().length < 6}>
              {t('Bestätigen')}
            </Button>
            <Button
              variant="ghost"
              size="lg"
              onClick={() => {
                setCode('')
                change('login')
              }}
            >
              {t('Zurück')}
            </Button>
          </div>
        </form>
      </AuthFrame>
    )
  }

  return (
    <AuthFrame
      title={t('Anmelden')}
      description={demo ? t('Du bist in der Demo. Alle Daten sind erfunden, es geht keine echte Mail raus.') : undefined}
    >
      {problem}
      {demo ? (
        <Button
          variant="primary"
          size="lg"
          loading={busy}
          onClick={() => void attempt(async () => enter(await api.post<AppState>('/auth/demo')))}
        >
          {t('Demo öffnen')}
        </Button>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void signIn()
          }}
        >
          <Field label={t('E-Mail')} error={error?.fields.email}>
            <Input type="email" autoComplete="username" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <Field
            label={t('Passwort')}
            error={error?.fields.password}
            aside={
              canReset && (
                <button type="button" className="rounded text-xs text-dim hover:text-fg" onClick={() => change('forgot')}>
                  {t('Passwort vergessen?')}
                </button>
              )
            }
          >
            <PasswordInput autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
          <Button type="submit" variant="primary" size="lg" loading={busy} className="self-start">
            {t('Anmelden')}
          </Button>
        </form>
      )}
    </AuthFrame>
  )
}
