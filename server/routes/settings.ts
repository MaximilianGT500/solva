import { languageIds, msg, t } from '../../shared/text.ts'
import { z } from 'zod'
import { body, HttpError } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { audit } from '../services/audit.ts'
import { getSettings, saveSettings } from '../services/settings.ts'
import { refreshAll } from '../services/users.ts'
import { admins, router } from './context.ts'
import { cleanHtml, id, requireKnown } from './schemas.ts'

export const settings = router()

const origin = z
  .string()
  .trim()
  .max(200)
  .transform((value, context) => {
    if (!value) return ''
    const url = URL.canParse(value) ? new URL(value) : null
    if (url && /^https?:$/.test(url.protocol)) return url.origin
    context.addIssue({ code: 'custom', message: t('Gib die Adresse mit https:// ein, zum Beispiel https://support.example.com.') })
    return z.NEVER
  })

const isTimezone = (value: string) => {
  try {
    return Boolean(new Intl.DateTimeFormat('de', { timeZone: value }))
  } catch {
    return false
  }
}

const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)

const day = z
  .object({ open: z.boolean(), from: clock, to: clock })
  .refine((value) => !value.open || value.from < value.to, { error: msg('Das Ende muss nach dem Beginn liegen.'), path: ['to'] })

const line = (max: number) => z.string().trim().min(1).max(max)

const schema = z
  .object({
    workspace: line(80),
    language: z.enum(languageIds),
    publicUrl: origin,
    subjectToken: z.boolean(),
    quoteHistory: z.boolean(),
    senderName: z.enum(['mailbox', 'agent', 'both']),
    hours: z
      .object({
        enabled: z.boolean(),
        timezone: z.string().refine(isTimezone, msg('Diese Zeitzone gibt es nicht.')),
        days: z.array(day).length(7),
        holidays: z.array(z.iso.date()).max(400),
      })
      .partial(),
    survey: z.object({ enabled: z.boolean(), delayHours: z.number().min(0).max(720), subject: line(200), html: cleanHtml }).partial(),
    form: z
      .object({
        enabled: z.boolean(),
        mailboxId: id.nullable(),
        title: line(120),
        intro: z.string().trim().max(1000),
        success: line(1000),
      })
      .partial(),
    help: z.object({ enabled: z.boolean(), title: line(120), intro: z.string().trim().max(1000) }).partial(),
    retention: z.object({ enabled: z.boolean(), months: z.number().int().min(1).max(240) }).partial(),
  })
  .partial()

const AREAS: Record<string, string> = {
  workspace: msg('Name'),
  language: msg('Sprache für Kunden'),
  publicUrl: msg('Öffentliche Adresse'),
  subjectToken: msg('Ticketnummer im Betreff'),
  quoteHistory: msg('Verlauf zitieren'),
  senderName: msg('Absendername'),
  hours: msg('Geschäftszeiten'),
  survey: msg('Zufriedenheit'),
  form: msg('Kontaktformular'),
  help: msg('Hilfecenter'),
  retention: msg('Aufbewahrung'),
}

settings.patch('/', admins, async (c) => {
  const patch = await body(c, schema)
  requireKnown('mailboxes', [patch.form?.mailboxId], 'form.mailboxId')
  const current = getSettings()
  const form = { ...current.form, ...patch.form }
  if (patch.form && form.enabled && form.mailboxId === null) {
    const message = t('Wähle ein Postfach, über das die Antworten verschickt werden.')
    throw new HttpError(422, message, { 'form.mailboxId': message })
  }
  const saved = saveSettings({
    ...patch,
    hours: patch.hours && { ...current.hours, ...patch.hours },
    survey: patch.survey && { ...current.survey, ...patch.survey },
    form: patch.form && form,
    help: patch.help && { ...current.help, ...patch.help },
    retention: patch.retention && { ...current.retention, ...patch.retention },
  })
  const areas = Object.keys(patch).map((key) => t(AREAS[key] ?? key))
  if (areas.length) audit(c.get('user').id, msg('Einstellungen geändert'), areas.join(', '))
  if (patch.workspace) hub.send({ type: 'refresh', scope: 'state' })
  refreshAll()
  return c.json(saved)
})
