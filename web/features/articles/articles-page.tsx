import { count, t } from '#shared/text.ts'
import type { ArticleSummary } from '#shared/types.ts'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { BookOpen, ExternalLink, Plus, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useState } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { Time } from '@/components/status.tsx'
import { buttonClass, Button, ButtonLink } from '@/components/ui/button.tsx'
import { Segmented } from '@/components/ui/controls.tsx'
import { SearchInput } from '@/components/ui/field.tsx'
import { Badge, Empty, LoadError, Notice, Skeleton } from '@/components/ui/misc.tsx'
import { number } from '@/lib/format.ts'
import { articlesQuery, useBootstrap, useIsAdmin } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'

type Scope = 'all' | 'published' | 'draft'

export function groupArticles<T extends { category: string }>(articles: T[]) {
  const groups = new Map<string, T[]>()
  for (const article of articles) groups.set(article.category, [...(groups.get(article.category) ?? []), article])
  return [...groups].sort(([left], [right]) => Number(left === '') - Number(right === ''))
}

const Row = ({ article }: { article: ArticleSummary }) => (
  <li className="relative -mx-2 flex min-h-15 items-center gap-6 rounded-md px-2 py-2.5 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-line hover:bg-hover">
    <div className="min-w-0 flex-1">
      <span className="flex items-center gap-2">
        <Link
          to="/artikel/$id"
          params={{ id: String(article.id) }}
          className="min-w-0 truncate rounded text-sm font-medium before:absolute before:inset-0 before:rounded-md"
        >
          {article.title}
        </Link>
        {!article.published && <Badge tone="amber">{t('Entwurf')}</Badge>}
      </span>
      <span className="mt-0.5 block truncate text-xs text-dim">{article.excerpt || t('Noch ohne Text')}</span>
    </div>
    <span className="w-28 text-right text-sm text-dim tabular-nums max-md:hidden">{count(article.views, 'Aufruf', 'Aufrufe')}</span>
    <span className="flex w-24 items-center justify-end gap-3 text-sm text-dim tabular-nums max-md:hidden [&_svg]:size-3.5">
      <span className="flex items-center gap-1" title={t('Hilfreich')}>
        <ThumbsUp aria-label={t('Hilfreich')} />
        {number(article.helpful)}
      </span>
      <span className="flex items-center gap-1" title={t('Nicht hilfreich')}>
        <ThumbsDown aria-label={t('Nicht hilfreich')} />
        {number(article.unhelpful)}
      </span>
    </span>
    <Time value={article.updatedAt} className="w-16 text-right text-xs text-faint" />
  </li>
)

export function ArticlesPage() {
  usePageTitle(t('Hilfecenter'))
  const { settings } = useBootstrap()
  const isAdmin = useIsAdmin()
  const { data, error, refetch } = useQuery(articlesQuery)
  const [text, setText] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const wanted = text.trim().toLowerCase()
  const shown = (data ?? []).filter(
    (article) =>
      (scope === 'all' || article.published === (scope === 'published')) &&
      `${article.title} ${article.category} ${article.excerpt}`.toLowerCase().includes(wanted),
  )
  return (
    <Page
      title={t('Hilfecenter')}
      description={t('Anleitungen und Antworten, die Kunden selbst finden. Beim Antworten fügst du sie als Link ein.')}
      actions={
        <>
          {settings.help.enabled && (
            <a href="/hilfe" target="_blank" rel="noreferrer" className={buttonClass()}>
              <ExternalLink />
              {t('Ansehen')}
            </a>
          )}
          <ButtonLink to="/artikel/$id" params={{ id: 'neu' }} variant="primary" icon={<Plus />}>
            {t('Artikel schreiben')}
          </ButtonLink>
        </>
      }
    >
      {!settings.help.enabled && (
        <Notice
          className="mb-6"
          action={
            isAdmin && (
              <ButtonLink to="/einstellungen/hilfecenter" size="sm">
                {t('Einschalten')}
              </ButtonLink>
            )
          }
        >
          {t('Das Hilfecenter ist noch ausgeschaltet. Kunden sehen deine Artikel erst danach.')}
        </Notice>
      )}
      {error ? (
        <LoadError error={error} retry={() => void refetch()} />
      ) : !data ? (
        <div className="border-t">
          {[0, 1, 2].map((index) => (
            <div key={index} className="grid gap-2.5 border-b py-4">
              <Skeleton className="h-3.5 w-56" />
              <Skeleton className="h-3 w-96 max-w-full" />
            </div>
          ))}
        </div>
      ) : !data.length ? (
        <Empty
          className="border-t"
          icon={<BookOpen />}
          title={t('Noch keine Artikel')}
          body={t('Fang mit der Frage an, die du am häufigsten beantwortest.')}
          action={
            <ButtonLink to="/artikel/$id" params={{ id: 'neu' }}>
              {t('Artikel schreiben')}
            </ButtonLink>
          }
        />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SearchInput
              value={text}
              onChange={setText}
              placeholder={t('Titel oder Text')}
              aria-label={t('Artikel durchsuchen')}
              className="w-full sm:w-72"
            />
            <Segmented
              label={t('Eingrenzen')}
              value={scope}
              onChange={setScope}
              options={[
                { value: 'all', label: t('Alle') },
                { value: 'published', label: t('Veröffentlicht') },
                { value: 'draft', label: t('Entwürfe') },
              ]}
            />
          </div>
          {shown.length ? (
            groupArticles(shown).map(([category, articles]) => (
              <section key={category} className="mt-7">
                <h2 className="border-b pb-2 text-xs text-faint">{category || t('Ohne Kategorie')}</h2>
                <ul>
                  {articles.map((article) => (
                    <Row key={article.id} article={article} />
                  ))}
                </ul>
              </section>
            ))
          ) : (
            <Empty
              className="border-t"
              icon={<BookOpen />}
              title={t('Nichts gefunden')}
              action={
                <Button
                  onClick={() => {
                    setText('')
                    setScope('all')
                  }}
                >
                  {t('Alle anzeigen')}
                </Button>
              }
            />
          )}
        </>
      )}
    </Page>
  )
}
