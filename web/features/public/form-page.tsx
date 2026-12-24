import { t } from '#shared/text.ts'
import type { HelpHit } from '#shared/types.ts'
import { useQuery } from '@tanstack/react-query'
import { BookOpen } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Notice, Skeleton } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { useDebounced, useTitle } from '@/lib/hooks.ts'
import { emptyForm, FormFields, type FormInfo } from './form-fields.tsx'
import { PublicFrame } from './shared.tsx'

function Suggestions({ subject }: { subject: string }) {
  const term = useDebounced(subject.trim(), 400)
  const { data } = useQuery({
    queryKey: ['public-help', term],
    queryFn: ({ signal }) => api.get<HelpHit[]>('/public/help/search', { q: term }, signal),
    enabled: term.length > 3,
    retry: false,
  })
  if (!data?.length) return null
  return (
    <section aria-live="polite" className="-mt-1 rounded-lg border bg-bg px-4 py-3">
      <h2 className="text-sm text-dim">{t('Vielleicht hilft das schon weiter')}</h2>
      <ul className="mt-1">
        {data.slice(0, 3).map((article) => (
          <li key={article.slug}>
            <a
              href={`/hilfe/${article.slug}`}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-8 items-center gap-2 rounded text-sm font-medium hover:underline hover:underline-offset-4 touch:min-h-10"
            >
              <BookOpen aria-hidden="true" className="size-3.5 shrink-0 text-faint" />
              {article.title}
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

function ContactForm({ info }: { info: FormInfo }) {
  const [values, setValues] = useState(emptyForm)
  const [extra, setExtra] = useState<Record<number, string>>({})
  const [files, setFiles] = useState<File[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const trap = useRef<HTMLInputElement>(null)

  const submit = async () => {
    setBusy(true)
    setErrors({})
    setProblem(null)
    const body = new FormData()
    for (const [key, value] of Object.entries(values)) body.append(key, value)
    for (const field of info.fields) body.append(`field_${field.id}`, extra[field.id] ?? '')
    for (const file of files) body.append('file', file, file.name)
    body.append('website', trap.current?.value ?? '')
    try {
      await api.post('/public/form', body)
      setSent(true)
    } catch (error) {
      const fields = error instanceof ApiError ? error.fields : {}
      setErrors(fields)
      if (Object.keys(fields).length)
        requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      else
        setProblem(
          error instanceof ApiError && error.status === 0
            ? t('Keine Verbindung. Prüfen Sie Ihr Netzwerk und versuchen Sie es noch einmal.')
            : errorText(error),
        )
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <PublicFrame title={t('Ihre Nachricht ist da')} description={info.success} workspace={info.workspace}>
        <Button
          size="lg"
          onClick={() => {
            setValues({ ...emptyForm, name: values.name, email: values.email })
            setExtra({})
            setFiles([])
            setSent(false)
          }}
        >
          {t('Weitere Nachricht schreiben')}
        </Button>
      </PublicFrame>
    )
  }
  return (
    <PublicFrame title={info.title} description={info.intro} workspace={info.workspace}>
      <form
        ref={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) void submit()
        }}
      >
        <FormFields
          values={values}
          onChange={setValues}
          errors={errors}
          files={files}
          onFiles={setFiles}
          busy={busy}
          fields={info.fields}
          extra={extra}
          onExtra={setExtra}
          hints={info.help && <Suggestions subject={values.subject} />}
        />
        <label aria-hidden="true" className="absolute -left-[200vw] size-px overflow-hidden">
          {t('Webseite')}
          <input ref={trap} name="website" tabIndex={-1} autoComplete="off" />
        </label>
        {problem && (
          <Notice tone="error" className="mt-5">
            {problem}
          </Notice>
        )}
        <Button type="submit" variant="primary" size="lg" loading={busy} className="mt-6 max-sm:w-full">
          {t('Nachricht senden')}
        </Button>
      </form>
    </PublicFrame>
  )
}

export function PublicFormPage() {
  const { data, error, refetch } = useQuery({ queryKey: ['public-form'], queryFn: () => api.get<FormInfo>('/public/form') })
  useTitle(data ? `${data.title} – ${data.workspace}` : t('Kontakt'))
  if (error) {
    return (
      <PublicFrame title={t('Das Formular lädt nicht')} description={t('Prüfen Sie Ihre Verbindung und versuchen Sie es noch einmal.')}>
        <Button size="lg" onClick={() => void refetch()}>
          {t('Erneut versuchen')}
        </Button>
      </PublicFrame>
    )
  }
  if (!data) {
    return (
      <PublicFrame title={t('Einen Moment')}>
        <Skeleton className="h-10 w-full" />
      </PublicFrame>
    )
  }
  if (!data.enabled)
    return (
      <PublicFrame
        title={t('Das Formular ist zurzeit nicht erreichbar')}
        description={t('Schreiben Sie uns bitte per E-Mail.')}
        workspace={data.workspace}
      />
    )
  return <ContactForm info={data} />
}
