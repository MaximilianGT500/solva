import { lookup, Resolver } from 'node:dns/promises'
import net from 'node:net'
import tls from 'node:tls'
import { domainToASCII } from 'node:url'
import { isTag, type Element } from 'domhandler'
import { DomUtils, parseDocument } from 'htmlparser2'
import { t } from '../../shared/text.ts'
import type { Discovery, Security, ServerSettings } from '../../shared/types.ts'
import { byDomain, byHost, byMx, type Endpoint, type KnownServers } from './providers.ts'

type Kind = 'imap' | 'smtp'

interface Service {
  host: string
  port: number
  priority: number
  weight: number
}

export interface Network {
  mx(domain: string): Promise<string[]>
  srv(name: string): Promise<Service[]>
  text(url: string, allowed: (host: string) => boolean): Promise<string | null>
  probe(endpoint: Endpoint, kind: Kind): Promise<Endpoint | null>
}

const DNS_LIMIT = 2000
const FETCH_LIMIT = 3000
const PROBE_LIMIT = 3000
const MAX_TEXT = 256 * 1024

const cleanHost = (value: string) => value.trim().toLowerCase().replace(/\.$/, '')

async function withLimit<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout
  const limit = new Promise<T>((done) => (timer = setTimeout(() => done(fallback), ms)))
  return Promise.race([work.catch(() => fallback), limit]).finally(() => clearTimeout(timer))
}

async function readText(response: Response) {
  if (!response.body) return ''
  const decoder = new TextDecoder()
  let text = ''
  for await (const chunk of response.body) {
    text += decoder.decode(chunk, { stream: true })
    if (text.length > MAX_TEXT) break
  }
  return text
}

async function fetchText(address: string, allowed: (host: string) => boolean) {
  const signal = AbortSignal.timeout(FETCH_LIMIT)
  let url = address
  for (let hop = 0; hop < 3; hop++) {
    const response = await fetch(url, { redirect: 'manual', signal, headers: { accept: 'application/xml, text/xml' } })
    const location = response.headers.get('location')
    if (response.status < 300 || response.status > 399 || !location) return response.ok ? readText(response) : null
    const target = new URL(location, url)
    if (!/^https?:$/.test(target.protocol) || !allowed(target.hostname)) return null
    url = target.href
  }
  return null
}

async function trueName(socket: tls.TLSSocket, host: string) {
  if (String(socket.authorizationError) !== 'ERR_TLS_CERT_ALTNAME_INVALID') return host
  const names = [...(socket.getPeerCertificate().subjectaltname ?? '').matchAll(/DNS:([^\s,]+)/g)].map((match) => match[1]!)
  for (const name of names.filter((entry) => !entry.startsWith('*')).slice(0, 3)) {
    const found = await lookup(name, { all: true }).catch(() => [])
    if (found.some(({ address }) => address === socket.remoteAddress)) return name
  }
  return host
}

function probe({ host, port, security }: Endpoint, kind: Kind) {
  return new Promise<Endpoint | null>((done) => {
    const socket =
      security === 'tls' ? tls.connect({ host, port, servername: host, rejectUnauthorized: false }) : net.connect({ host, port })
    const finish = (result: Endpoint | null) => {
      socket.destroy()
      done(result)
    }
    socket.setTimeout(PROBE_LIMIT, () => finish(null))
    socket.on('error', () => finish(null))
    socket.once('data', (data) => {
      const greets = (kind === 'imap' ? /^\* (OK|PREAUTH)/ : /^220[ -]/).test(data.toString('latin1'))
      if (!greets) return finish(null)
      if (!(socket instanceof tls.TLSSocket)) return finish({ host, port, security })
      void trueName(socket, host).then((name) => finish({ host: name, port, security }))
    })
  })
}

const resolver = new Resolver({ timeout: DNS_LIMIT, tries: 1 })

const internet: Network = {
  async mx(domain) {
    const records = await resolver.resolveMx(domain)
    return records
      .sort((a, b) => a.priority - b.priority)
      .map((record) => cleanHost(record.exchange))
      .filter(Boolean)
  },
  async srv(name) {
    const records = await resolver.resolveSrv(name)
    return records.map((record) => ({ host: cleanHost(record.name), port: record.port, priority: record.priority, weight: record.weight }))
  },
  text: fetchText,
  probe,
}

interface Found {
  name: string | null
  imap: ServerSettings | null
  smtp: ServerSettings | null
  oauthOnly: boolean
}

