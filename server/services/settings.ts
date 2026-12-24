import { APP_NAME } from '../../shared/domain.ts'
import { DEFAULT_HOURS } from '../../shared/hours.ts'
import { isLanguage, t, useLanguage } from '../../shared/text.ts'
import type { WorkspaceSettings } from '../../shared/types.ts'
import { config } from '../config.ts'
import { db, parseJson } from '../db/index.ts'
import { currentLanguage, speak } from '../lib/language.ts'

const defaults = (): WorkspaceSettings => ({
  language: config.language,
  workspace: APP_NAME,
  publicUrl: '',
  subjectToken: true,
  quoteHistory: true,
  senderName: 'both',
  hours: DEFAULT_HOURS,
  survey: {
    enabled: false,
    delayHours: 24,
    subject: t('Wie zufrieden sind Sie mit unserer Hilfe?'),
    html: t(
      '<p>Guten Tag {{kunde.name}},</p><p>Ihre Anfrage „{{ticket.betreff}}“ ist abgeschlossen. Wie zufrieden sind Sie mit unserer Hilfe?</p>',
    ),
  },
  form: {
    enabled: false,
    mailboxId: null,
    title: t('Kontakt'),
    intro: t('Schreiben Sie uns. Wir antworten per E-Mail.'),
    success: t('Danke für Ihre Nachricht. Wir melden uns so schnell wie möglich.'),
  },
  help: { enabled: false, title: t('Hilfecenter'), intro: t('Hier finden Sie Antworten auf häufige Fragen.') },
  retention: { enabled: false, months: 24 },
})

export const hasFixedUrl = config.publicUrl !== ''

let cached: WorkspaceSettings | null = null

export function getSettings(): WorkspaceSettings {
  if (cached) return cached
  const stored: Record<string, unknown> = {}
  for (const row of db.all<{ key: string; value: string }>('SELECT key, value FROM settings')) {
    stored[row.key] = parseJson<unknown>(row.value, undefined)
  }
  const language = isLanguage(stored.language) ? stored.language : config.language
  const standard = speak(language, defaults)
  const merged = { ...standard } as Record<string, unknown>
  for (const [key, fallback] of Object.entries(standard)) {
    const value = stored[key]
    if (value === undefined) continue
    merged[key] = typeof fallback === 'object' && !Array.isArray(fallback) ? { ...fallback, ...(value as object) } : value
  }
  if (hasFixedUrl) merged.publicUrl = config.publicUrl
  cached = merged as unknown as WorkspaceSettings
  return cached
}

export function saveSettings(patch: Partial<WorkspaceSettings>) {
  const current = getSettings() as unknown as Record<string, unknown>
  db.tx(() => {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || !(key in current)) continue
      const next = typeof value === 'object' && !Array.isArray(value) ? { ...(current[key] as object), ...value } : value
      db.run(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        key,
        JSON.stringify(next),
      )
    }
  })
  cached = null
  return getSettings()
}

export function getInternal(key: string) {
  return db.value<string>('SELECT value FROM settings WHERE key = ?', `internal:${key}`)
}

export function setInternal(key: string, value: string) {
  db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', `internal:${key}`, value)
}

useLanguage(() => currentLanguage() ?? (db.ready ? getSettings().language : config.language))

export const inHouseLanguage = <T>(work: () => T) => speak(getSettings().language, work)

export const forgetSettings = () => {
  cached = null
}

export const publicUrl = () => getSettings().publicUrl.replace(/\/+$/, '')

export function senderName(mailbox: string, agent: string | undefined) {
  const { senderName: mode } = getSettings()
  if (!agent || mode === 'mailbox') return mailbox
  return mode === 'agent' || agent === mailbox ? agent : `${agent} (${mailbox})`
}
