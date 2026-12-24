import { ACTIVE_STATUSES } from '../../shared/domain.ts'
import type { RuleCondition } from '../../shared/rules.ts'
import { t } from '../../shared/text.ts'
import type { OrganizationSummary } from '../../shared/types.ts'
import { db, parseJson, type Input } from '../db/index.ts'
import type { OrganizationRow, RuleRow, SlaRow } from '../db/rows.ts'
import { HttpError, notFound } from '../lib/http.ts'
import { hub } from '../lib/hub.ts'
import { domainOf, likePattern, searchWords } from './contacts.ts'
import { afterCommit, atomic } from './events.ts'

export interface OrganizationInput {
  name?: string
  domains?: string[]
  notes?: string
}

interface SummaryRow extends OrganizationRow {
  contacts: number
  tickets: number
  open: number
}

const FREEMAILERS = new Set([
  'aol.com',
  'aol.de',
  'arcor.de',
  'bluewin.ch',
  'email.de',
  'fastmail.com',
  'freenet.de',
  'gmail.com',
  'gmx.at',
  'gmx.ch',
  'gmx.com',
  'gmx.de',
  'gmx.net',
  'googlemail.com',
  'hotmail.com',
  'hotmail.de',
  'hushmail.com',
  'icloud.com',
  'kabelmail.de',
  'live.com',
  'live.de',
  'mac.com',
  'mail.com',
  'mail.de',
  'mail.ru',
  'mailbox.org',
  'me.com',
  'msn.com',
  'o2online.de',
  'online.de',
  'outlook.com',
  'outlook.de',
  'pm.me',
  'posteo.de',
  'posteo.net',
  'proton.me',
  'protonmail.com',
  't-online.de',
  'tuta.com',
  'tuta.io',
  'tutanota.com',
  'tutanota.de',
  'unitybox.de',
  'vodafone.de',
  'web.de',
  'yahoo.com',
  'yahoo.de',
  'yandex.com',
  'yandex.ru',
  'ymail.com',
  'zoho.com',
])

const DOMAIN = /^[\p{L}\p{N}](?:[\p{L}\p{N}.-]*[\p{L}\p{N}])?\.[\p{L}\p{N}-]{2,}$/u
const COUNTED = 't.merged_into IS NULL AND t.deleted_at IS NULL AND t.spam = 0'
const ACTIVE = ACTIVE_STATUSES.map((status) => `'${status}'`).join(', ')

export const isFreemailer = (domain: string) => FREEMAILERS.has(domain)

const toSummary = (row: SummaryRow): OrganizationSummary => ({
  id: row.id,
  name: row.name,
  domains: parseJson<string[]>(row.domains, []),
  notes: row.notes,
  contacts: row.contacts,
  tickets: row.tickets,
  openTickets: row.open,
  createdAt: row.created_at,
})

const summaries = (where: string, params: Input[]) =>
  db
    .all<SummaryRow>(
      `SELECT o.*, (SELECT COUNT(*) FROM contacts c WHERE c.organization_id = o.id) AS contacts,
         (SELECT COUNT(*) FROM contacts c JOIN tickets t ON t.contact_id = c.id
          WHERE c.organization_id = o.id AND ${COUNTED}) AS tickets,
         (SELECT COUNT(*) FROM contacts c JOIN tickets t ON t.contact_id = c.id
          WHERE c.organization_id = o.id AND ${COUNTED} AND t.status IN (${ACTIVE})) AS open
       FROM organizations o WHERE ${where} ORDER BY o.name, o.id`,
      ...params,
    )
    .map(toSummary)

export const organizationSummary = (id: number): OrganizationSummary | undefined => summaries('o.id = ?', [id])[0]

const announce = () =>
  afterCommit(() => {
    for (const scope of ['organizations', 'organization', 'contacts', 'contact']) hub.send({ type: 'refresh', scope })
  }, 'organizations')

export function listOrganizations(q = ''): OrganizationSummary[] {
  const patterns = searchWords(q).map(likePattern)
  const match = `(o.name LIKE ? ESCAPE '\\' OR o.domains LIKE ? ESCAPE '\\')`
  return summaries(
    ['1', ...patterns.map(() => match)].join(' AND '),
    patterns.flatMap((pattern) => [pattern, pattern]),
  )
}