const SECURITY: Record<string, Security> = { SSL: 'tls', TLS: 'tls', STARTTLS: 'starttls', PLAIN: 'none' }
const RANK: Record<Security, number> = { tls: 0, starttls: 1, none: 2 }

export function readAutoconfig(xml: string, email: string): Found | null {
  const [local = '', domain = ''] = email.split('@')
  const root = parseDocument(xml, { xmlMode: true, decodeEntities: true })
  const all = (name: string, from: Element[]) => DomUtils.getElementsByTagName(name, from) as Element[]
  const value = (node: Element, name: string) => {
    const [found] = all(name, node.children.filter(isTag))
    return found ? DomUtils.textContent(found).trim() : ''
  }
  const fill = (text: string) =>
    text
      .replace(/%EMAILADDRESS%/gi, email)
      .replace(/%EMAILLOCALPART%/gi, local)
      .replace(/%EMAILDOMAIN%/gi, domain)
  const [provider] = all('emailProvider', root.children.filter(isTag))
  if (!provider) return null
  let refused = 0
  const servers = (tag: string, type: string) =>
    all(tag, provider.children.filter(isTag))
      .filter((node) => (node.attribs.type ?? '').toLowerCase() === type)
      .map((node) => {
        const methods = all('authentication', node.children.filter(isTag)).map((entry) => DomUtils.textContent(entry).trim())
        const server: ServerSettings = {
          host: cleanHost(fill(value(node, 'hostname'))),
          port: Number(value(node, 'port')),
          security: SECURITY[value(node, 'socketType').toUpperCase()] ?? 'tls',
          user: fill(value(node, 'username')) || email,
        }
        return { server, passwords: !methods.length || methods.some((method) => !/oauth/i.test(method)) }
      })
      .filter(({ server }) => /^[a-z0-9.-]+$/.test(server.host) && server.port > 0 && server.port < 65_536)
      .filter(({ passwords }) => passwords || !++refused)
      .sort((a, b) => RANK[a.server.security] - RANK[b.server.security])[0]?.server ?? null
  const imap = servers('incomingServer', 'imap')
  const smtp = servers('outgoingServer', 'smtp')
  if (!imap && !smtp && !refused) return null
  return {
    name: value(provider, 'displayShortName') || value(provider, 'displayName') || null,
    imap,
    smtp,
    oauthOnly: !imap && refused > 0,
  }
}

const baseDomain = (host: string) => {
  const labels = host.split('.')
  return labels.slice(/^(co|com|org|net|ac|gov)$/.test(labels.at(-2) ?? '') && labels.length > 2 ? -3 : -2).join('.')
}

const NOTHING: Discovery = { provider: null, source: 'none', imap: null, smtp: null, hint: null, link: null, blocked: false }

function fromProvider({ provider, imap, smtp }: KnownServers, email: string): Discovery {
  const local = email.split('@')[0]!
  return {
    ...NOTHING,
    provider: provider.name,
    source: 'provider',
    imap: { ...imap, user: provider.shortUser ? local : email },
    smtp: { ...smtp, user: provider.shortUser === 'both' ? local : email },
    hint: t(provider.hint),
    link: provider.link,
    blocked: provider.blocked ?? false,
  }
}

function complete(source: Discovery['source'], found: Found): Discovery {
  const known = byHost(found.imap?.host ?? found.smtp?.host ?? '')
  return {
    ...NOTHING,
    source,
    provider: known?.name ?? found.name,
    imap: found.imap,
    smtp: found.smtp,
    hint:
      (known && t(known.hint)) ??
      (found.oauthOnly
        ? t(
            'Dieser Anbieter erlaubt nur eine Anmeldung über OAuth. Solva meldet sich mit Passwort an und kann das Konto deshalb nicht verbinden.',
          )
        : null),
    link: known?.link ?? null,
    blocked: known?.blocked ?? found.oauthOnly,
  }
}

async function firstOf<T>(list: Promise<T | null>[]): Promise<T | null> {
  for (const entry of list) {
    const value = await entry
    if (value) return value
  }
  return null
}

async function autoconfig(domain: string, email: string, network: Network) {
  const allowed = (host: string) => host === domain || host.endsWith(`.${domain}`)
  const address = `?emailaddress=${encodeURIComponent(email)}`
  const load = async (url: string, secure = true) => {
    const xml = await withLimit(network.text(url, allowed), FETCH_LIMIT, null)
    const found = xml && readAutoconfig(xml, email)
    if (!found || (!secure && [found.imap, found.smtp].some((server) => server?.security === 'none'))) return null
    return found
  }
  return firstOf([
    load(`https://autoconfig.${domain}/mail/config-v1.1.xml${address}`),
    load(`https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml${address}`),
    load(`https://autoconfig.thunderbird.net/v1.1/${domain}`),
    load(`http://autoconfig.${domain}/mail/config-v1.1.xml`, false),
    load(`http://${domain}/.well-known/autoconfig/mail/config-v1.1.xml`, false),
  ])
}

