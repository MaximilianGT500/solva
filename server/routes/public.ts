import { msg, t } from '../../shared/text.ts'
import { z } from 'zod'
import { body, check, email, HttpError } from '../lib/http.ts'
import { limit } from '../lib/limit.ts'
import { receiveForm } from '../services/inbound.ts'
import { helpArticles, isPublicFile, readHelp, searchHelp, voteHelp } from '../services/articles.ts'
import { cleanValues, formFields } from '../services/fields.ts'
import { getSettings } from '../services/settings.ts'
import { answerSurvey, surveyByToken } from '../services/survey.ts'
import { readForm, sendAttachment, storeFiles } from './attachments.ts'
import { clientOf, router, type Ctx, type Guard } from './context.ts'

export const open = router()

function slowDown(c: Ctx, what: string, most: number) {
  try {
    limit(`${what}:${clientOf(c).ip}`, most, 60 * 60_000)
  } catch {
    throw new HttpError(429, t('Das waren sehr viele Anfragen. Bitte versuchen Sie es in einer Stunde noch einmal.'))
  }
}

open.get('/survey/:token', (c) => {
  const survey = surveyByToken(c.req.param('token'))
  if (!survey) throw new HttpError(404, t('Diese Umfrage gibt es nicht mehr.'))
  return c.json(survey)
})

open.post('/survey/:token', async (c) => {
  slowDown(c, 'survey', 60)
  const input = await body(c, z.object({ score: z.enum(['good', 'bad']), comment: z.string().trim().max(2000).optional() }))
  const token = c.req.param('token')
  if (!surveyByToken(token)) throw new HttpError(404, t('Diese Umfrage gibt es nicht mehr.'))
  answerSurvey(token, input.score, input.comment)
  return c.json({ ok: true })
})

open.get('/form', (c) => {
  const { form, help, workspace } = getSettings()
  const { enabled, title, intro, success } = form
  return c.json({ enabled, title, intro, success, workspace, fields: enabled ? formFields() : [], help: help.enabled })
})

const required = (message: string, max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => value !== '', message)

const formSchema = z.object({
  name: required(msg('Bitte geben Sie Ihren Namen an.'), 100),
  email: z
    .string()
    .trim()
    .max(254)
    .refine((value) => email.safeParse(value).success, msg('Bitte geben Sie eine gültige E-Mail-Adresse an.'))
    .toLowerCase(),
  subject: required(msg('Bitte geben Sie einen Betreff an.'), 200),
  message: required(msg('Bitte schreiben Sie uns eine Nachricht.'), 20_000),
})

function readFields(read: (id: number) => string) {
  const wanted = formFields()
  const empty = wanted.filter((field) => field.required && !read(field.id).trim())
  if (empty.length) {
    const message = t('Bitte füllen Sie dieses Feld aus.')
    throw new HttpError(422, message, Object.fromEntries(empty.map((field) => [`field_${field.id}`, message])))
  }
  return cleanValues(Object.fromEntries(wanted.map((field) => [field.id, read(field.id)])), wanted)
}

open.post('/form', async (c) => {
  if (!getSettings().form.enabled) throw new HttpError(403, t('Das Kontaktformular ist zurzeit nicht verfügbar.'))
  slowDown(c, 'form', 20)
  const form = await readForm(c)
  const field = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }
  if (field('website')) return c.json({ ok: true })
  const input = check(formSchema, {
    name: field('name'),
    email: field('email'),
    subject: field('subject'),
    message: field('message'),
  })
  const fields = readFields((id) => field(`field_${id}`))
  const files = await storeFiles(form.getAll('file'), null, 5)
  receiveForm({
    name: input.name,
    email: input.email,
    subject: input.subject,
    text: input.message,
    files: files.map((file) => file.id),
    fields,
  })
  return c.json({ ok: true })
})

const helpOnly: Guard = async (_c, next) => {
  if (!getSettings().help.enabled) throw new HttpError(404, t('Das Hilfecenter ist zurzeit nicht verfügbar.'))
  await next()
}

open.get('/help', (c) => {
  const { help, form, workspace } = getSettings()
  return c.json({ ...help, workspace, form: form.enabled, articles: help.enabled ? helpArticles() : [] })
})

open.get('/help/search', helpOnly, (c) => c.json(searchHelp((c.req.query('q') ?? '').slice(0, 200))))

open.get('/help/articles/:slug', helpOnly, (c) => c.json(readHelp(c.req.param('slug'), c.req.query('count') !== '0')))

open.post('/help/articles/:slug/vote', helpOnly, async (c) => {
  slowDown(c, 'help', 60)
  const { helpful } = await body(c, z.object({ helpful: z.boolean() }))
  voteHelp(c.req.param('slug'), helpful)
  return c.json({ ok: true })
})

open.get('/files/:id', helpOnly, (c) => {
  const id = c.req.param('id')
  if (!isPublicFile(id)) throw new HttpError(404, t('Diese Datei gibt es nicht.'))
  return sendAttachment(c, id)
})
