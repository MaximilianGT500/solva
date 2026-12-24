import { t } from '#shared/text.ts'
import type { AppState } from '#shared/types.ts'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from '@tanstack/react-router'
import { useState } from 'react'
import { Button, ButtonLink } from '@/components/ui/button.tsx'
import { Field, Input, PasswordInput } from '@/components/ui/field.tsx'
import { Notice, Skeleton } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { adoptState, AuthFrame } from './shared.tsx'

interface TokenInfo {
  kind: 'invite' | 'reset'
  name: string
  email: string
  workspace: string
}

export function TokenPage() {
  const { token } = useParams({ strict: false }) as { token: string }
  const navigate = useNavigate()
  const { data, error: gone } = useQuery({
    queryKey: ['token', token],
    queryFn: () => api.get<TokenInfo>(`/auth/token/${token}`),
    retry: false,
    staleTime: Infinity,
  })
  const [name, setName] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; fields: Record<string, string> } | null>(null)

  if (gone) {
    return (
      <AuthFrame
        title={t('Dieser Link gilt nicht mehr')}
        description={t('Er ist abgelaufen oder wurde schon benutzt. Bitte jemanden aus dem Team um einen neuen Link.')}
      >
        <ButtonLink to="/anmelden" size="lg">
          {t('Zur Anmeldung')}
        </ButtonLink>
      </AuthFrame>
    )
  }
  if (!data) {
    return (
      <AuthFrame title={t('Einen Moment')}>
        <Skeleton className="h-10 w-full" />
      </AuthFrame>
    )
  }
  const invite = data.kind === 'invite'
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      adoptState(await api.post<AppState>(`/auth/token/${token}`, { password, ...(invite ? { name: name ?? data.name } : {}) }))
      await navigate({ to: '/tickets', replace: true })
    } catch (failure) {
      setError({ text: errorText(failure), fields: failure instanceof ApiError ? failure.fields : {} })
      setBusy(false)
    }
  }
  return (
    <AuthFrame
      title={invite ? t('Willkommen im Team') : t('Neues Passwort')}
      description={
        invite
          ? t('Leg ein Passwort fest, dann kannst du in {workspace} loslegen.', { workspace: data.workspace })
          : t('Für das Konto {email}.', { email: data.email })
      }
    >
      {error && !Object.keys(error.fields).length && (
        <Notice tone="error" className="mb-5">
          {error.text}
        </Notice>
      )}
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        {invite && (
          <Field label={t('Dein Name')} error={error?.fields.name}>
            <Input autoComplete="name" value={name ?? data.name} onChange={(event) => setName(event.target.value)} />
          </Field>
        )}
        <input type="email" autoComplete="username" value={data.email} readOnly hidden />
        <Field label={t('Passwort')} hint={t('Mindestens 10 Zeichen.')} error={error?.fields.password}>
          <PasswordInput autoFocus autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </Field>
        <Button type="submit" variant="primary" size="lg" loading={busy} className="justify-self-start">
          {invite ? t('Konto aktivieren') : t('Passwort speichern')}
        </Button>
      </form>
    </AuthFrame>
  )
}