async function services(domain: string, email: string, network: Network): Promise<Found | null> {
  const ask = async (name: string, security: Security): Promise<ServerSettings | null> => {
    const records = await withLimit(network.srv(`${name}.${domain}`), DNS_LIMIT, [])
    const [best] = records.filter(({ host }) => host).sort((a, b) => a.priority - b.priority || b.weight - a.weight)
    return best ? { host: best.host, port: best.port, security, user: email } : null
  }
  const [imaps, imap, submissions, submission] = await Promise.all([
    ask('_imaps._tcp', 'tls'),
    ask('_imap._tcp', 'starttls'),
    ask('_submissions._tcp', 'tls'),
    ask('_submission._tcp', 'starttls'),
  ])
  const incoming = imaps ?? imap
  const outgoing = submissions ?? submission
  return incoming || outgoing ? { name: null, imap: incoming, smtp: outgoing, oauthOnly: false } : null
}

async function guess(domain: string, exchanges: string[], email: string, network: Network): Promise<Found | null> {
  const search = (kind: Kind, first: string) => {
    const hosts = [...new Set([`${first}.${domain}`, `mail.${domain}`, domain, ...exchanges.slice(0, 2)])]
    const [direct, upgrade] = kind === 'imap' ? [993, 143] : [465, 587]
    const endpoints: Endpoint[] = [
      ...hosts.map((host): Endpoint => ({ host, port: direct, security: 'tls' })),
      ...hosts.map((host): Endpoint => ({ host, port: upgrade, security: 'starttls' })),
    ]
    return firstOf(endpoints.map((endpoint) => withLimit(network.probe(endpoint, kind), PROBE_LIMIT, null)))
  }
  const [imap, smtp] = await Promise.all([search('imap', 'imap'), search('smtp', 'smtp')])
  const server = (endpoint: Endpoint | null) => endpoint && { ...endpoint, user: email }
  return imap || smtp ? { name: null, imap: server(imap), smtp: server(smtp), oauthOnly: false } : null
}

const both = (found: Found | null) => (found && (found.oauthOnly || (found.imap && found.smtp)) ? found : null)

export async function discover(address: string, network: Network = internet): Promise<Discovery> {
  const [local = '', rawDomain = ''] = address.trim().toLowerCase().split('@')
  const domain = domainToASCII(rawDomain)
  if (!local || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) || net.isIP(domain)) return NOTHING
  const email = `${local}@${rawDomain}`
  const provider = byDomain(domain)
  if (provider) return fromProvider(provider, email)

  const [config, records, exchanges] = await Promise.all([
    autoconfig(domain, email, network),
    services(domain, email, network),
    withLimit(network.mx(domain), DNS_LIMIT, []),
  ])
  const known = byMx(exchanges)
  const agrees = (found: Found | null) => !known || known.provider.hosts.test(found?.imap?.host ?? '')
  if (both(config) && agrees(config)) return complete('autoconfig', config!)
  if (both(records) && agrees(records)) return complete('dns', records!)
  if (known) return fromProvider(known, email)
  const hoster = exchanges[0] && baseDomain(exchanges[0])
  if (hoster && hoster !== domain) {
    const xml = await withLimit(
      network.text(`https://autoconfig.thunderbird.net/v1.1/${hoster}`, () => false),
      DNS_LIMIT,
      null,
    )
    const shared = xml && both(readAutoconfig(xml, email))
    if (shared) return complete('autoconfig', shared)
  }
  const guessed = await guess(domain, exchanges, email, network)
  const imap = config?.imap ?? records?.imap ?? guessed?.imap ?? null
  const smtp = config?.smtp ?? records?.smtp ?? guessed?.smtp ?? null
  if (imap || smtp)
    return complete(config ? 'autoconfig' : records ? 'dns' : 'guess', { name: config?.name ?? null, imap, smtp, oauthOnly: false })
  return {
    ...NOTHING,
    hint: t(
      'Zu {rawDomain} haben wir keine Serverdaten gefunden. Du findest sie in der Hilfe deines Anbieters, meist unter „IMAP“ und „SMTP“.',
      { rawDomain },
    ),
  }
}
