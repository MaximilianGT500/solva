import { count, t } from '#shared/text.ts'
import type { Article } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from '@tanstack/react-router'
import { ExternalLink, Trash2 } from 'lucide-react'
import { RichEditor } from '@/components/editor/rich-editor.tsx'
import { Page } from '@/components/shell/page.tsx'
import { Button, buttonClass } from '@/components/ui/button.tsx'
import { SwitchRow } from '@/components/ui/controls.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { LoadError, Notice, Skeleton } from '@/components/ui/misc.tsx'
import { useForm } from '@/features/settings/save.tsx'
import { CopyLine, isBlank, useAction, usePublicUrl, useUnsaved } from '@/features/settings/tool-shared.tsx'
import { api } from '@/lib/api.ts'
import { fullDate } from '@/lib/format.ts'
import { articlesQuery, useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'

const back = { to: '/artikel', label: t('Hilfecenter') } as const
const blank = { title: '', category: '', html: '', published: false }

function Editor({ article }: { article: Article | null }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const act = useAction([articlesQuery.queryKey])
  const { settings } = useBootstrap()
  const { address } = usePublicUrl()
  const { data: all = [] } = useQuery(articlesQuery)
  const form = useForm(
    article ? { title: article.title, category: article.category, html: article.html, published: article.published } : blank,
    async (values) => {
      const body = { ...values, title: values.title.trim(), category: values.category.trim() }
      const saved = await (article ? api.patch<Article>(`/articles/${article.id}`, body) : api.post<Article>('/articles', body))
      client.setQueryData(['article', saved.id], saved)
      await client.invalidateQueries({ queryKey: articlesQuery.queryKey })
      if (!article) {
        free()
        await navigate({ to: '/artikel/$id', params: { id: String(saved.id) }, replace: true })
      }
    },
    t('Artikel gespeichert'),
  )
  const free = useUnsaved(form.dirty)
  const { values, set, errors } = form
  const categories = [...new Set(all.map((entry) => entry.category).filter(Boolean))]
  const complete = values.title.trim() !== '' && (!values.published || !isBlank(values.html))
  const link = article && `/hilfe/${article.slug}`
  const submit = () => {
    if (complete && !form.busy) void form.submit()
  }
  const remove = async () => {
    if (!article) return
    const sure = await confirm({
      title: t('„{title}“ löschen?', { title: article.title }),
      body: article.published ? t('Links auf diesen Artikel führen danach ins Leere.') : t('Das lässt sich nicht rückgängig machen.'),
      action: t('Löschen'),
      danger: true,
    })
    if (!sure || !(await act(() => api.delete(`/articles/${article.id}`), t('Artikel gelöscht')))) return
    free()
    await navigate({ to: '/artikel' })
  }
  return (
    <Page
      back={back}
      title={article ? article.title : t('Neuer Artikel')}
      actions={
        <>
          {article?.published && settings.help.enabled && (
            <a href={link!} target="_blank" rel="noreferrer" className={buttonClass()}>
              <ExternalLink />
              {t('Ansehen')}
            </a>
          )}
          <Button variant="primary" loading={form.busy} disabled={!complete || !form.dirty} onClick={submit}>
            {t('Speichern')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="grid grid-cols-1 content-start gap-5">
          <Field label={t('Titel')} error={errors.title}>
            <Input
              value={values.title}
              maxLength={200}
              autoFocus={!article}
              autoComplete="off"
              placeholder={t('Zum Beispiel: Wie ändere ich meine Adresse?')}
              onChange={(event) => set({ title: event.target.value })}
            />
          </Field>
          <Field label={t('Text')} error={errors.html}>
            <RichEditor
              label={t('Text')}
              placeholder={t('Erklär es Schritt für Schritt. Bilder fügst du einfach ein.')}
              minHeight={360}
              value={values.html}
              onChange={(html) => set({ html })}
              onSubmit={submit}
            />
          </Field>
        </div>
        <aside className="grid content-start gap-5">
          <SwitchRow
            className="border-y"
            label={t('Veröffentlicht')}
            hint={values.published ? t('Alle können den Artikel lesen.') : t('Nur dein Team sieht diesen Entwurf.')}
            checked={values.published}
            onChange={(published) => set({ published })}
          />
          {values.published && isBlank(values.html) && <Notice tone="warning">{t('Schreib zuerst einen Text.')}</Notice>}
          <Field label={t('Kategorie')} optional hint={t('Artikel mit gleicher Kategorie stehen zusammen.')}>
            <Input
              value={values.category}
              maxLength={80}
              list="article-categories"
              autoComplete="off"
              onChange={(event) => set({ category: event.target.value })}
            />
          </Field>
          <datalist id="article-categories">
            {categories.map((category) => (
              <option key={category} value={category} />
            ))}
          </datalist>
          {article && (
            <>
              {article.published && <CopyLine text={`${address}${link}`} shown={link!} label={t('Link kopieren')} />}
              <dl className="grid gap-1.5 text-sm text-dim">
                <div>{count(article.views, 'Aufruf', 'Aufrufe')}</div>
                <div>{t('{yes} fanden ihn hilfreich, {no} nicht', { yes: article.helpful, no: article.unhelpful })}</div>
                <div>{t('Geändert am {date}', { date: fullDate(article.updatedAt) })}</div>
              </dl>
              <div>
                <Button variant="quiet" icon={<Trash2 />} className="-ml-3" onClick={() => void remove()}>
                  {t('Artikel löschen')}
                </Button>
              </div>
            </>
          )}
        </aside>
      </div>
    </Page>
  )
}

export function ArticlePage() {
  const { id } = useParams({ from: '/app/artikel/$id' })
  const fresh = id === 'neu'
  const { data, error, refetch } = useQuery({
    queryKey: ['article', Number(id)],
    queryFn: () => api.get<Article>(`/articles/${id}`),
    enabled: !fresh,
    refetchOnWindowFocus: false,
  })
  usePageTitle(fresh ? t('Neuer Artikel') : (data?.title ?? t('Artikel')))
  if (fresh) return <Editor key="new" article={null} />
  if (data) return <Editor key={data.id} article={data} />
  return (
    <Page back={back} title={t('Artikel')}>
      {error ? <LoadError error={error} retry={() => void refetch()} /> : <Skeleton className="h-96 w-full" />}
    </Page>
  )
}
