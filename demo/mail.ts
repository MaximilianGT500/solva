import { t } from '../shared/text.ts'
import { demoEngine } from '../server/mail/demo.ts'
import { byDomain } from '../server/mail/providers.ts'
import type { ConnectionResult, ConnectionTest, Discovery } from '../shared/types.ts'

const unavailable: ConnectionResult = {
  ok: false,
  title: t('In der Demo nicht möglich'),
  hint: t('Diese Demo läuft nur in deinem Browser. Echte Postfächer verbindest du, sobald Solva auf einem Server läuft.'),
  certificate: false,
  ms: 0,
}

export const engine = demoEngine
export const testConnection = async (): Promise<ConnectionTest> => ({ imap: { ...unavailable, folders: [] }, smtp: unavailable })
export const sendSystemMail = async () => false

export async function discover(address: string): Promise<Discovery> {
  const email = address.trim().toLowerCase()
  const [local = '', domain = ''] = email.split('@')
  const found = byDomain(domain)
  if (!found) return { provider: null, source: 'none', imap: null, smtp: null, hint: null, link: null, blocked: false }
  const { provider, imap, smtp } = found
  return {
    provider: provider.name,
    source: 'provider',
    imap: { ...imap, user: provider.shortUser ? local : email },
    smtp: { ...smtp, user: provider.shortUser === 'both' ? local : email },
    hint: provider.hint,
    link: provider.link,
    blocked: provider.blocked ?? false,
  }
}
