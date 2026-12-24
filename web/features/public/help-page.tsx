import { t } from '#shared/text.ts'
import type { HelpArticle, HelpHit, HelpInfo } from '#shared/types.ts'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { LogoMark } from '@/components/logo.tsx'
import { Button, buttonClass } from '@/components/ui/button.tsx'
import { SearchInput } from '@/components/ui/field.tsx'
import { Skeleton } from '@/components/ui/misc.tsx'
import { groupArticles } from '@/features/articles/articles-page.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { date } from '@/lib/format.ts'
import { useDebounced, useTitle } from '@/lib/hooks.ts'

const helpQuery = { queryKey: ['public-help'], queryFn: () => api.get<HelpInfo>('/public/help') }

function Frame({ info, children }: { info: HelpInfo | undefined; children: ReactNode }) {
  return (
    <div className="scroll-area flex h-full flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center gap-3 px-4 sm:px-6">
          <Link to="/hilfe" search={{}} className="flex min-w-0 items-center gap-2.5 rounded font-semibold tracking-tight">
            <LogoMark className="size-5.5 shrink-0" />
            <span className="truncate">{info?.workspace}</span>
          </Link>
          {info?.form && (
            <a href="/kontakt" className={buttonClass({ size: 'sm' }) + ' ml-auto'}>
              {t('Kontakt')}
            </a>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pt-10 pb-20 sm:px-6 sm:pt-14">{children}</main>
    </div>
  )
}

const Message = ({ title, body }: { title: string; body?: string }) => (
  <>
    <h1 className="text-2xl font-semibold">{title}</h1>
    {body && <p className="mt-2 text-base text-dim">{body}</p>}
  </>
)

const Contact = ({ info }: { info: HelpInfo }) =>
  info.form && (
    <p className="mt-12 border-t pt-6 text-base text-dim">
      {t('Nicht gefunden, was Sie suchen?')}{' '}
      <a href="/kontakt" className="text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg">
        {t('Schreiben Sie uns')}
      </a>
    </p>
  )

const Hits = ({ articles, category }: { articles: HelpHit[]; category?: boolean }) => (
  <ul>
    {articles.map((article) => (
      <li key={article.slug} className="border-b">
        <Link
          to="/hilfe/$slug"
          params={{ slug: article.slug }}
          className="group -mx-3 flex items-center gap-4 rounded-md px-3 py-3.5 hover:bg-hover"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-base font-medium">{article.title}</span>
            <span className="mt-0.5 line-clamp-1 text-sm text-dim">
              {category && article.category ? `${article.category}: ` : ''}
              {article.excerpt}
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-faint group-hover:text-fg" />
        </Link>
      </li>
    ))}
  </ul>
)

export function PublicHelpPage() {
  const search = useSearch({ from: '/hilfe' })
  const navigate = useNavigate()
  const { data: info, error, refetch } = useQuery(helpQuery)
  const [text, setText] = useState(search.q ?? '')
  const term = useDebounced(text.trim(), 200)
  const searching = term.length > 2
  const { data: hits } = useQuery({
    queryKey: ['public-help', term],
    queryFn: ({ signal }) => api.get<HelpHit[]>('/public/help/search', { q: term }, signal),
    enabled: searching && Boolean(info?.enabled),
    placeholderData: (previous) => previous,
  })
  useEffect(() => {
    if (term !== (search.q ?? '')) void navigate({ to: '/hilfe', search: term ? { q: term } : {}, replace: true })
  }, [term])
  useTitle(info ? `${info.title} – ${info.workspace}` : t('Hilfecenter'))
  if (error) {
    return (
      <Frame info={info}>
        <Message title={t('Die Seite lädt nicht')} body={errorText(error)} />
        <Button size="lg" className="mt-6" onClick={() => void refetch()}>
          {t('Erneut versuchen')}
        </Button>
      </Frame>
    )
  }
  if (!info) {
    return (
      <Frame info={info}>
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-8 h-10 w-full" />
      </Frame>
    )
  }
  if (!info.enabled) {
    return (
      <Frame info={info}>
        <Message title={t('Das Hilfecenter ist zurzeit nicht erreichbar')} />
        <Contact info={info} />
      </Frame>
    )
  }
  return (
    <Frame info={info}>
      <h1 className="text-3xl font-semibold tracking-tight text-balance">{info.title}</h1>
      {info.intro && <p className="mt-3 text-lg text-pretty whitespace-pre-line text-dim">{info.intro}</p>}
      {info.articles.length > 0 && (
        <SearchInput
          size="md"
          className="mt-8"
          value={text}
          onChange={setText}
          placeholder={t('Wonach suchen Sie?')}
          aria-label={t('Hilfecenter durchsuchen')}
        />
      )}
      {searching ? (
        <section aria-live="polite" className="mt-8">
          <h2 className="border-b pb-3 text-sm text-dim">
            {!hits ? t('Einen Moment') : hits.length ? t('Passende Artikel') : t('Dazu gibt es noch keinen Artikel.')}
          </h2>
          {hits && <Hits articles={hits} category />}
        </section>
      ) : info.articles.length ? (
        groupArticles(info.articles).map(([category, articles], _index, all) => (
          <section key={category} className="mt-10">
            <h2 className="border-b pb-3 text-lg font-semibold tracking-tight">
              {category || (all.length > 1 ? t('Weitere Artikel') : t('Alle Artikel'))}
            </h2>
            <Hits articles={articles} />
          </section>
        ))
      ) : (
        <p className="mt-8 border-t pt-6 text-base text-dim">{t('Hier erscheinen bald die ersten Artikel.')}</p>
      )}
      <Contact info={info} />
    </Frame>
  )
}

function Vote({ slug }: { slug: string }) {
  const [voted, setVoted] = useState<boolean | null>(null)
  const [problem, setProblem] = useState('')
  const vote = async (helpful: boolean) => {
    setProblem('')
    try {
      await api.post(`/public/help/articles/${encodeURIComponent(slug)}/vote`, { helpful })
      setVoted(helpful)
    } catch (error) {
      setProblem(errorText(error))
    }
  }
  return (
    <div className="mt-12 flex min-h-10 flex-wrap items-center gap-3 border-t pt-6">
      {voted === null ? (
        <>
          <p className="mr-1 text-base">{t('Hat Ihnen das geholfen?')}</p>
          <Button icon={<ThumbsUp />} onClick={() => void vote(true)}>
            {t('Ja')}
          </Button>
          <Button icon={<ThumbsDown />} onClick={() => void vote(false)}>
            {t('Nein')}
          </Button>
          {problem && <p className="w-full text-sm text-red">{problem}</p>}
        </>
      ) : (
        <p role="status" className="text-base text-dim">
          {voted ? t('Schön, danke für die Rückmeldung.') : t('Danke. Wir sehen uns den Artikel noch einmal an.')}
        </p>
      )}
    </div>
  )
}

export function PublicArticlePage() {
  const { slug } = useParams({ from: '/hilfe/$slug' })
  const { data: info } = useQuery(helpQuery)
  const {
    data: article,
    error,
    refetch,
  } = useQuery({
    queryKey: ['public-article', slug],
    queryFn: () => api.get<HelpArticle>(`/public/help/articles/${encodeURIComponent(slug)}`),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
  useTitle(article ? `${article.title} – ${info?.workspace ?? ''}` : t('Hilfecenter'))
  const gone = error instanceof ApiError && error.status === 404
  return (
    <Frame info={info}>
      <Link
        to="/hilfe"
        search={{}}
        className="mb-5 -ml-1 inline-flex items-center gap-1 rounded text-sm text-dim hover:text-fg touch:min-h-10"
      >
        <ChevronLeft className="size-4" />
        {info?.title ?? t('Hilfecenter')}
      </Link>
      {error ? (
        <>
          <Message
            title={gone ? t('Diesen Artikel gibt es nicht mehr') : t('Die Seite lädt nicht')}
            {...(gone ? {} : { body: errorText(error) })}
          />
          {!gone && (
            <Button size="lg" className="mt-6" onClick={() => void refetch()}>
              {t('Erneut versuchen')}
            </Button>
          )}
        </>
      ) : !article ? (
        <>
          <Skeleton className="h-9 w-80 max-w-full" />
          <Skeleton className="mt-8 h-64 w-full" />
        </>
      ) : (
        <article key={article.slug}>
          <h1 className="text-3xl font-semibold tracking-tight text-balance">{article.title}</h1>
          <p className="mt-2 text-sm text-faint">{t('Zuletzt geändert am {date}', { date: date(article.updatedAt) })}</p>
          <div className="prose-mail mt-8 text-lg" dangerouslySetInnerHTML={{ __html: article.html }} />
          <Vote slug={article.slug} />
          {article.related.length > 0 && (
            <section className="mt-10">
              <h2 className="border-b pb-3 text-lg font-semibold tracking-tight">
                {t('Mehr zu {category}', { category: article.category || t('diesem Thema') })}
              </h2>
              <Hits articles={article.related} />
            </section>
          )}
        </article>
      )}
      {info && <Contact info={info} />}
    </Frame>
  )
}