const cleanDomain = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^.*@/, '')
    .replace(/^www\./, '')
    .replace(/[/?#:].*$/, '')
    .replace(/\.+$/, '')

function invalid(status: 409 | 422, field: string, message: string): never {
  throw new HttpError(status, message, { [field]: message })
}

function checkDomains(list: string[], id: number | null) {
  const domains = [...new Set(list.map(cleanDomain).filter(Boolean))]
  for (const domain of domains) {
    if (!DOMAIN.test(domain)) invalid(422, 'domains', t('„{domain}“ ist keine gültige Domain. Beispiel: example.com', { domain }))
    if (isFreemailer(domain)) {
      invalid(422, 'domains', t('{domain} ist ein Mailanbieter für alle. Trage nur Domains ein, die der Organisation gehören.', { domain }))
    }
    const owner = db.get<{ name: string }>(
      `SELECT o.name FROM organizations o, json_each(o.domains) d WHERE d.value = ? AND o.id IS NOT ?`,
      domain,
      id,
    )
    if (owner) invalid(409, 'domains', t('{domain} gehört schon zu {name}.', { domain, name: owner.name }))
  }
  return domains
}

function adoptContacts(id: number, domains: string[]) {
  for (const domain of domains) {
    const ending = domain.replace(/[\\%_]/g, '\\$&')
    db.run(
      `UPDATE contacts SET organization_id = ?
       WHERE organization_id IS NULL AND (email LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\')`,
      id,
      `%@${ending}`,
      `%@%.${ending}`,
    )
  }
}

export function saveOrganization(id: number | null, input: OrganizationInput): OrganizationSummary {
  return atomic(() => {
    if (id !== null && !db.value('SELECT id FROM organizations WHERE id = ?', id)) throw notFound(t('Die Organisation'))
    const name = input.name?.trim()
    if (name === '' || (id === null && !name)) invalid(422, 'name', t('Gib der Organisation einen Namen.'))
    if (name && db.value('SELECT id FROM organizations WHERE name = ? AND id IS NOT ?', name, id)) {
      invalid(409, 'name', t('Eine Organisation mit diesem Namen gibt es schon.'))
    }
    const domains = input.domains && checkDomains(input.domains, id)
    const values = { name, domains, notes: input.notes?.trim() }
    const saved = id ?? db.insert('organizations', { name, created_at: Date.now() })
    db.update('organizations', saved, values)
    if (domains) adoptContacts(saved, domains)
    announce()
    return organizationSummary(saved)!
  })
}

export function organizationNamed(name: string): number {
  const wanted = name.trim()
  return (
    db.value<number>('SELECT id FROM organizations WHERE name = ?', wanted) ??
    db.insert('organizations', { name: wanted, created_at: Date.now() })
  )
}

function requireUnused(id: number) {
  const policy = db.all<SlaRow>('SELECT * FROM sla_policies').find((row) => parseJson<number[]>(row.organization_ids, []).includes(id))
  if (policy) {
    throw new HttpError(
      409,
      t('Die SLA-Richtlinie „{name}“ gilt für diese Organisation. Ändere zuerst die Richtlinie.', { name: policy.name }),
    )
  }
  const rule = db
    .all<RuleRow>('SELECT * FROM rules')
    .find((row) => parseJson<RuleCondition[]>(row.conditions, []).some(({ field, value }) => field === 'organization' && value === id))
  if (rule) throw new HttpError(409, t('Die Regel „{name}“ benutzt diese Organisation. Ändere zuerst die Regel.', { name: rule.name }))
}

export function removeOrganization(id: number): void {
  atomic(() => {
    requireUnused(id)
    if (!db.run('DELETE FROM organizations WHERE id = ?', id).changes) throw notFound(t('Die Organisation'))
    announce()
  })
}

export function matchOrganization(email: string): number | null {
  const domain = domainOf(email)
  if (!domain || isFreemailer(domain)) return null
  const parts = domain.split('.')
  const candidates = parts.slice(0, -1).map((_, index) => parts.slice(index).join('.'))
  return (
    db.value<number>(
      `SELECT o.id FROM organizations o, json_each(o.domains) d
       WHERE d.value IN (SELECT value FROM json_each(?)) ORDER BY length(d.value) DESC LIMIT 1`,
      candidates,
    ) ?? null
  )
}
