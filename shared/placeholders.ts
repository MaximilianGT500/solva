import { translated } from './text.ts'

export const PLACEHOLDERS = translated(
  [
    { id: 'kunde.vorname', key: 'kunde.vorname', label: 'Vorname des Kunden', example: 'Mia' },
    { id: 'kunde.name', key: 'kunde.name', label: 'Voller Name des Kunden', example: 'Mia Sommer' },
    { id: 'kunde.email', key: 'kunde.email', label: 'E-Mail des Kunden', example: 'mia@example.com' },
    { id: 'ticket.nummer', key: 'ticket.nummer', label: 'Ticketnummer', example: '#1042' },
    { id: 'ticket.betreff', key: 'ticket.betreff', label: 'Betreff', example: 'Frage zur Rechnung' },
    { id: 'agent.vorname', key: 'agent.vorname', label: 'Dein Vorname', example: 'Emily' },
    { id: 'agent.name', key: 'agent.name', label: 'Dein voller Name', example: 'Emily Hartmann' },
    { id: 'postfach.name', key: 'postfach.name', label: 'Name des Postfachs', example: 'Support' },
    { id: 'postfach.email', key: 'postfach.email', label: 'Adresse des Postfachs', example: 'support@example.com' },
  ] as const,
  'key',
  'label',
  'example',
)

type PlaceholderKey = (typeof PLACEHOLDERS)[number]['id']
export type PlaceholderValues = Partial<Record<PlaceholderKey, string>>

const ENGLISH: Record<string, PlaceholderKey> = {
  'customer.first_name': 'kunde.vorname',
  'customer.name': 'kunde.name',
  'customer.email': 'kunde.email',
  'ticket.number': 'ticket.nummer',
  'ticket.subject': 'ticket.betreff',
  'agent.first_name': 'agent.vorname',
  'mailbox.name': 'postfach.name',
  'mailbox.email': 'postfach.email',
}

const nameOf = (key: string) => ENGLISH[key.toLowerCase()] ?? (key.toLowerCase() as PlaceholderKey)
export const isPlaceholder = (key: string) => PLACEHOLDERS.some((entry) => entry.id === nameOf(key))

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

export function fillPlaceholders(template: string, values: PlaceholderValues, html = true) {
  return template.replace(/\{\{\s*([a-zäöüß._]+)\s*\}\}/gi, (match, key: string) => {
    const value = values[nameOf(key)]
    if (value === undefined) return match
    return html ? escapeHtml(value) : value
  })
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ''
