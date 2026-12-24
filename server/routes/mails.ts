import { t } from '../../shared/text.ts'
import { escapeHtml } from '../mail/html.ts'
import { sendSystemMail } from '../mail/outbox.ts'
import { getSettings } from '../services/settings.ts'

interface Recipient {
  name: string
  email: string
}

async function send(to: Recipient, subject: string, paragraphs: string[], button: { label: string; link: string }) {
  const html = [
    `<p>${escapeHtml(t('Hallo {name},', { name: to.name }))}</p>`,
    ...paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`),
    `<p><a href="${escapeHtml(button.link)}">${escapeHtml(button.label)}</a></p>`,
  ].join('')
  try {
    return await sendSystemMail({ to: { name: to.name, email: to.email }, subject, html })
  } catch (error) {
    console.error('Systemmail nicht verschickt:', (error as Error).message)
    return false
  }
}

export function mailInvitation(to: Recipient, link: string, from: string) {
  const { workspace } = getSettings()
  return send(
    to,
    t('Einladung zu {workspace}', { workspace }),
    [
      t('{from} hat dich ins Team von {workspace} eingeladen.', { from, workspace }),
      t('Leg über den Link dein Passwort fest. Er gilt sieben Tage.'),
    ],
    { label: t('Einladung annehmen'), link },
  )
}

export function mailReset(to: Recipient, link: string) {
  const { workspace } = getSettings()
  return send(
    to,
    t('Neues Passwort für {workspace}', { workspace }),
    [
      t('jemand möchte dein Passwort bei {workspace} zurücksetzen. Der Link gilt eine Stunde.', { workspace }),
      t('Warst du das nicht, kannst du diese Mail löschen. Dein Passwort bleibt dann, wie es ist.'),
    ],
    { label: t('Neues Passwort festlegen'), link },
  )
}
