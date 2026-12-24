import { msg, t } from '../shared/text.ts'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { config } from './config.ts'
import { HttpError } from './lib/http.ts'
import { articles } from './routes/articles.ts'
import { attachments } from './routes/attachments.ts'
import { auth } from './routes/auth.ts'
import { contacts } from './routes/contacts.ts'
import { authenticate, inTheirLanguage, members, type AppEnv, type Ctx, type Guard } from './routes/context.ts'
import { fields } from './routes/fields.ts'
import { keys } from './routes/keys.ts'
import { macros } from './routes/macros.ts'
import { mailboxes } from './routes/mailboxes.ts'
import { me } from './routes/me.ts'
import { messages } from './routes/messages.ts'
import { notifications } from './routes/notifications.ts'
import { organizations } from './routes/organizations.ts'
import { open } from './routes/public.ts'
import { reports } from './routes/reports.ts'
import { rules } from './routes/rules.ts'
import { search } from './routes/search.ts'
import { settings } from './routes/settings.ts'
import { sla } from './routes/sla.ts'
import { stream } from './routes/stream.ts'
import { tags } from './routes/tags.ts'
import { team, teams } from './routes/team.ts'
import { tickets } from './routes/tickets.ts'
import { views } from './routes/views.ts'
import { webhooks } from './routes/webhooks.ts'
import { workspace } from './routes/workspace.ts'

const POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ')

const protect: Guard = async (c, next) => {
  await next()
  const { headers } = c.res
  const embeddable = /^\/kontakt\/?$/.test(c.req.path)
  if (!headers.has('content-security-policy')) {
    headers.set('content-security-policy', `${POLICY}; frame-ancestors ${embeddable ? '*' : "'self'"}`)
  }
  headers.set('referrer-policy', 'same-origin')
  headers.set('x-content-type-options', 'nosniff')
  if (c.req.path.startsWith('/api/') && !headers.has('cache-control')) headers.set('cache-control', 'no-store')
}

const MEGABYTE = 1024 * 1024
const tooLarge = () => {
  throw new HttpError(413, t('Das ist zu viel auf einmal. Teile es auf oder verkleinere die Dateien.'))
}
const smallBody = bodyLimit({ maxSize: 8 * MEGABYTE, onError: tooLarge })
const fileBody = bodyLimit({ maxSize: config.maxUpload * 2 + MEGABYTE, onError: tooLarge })
const UPLOADS = new Set(['/api/attachments', '/api/public/form'])

const limitBody: Guard = (c, next) => (UPLOADS.has(c.req.path) ? fileBody : smallBody)(c, next)

const compressed = compress()
const shrink: Guard = (c, next) => (c.req.path === '/api/stream' ? next() : compressed(c, next))

const CONFLICTS: [RegExp, string][] = [
  [/UNIQUE constraint failed/, msg('Diesen Eintrag gibt es schon.')],
  [/FOREIGN KEY constraint failed/, msg('Ein verknüpfter Eintrag wurde inzwischen gelöscht. Lade die Seite neu.')],
]

function report(error: Error, c: Ctx) {
  if (error instanceof HttpError) return c.json({ error: error.message, fields: error.fields }, error.status)
  const conflict = CONFLICTS.find(([pattern]) => pattern.test(error.message))?.[1]
  if (conflict) return c.json({ error: t(conflict) }, 409)
  console.error(`${c.req.method} ${c.req.path.replace(/\/(token|survey)\/.*/, '/$1/…')}`, error)
  return c.json({ error: t('Da ist etwas schiefgelaufen.') }, 500)
}

const missing = (c: Ctx) => c.json({ error: t('Diese Adresse gibt es nicht.') }, 404)

export function createApp() {
  const app = new Hono<AppEnv>()
  app.onError(report)
  app.notFound(missing)
  app.use(shrink, protect)

  const api = new Hono<AppEnv>()
  api.onError(report)
  api.use(inTheirLanguage, limitBody)
  api.route('/public', open)
  api.use(authenticate)
  api.route('/auth', auth)
  api.use(members)
  api.route('/', workspace)
  api.route('/me', me)
  api.route('/tickets', tickets)
  api.route('/messages', messages)
  api.route('/attachments', attachments)
  api.route('/search', search)
  api.route('/contacts', contacts)
  api.route('/organizations', organizations)
  api.route('/macros', macros)
  api.route('/views', views)
  api.route('/tags', tags)
  api.route('/fields', fields)
  api.route('/articles', articles)
  api.route('/rules', rules)
  api.route('/sla', sla)
  api.route('/team', team)
  api.route('/teams', teams)
  api.route('/settings', settings)
  api.route('/webhooks', webhooks)
  api.route('/keys', keys)
  api.route('/mailboxes', mailboxes)
  api.route('/reports', reports)
  api.route('/notifications', notifications)
  api.route('/stream', stream)

  app.route('/api', api)
  app.all('/api/*', missing)
  return app
}
