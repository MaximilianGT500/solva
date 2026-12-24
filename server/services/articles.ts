import { t } from '../../shared/text.ts'
import type { Article, ArticleSummary, HelpArticle, HelpHit } from '../../shared/types.ts'
import { db } from '../db/index.ts'
import type { ArticleRow } from '../db/rows.ts'
import { notFound } from '../lib/http.ts'
import { excerpt, htmlToText } from '../mail/html.ts'
import { foldText } from './tickets.ts'

export interface ArticleInput {
  title: string
  category: string
  html: string
  published: boolean
}

type Joined = ArticleRow & { author: string | null }

const SELECT = 'SELECT a.*, u.name AS author FROM articles a LEFT JOIN users u ON u.id = a.user_id'
const FILE_URL = /\/api\/attachments\/([\w-]+)/g
const MOST_HITS = 20

const summary = (row: Joined): ArticleSummary => ({
  id: row.id,
  slug: row.slug,
  title: row.title,
  category: row.category,
  excerpt: excerpt(row.text.split(/\n\s*\n/)[0] ?? ''),
  published: Boolean(row.published),
  views: row.views,
  helpful: row.helpful,
  unhelpful: row.unhelpful,
  author: row.author,
  updatedAt: row.updated_at,
})

const hit = (row: ArticleRow): HelpHit => ({
  slug: row.slug,
  title: row.title,
  category: row.category,
  excerpt: excerpt(row.text.split(/\n\s*\n/)[0] ?? ''),
})

export const listArticles = () => db.all<Joined>(`${SELECT} ORDER BY a.category COLLATE NOCASE, a.title COLLATE NOCASE`).map(summary)

export function getArticle(id: number): Article {
  const row = db.get<Joined>(`${SELECT} WHERE a.id = ?`, id)
  if (!row) throw notFound(t('Der Artikel'))
  return { ...summary(row), html: row.html }
}

const LETTERS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', æ: 'ae', ø: 'o', œ: 'oe' }

export function slugify(title: string) {
  const plain = title
    .toLowerCase()
    .replace(/[äöüßæøœ]/g, (char) => LETTERS[char]!)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
  return [...plain].slice(0, 80).join('').replace(/-+$/, '') || 'artikel'
}

function freeSlug(title: string) {
  const base = slugify(title)
  let slug = base
  for (let next = 2; db.value('SELECT 1 FROM articles WHERE slug = ?', slug); next++) slug = `${base}-${next}`
  return slug
}

export function createArticle(input: ArticleInput, userId: number): Article {
  const now = Date.now()
  const id = db.insert('articles', {
    ...input,
    slug: freeSlug(input.title),
    text: htmlToText(input.html),
    user_id: userId,
    created_at: now,
    updated_at: now,
  })
  return getArticle(id)
}

export function updateArticle(id: number, patch: Partial<ArticleInput>): Article {
  const known = getArticle(id)
  const moved = patch.title !== undefined && !known.published && known.views === 0 && patch.title !== known.title
  db.update('articles', id, {
    ...patch,
    ...(moved ? { slug: freeSlug(patch.title!) } : {}),
    ...(patch.html === undefined ? {} : { text: htmlToText(patch.html) }),
    updated_at: Date.now(),
  })
  return getArticle(id)
}

export function removeArticle(id: number) {
  if (!db.run('DELETE FROM articles WHERE id = ?', id).changes) throw notFound(t('Der Artikel'))
}

const published = () =>
  db.all<ArticleRow>('SELECT * FROM articles WHERE published = 1 ORDER BY category COLLATE NOCASE, title COLLATE NOCASE')

export const helpArticles = () => published().map(hit)

function rank(row: ArticleRow, words: string[]) {
  const title = foldText(`${row.title} ${row.category}`)
  const text = foldText(row.text)
  return words.reduce((sum, word) => sum + (title.includes(word) ? 3 : text.includes(word) ? 1 : 0), 0)
}

export function searchHelp(query: string, most = MOST_HITS): HelpHit[] {
  const words = [...new Set(foldText(query).match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, 12)
  if (!words.length) return []
  const ranked = published().map((row) => ({ row, score: rank(row, words) }))
  const best = Math.max(0, ...ranked.map(({ score }) => score))
  return ranked
    .filter(({ score }) => score >= Math.max(1, words.length / 2, best / 2))
    .sort((left, right) => right.score - left.score || right.row.helpful - left.row.helpful)
    .slice(0, most)
    .map(({ row }) => hit(row))
}

export function readHelp(slug: string, count: boolean): HelpArticle {
  const row = db.get<ArticleRow>('SELECT * FROM articles WHERE slug = ? AND published = 1', slug)
  if (!row) throw notFound(t('Der Artikel'))
  if (count) db.run('UPDATE articles SET views = views + 1 WHERE id = ?', row.id)
  return {
    slug: row.slug,
    title: row.title,
    category: row.category,
    html: row.html.replace(FILE_URL, '/api/public/files/$1'),
    updatedAt: row.updated_at,
    related: published()
      .filter((other) => other.id !== row.id && other.category === row.category)
      .slice(0, 5)
      .map(hit),
  }
}

export function voteHelp(slug: string, helpful: boolean) {
  const { changes } = db.run(
    `UPDATE articles SET ${helpful ? 'helpful = helpful + 1' : 'unhelpful = unhelpful + 1'} WHERE slug = ? AND published = 1`,
    slug,
  )
  if (!changes) throw notFound(t('Der Artikel'))
}

export const isPublicFile = (id: string) =>
  db.value<number>('SELECT EXISTS (SELECT 1 FROM articles WHERE published = 1 AND instr(html, ?))', `/api/attachments/${id}`) === 1
