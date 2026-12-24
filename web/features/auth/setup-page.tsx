import { t } from '#shared/text.ts'
import type { AppState } from '#shared/types.ts'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Field, Input, PasswordInput } from '@/components/ui/field.tsx'
import { Notice } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { adoptState, AuthFrame } from './shared.tsx'

export function SetupPage() {
  const navigate = useNavigate()
  const [values, setValues] = useState({ workspace: '', name: '', email: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; fields: Record<string, string> } | null>(null)
  const bind = (key: keyof typeof values) => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => setValues({ ...values, [key]: event.target.value }),
  })
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      adoptState(await api.post<AppState>('/auth/setup', values))
      await navigate({ to: '/einstellungen/postfaecher/neu', search: { start: '1' }, replace: true })
    } catch (failure) {
      setError({ text: errorText(failure), fields: failure instanceof ApiError ? failure.fields : {} })
      setBusy(false)
    }
  }
  return (
    <AuthFrame title={t('Einrichten')} description={t('Leg den Arbeitsbereich und dein Konto an. Danach verbindest du dein Postfach.')}>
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
        <Field
          label={t('Name des Arbeitsbereichs')}
          hint={t('Meist der Name deiner Firma oder deines Projekts.')}
          error={error?.fields.workspace}
        >
          <Input autoFocus autoComplete="organization" placeholder={t('Mein Support')} {...bind('workspace')} />
        </Field>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label={t('Dein Name')} error={error?.fields.name}>
            <Input autoComplete="name" placeholder={t('Emily Hartmann')} {...bind('name')} />
          </Field>
          <Field label={t('E-Mail')} error={error?.fields.email}>
            <Input type="email" autoComplete="username" placeholder="emily@example.com" {...bind('email')} />
          </Field>
        </div>
        <Field label={t('Passwort')} hint={t('Mindestens 10 Zeichen.')} error={error?.fields.password}>
          <PasswordInput autoComplete="new-password" {...bind('password')} />
        </Field>
        <Button type="submit" variant="primary" size="lg" loading={busy} className="justify-self-start">
          {t('Weiter zum Postfach')}
        </Button>
      </form>
    </AuthFrame>
  )
}
