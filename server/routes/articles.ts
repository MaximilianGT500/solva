import { z } from 'zod'
import { msg } from '../../shared/text.ts'
import { body, idParam, text } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { audit } from '../services/audit.ts'
import { createArticle, getArticle, listArticles, removeArticle, updateArticle } from '../services/articles.ts'
import { router } from './context.ts'
import { cleanHtml } from './schemas.ts'

export const articles = router()

const shape = { title: text(200), category: z.string().trim().max(80), html: cleanHtml, published: z.boolean() }
const created = z.object({
  ...shape,
  category: shape.category.default(''),
  html: shape.html.default(''),
  published: shape.published.default(false),
})

const changed = () => hub.send({ type: 'refresh', scope: 'articles' })

articles.get('/', (c) => c.json(listArticles()))

articles.get('/:id', (c) => c.json(getArticle(idParam(c))))

articles.post('/', async (c) => {
  const article = createArticle(await body(c, created), c.get('user').id)
  if (article.published) audit(c.get('user').id, msg('Artikel veröffentlicht'), article.title)
  changed()
  return c.json(article)
})

articles.patch('/:id', async (c) => {
  const id = idParam(c)
  const before = getArticle(id)
  const article = updateArticle(id, await body(c, z.object(shape).partial()))
  if (article.published !== before.published) {
    audit(c.get('user').id, article.published ? msg('Artikel veröffentlicht') : msg('Artikel zurückgezogen'), article.title)
  }
  changed()
  return c.json(article)
})

articles.delete('/:id', (c) => {
  const id = idParam(c)
  const { title } = getArticle(id)
  removeArticle(id)
  audit(c.get('user').id, msg('Artikel gelöscht'), title)
  changed()
  return c.json({ ok: true })
})
