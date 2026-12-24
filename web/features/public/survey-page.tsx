import { t } from '#shared/text.ts'
import { useQuery } from '@tanstack/react-query'
import { useParams, useSearch } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Field, Textarea } from '@/components/ui/field.tsx'
import { Notice, Skeleton } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { useTitle } from '@/lib/hooks.ts'
import { PublicFrame } from './shared.tsx'
import { SCORE_LABELS, ScoreChoice, type Score } from './survey-choice.tsx'

interface SurveyInfo {
  workspace: string
  subject: string
  score: Score | null
}

const isScore = (value: unknown): value is Score => value === 'good' || value === 'bad'

function SurveyForm({ info, token, suggested }: { info: SurveyInfo; token: string; suggested: Score | null }) {
  const question = useId()
  const [score, setScore] = useState<Score | null>(suggested ?? info.score)
  const [step, setStep] = useState<'choose' | 'comment' | 'done'>('choose')
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const send = async (next: 'comment' | 'done') => {
    if (!score || busy) return
    setBusy(true)
    setProblem(null)
    try {
      await api.post(`/public/survey/${token}`, { score, ...(comment.trim() ? { comment: comment.trim() } : {}) })
      setStep(next)
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status === 0
          ? t('Keine Verbindung. Prüfen Sie Ihr Netzwerk und versuchen Sie es noch einmal.')
          : errorText(error),
      )
    } finally {
      setBusy(false)
    }
  }
  const failure = problem && (
    <Notice tone="error" className="mt-5">
      {problem}
    </Notice>
  )

  if (step === 'done')
    return (
      <PublicFrame
        title={t('Vielen Dank')}
        description={t('Ihre Rückmeldung ist angekommen. Sie können dieses Fenster schließen.')}
        workspace={info.workspace}
      />
    )
  if (step === 'comment') {
    return (
      <PublicFrame
        title={t('Danke für Ihre Bewertung')}
        description={t('Gespeichert als „{value}“.', { value: SCORE_LABELS[score!] })}
        workspace={info.workspace}
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            void send('done')
          }}
        >
          <Field label={score === 'good' ? t('Was hat Ihnen gefallen?') : t('Was können wir besser machen?')} optional>
            <Textarea autoFocus rows={4} maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} />
          </Field>
          {failure}
          <div className="mt-5 flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!comment.trim()}>
              {t('Kommentar senden')}
            </Button>
            <Button size="lg" variant="ghost" onClick={() => setStep('choose')}>
              {t('Bewertung ändern')}
            </Button>
          </div>
        </form>
      </PublicFrame>
    )
  }
  return (
    <PublicFrame
      title={t('Wie zufrieden sind Sie mit unserer Hilfe?')}
      description={t('Es geht um Ihre Anfrage „{subject}“.', { subject: info.subject })}
      workspace={info.workspace}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void send('comment')
        }}
      >
        <span id={question} className="sr-only">
          {t('Ihre Bewertung')}
        </span>
        <ScoreChoice value={score} onChange={setScore} labelledBy={question} />
        {failure}
        <Button type="submit" variant="primary" size="lg" loading={busy} disabled={!score} className="mt-6 w-full">
          {t('Bewertung abgeben')}
        </Button>
        {info.score && (
          <p className="mt-3 text-center text-xs text-dim">
            {t('Sie haben schon mit „{score}“ bewertet und können das hier ändern.', { score: SCORE_LABELS[info.score] })}
          </p>
        )}
      </form>
    </PublicFrame>
  )
}

export function PublicSurveyPage() {
  const { token } = useParams({ strict: false }) as { token: string }
  const { score } = useSearch({ strict: false }) as { score?: string }
  const { data, error, refetch } = useQuery({
    queryKey: ['public-survey', token],
    queryFn: () => api.get<SurveyInfo>(`/public/survey/${encodeURIComponent(token)}`),
    retry: false,
    staleTime: Infinity,
  })
  useTitle(data ? t('Ihre Bewertung – {workspace}', { workspace: data.workspace }) : t('Ihre Bewertung'))
  if (error) {
    const gone = error instanceof ApiError && error.status === 404
    return (
      <PublicFrame
        title={gone ? t('Dieser Link gilt nicht mehr') : t('Die Seite lädt nicht')}
        description={
          gone
            ? t('Die Anfrage dazu gibt es bei uns nicht mehr. Trotzdem danke, dass Sie sich die Zeit nehmen wollten.')
            : t('Prüfen Sie Ihre Verbindung und versuchen Sie es noch einmal.')
        }
      >
        {!gone && (
          <Button size="lg" onClick={() => void refetch()}>
            {t('Erneut versuchen')}
          </Button>
        )}
      </PublicFrame>
    )
  }
  if (!data) {
    return (
      <PublicFrame title={t('Einen Moment')}>
        <Skeleton className="h-24 w-full" />
      </PublicFrame>
    )
  }
  return <SurveyForm info={data} token={token} suggested={isScore(score) ? score : null} />
}
