import { msg, t } from '../../shared/text.ts'
import { simpleParser, type AddressObject, type Attachment, type EmailAddress, type ParsedMail, type SimpleParserOptions } from 'mailparser'
import type { Address } from '../../shared/types.ts'
import { randomToken, sha256 } from '../lib/crypto.ts'
import { storage } from '../lib/storage.ts'
import type { InboundFile, InboundMail } from '../services/inbound.ts'
import { replyProblem, statusOf } from './errors.ts'
import { cleanIncoming, cleanText, htmlToText, type CleanMail } from './html.ts'

export interface Bounce {
  messageId: string
  recipient: string
  reason: string
}

export interface ParseOptions {
  receivedAt?: number
  truncated?: boolean
}

export const UNKNOWN_SENDER = 'unbekannt@unbekannt.invalid'

const HEADER_LIMIT = 64 * 1024
const HTML_LIMIT = 3 * 1024 * 1024
const OPTIONS: SimpleParserOptions = {
  keepCidLinks: true,
  skipHtmlToText: true,
  keepDeliveryStatus: true,
  ignoreEmbedded: true,
  checksumAlgo: false,
  maxHeadSize: 8 * 1024 * 1024,
  maxChildNodes: 5000,
}

const AUTO_SUBJECT =
  /^\s*(?:automatische antwort|abwesenheitsnotiz|abwesenheit|automatic reply|out of (?:the )?office|auto(?:matic)?[- ]?(?:reply|response)|autoreply|réponse automatique|respuesta automática|risposta automatica)\b/i
const FORWARDED = /^\s*(?:wg|fwd?|tr|rv)\s*:/i
const BOUNCE_SUBJECT =
  /undeliver|not delivered|delivery (?:status|failure|has failed)|failure notice|mail delivery (?:failed|system)|returned (?:mail|to sender)|unzustellbar|nicht zugestellt|zustellung.{0,20}fehlgeschlagen/i
const STATUS_TYPES = /^message\/(?:global-)?delivery-status$/
const RECEIPT_TYPES = /^message\/(?:global-)?disposition-notification$/
const ORIGINAL_TYPES = /^(?:message\/(?:rfc822|global)|(?:text|message)\/(?:rfc822|global)-headers)$/
const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'message/rfc822': 'eml',
  'text/calendar': 'ics',
  'text/html': 'html',
  'text/plain': 'txt',
  'text/vcard': 'vcf',
}

type Headers = Map<string, string[]>

function splitHeader(source: Buffer) {
  const windows = source.indexOf('\r\n\r\n')
  const unix = source.indexOf('\n\n')
  if (windows >= 0 && (unix < 0 || windows < unix)) return windows
  return unix >= 0 ? unix : source.length
}

function decode(bytes: Uint8Array) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

function readHeaders(text: string): Headers {
  const headers: Headers = new Map()
  for (const line of text.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const colon = line.indexOf(':')
    if (colon < 1) continue
    const key = line.slice(0, colon).trim().toLowerCase()
    headers.set(key, [...(headers.get(key) ?? []), line.slice(colon + 1).trim()])
  }
  return headers
}

const first = (headers: Headers, key: string) => headers.get(key)?.[0] ?? ''

const readIds = (values: string[] = []) => [
  ...new Set([...values.join(' ').matchAll(/<[^<>]{3,998}>/g)].map((match) => match[0].replace(/\s+/g, '')).filter((id) => id.length > 4)),
]

const isAddress = (value: string) => /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+$/.test(value)

function readAddresses(value: AddressObject | AddressObject[] | undefined): Address[] {
  const found = new Map<string, Address>()
  const visit = (entries: EmailAddress[]) => {
    for (const entry of entries) {
      if (entry.group) visit(entry.group)
      const email = (entry.address ?? '').trim().toLowerCase()
      if (!isAddress(email) || found.has(email)) continue
      const name = entry.name
        .replace(/^["'\s]+|["'\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 200)
      found.set(email, { email, name: name.toLowerCase() === email ? '' : name })
    }
  }
  for (const list of value ? [value].flat() : []) visit(list.value)
  return [...found.values()]
}

function readSender(parsed: ParsedMail, headers: Headers): Address {
  const [from] = readAddresses(parsed.from)
  if (from) return from
  const name = parsed.from?.value[0]?.name.replace(/["<>]/g, '').trim() || t('Unbekannter Absender')
  for (const key of ['sender', 'reply-to', 'return-path', 'x-original-from']) {
    const email = /[^\s<>"(),;:]+@[^\s<>"(),;:]+/.exec(first(headers, key))?.[0].toLowerCase()
    if (email) return { name, email }
  }
  return { name, email: UNKNOWN_SENDER }
}

function readDate(headers: Headers, receivedAt: number | undefined) {
  const now = Date.now()
  const received = first(headers, 'received').split(';').at(-1) ?? ''
  for (const value of [Date.parse(first(headers, 'date')), receivedAt ?? Number.NaN, Date.parse(received)]) {
    if (Number.isFinite(value) && value > 0 && value <= now + 10 * 60_000) return Math.min(value, now)
  }
  return now
}

const broken = (text: string) => text.includes('\ufffd') && !/[\u00a1-\ufffc]/.test(text)

const knownCharset = (name: string) => {
  try {
    return Boolean(new TextDecoder(name))
  } catch {
    return false
  }
}

async function read(source: Buffer): Promise<ParsedMail> {
  const parsed = await simpleParser(source, OPTIONS)
  if (!broken(`${parsed.html || ''}${parsed.text ?? ''}`)) return parsed
  const patched = source
    .toString('latin1')
    .replace(/(\bcharset\s*=\s*)("?)([^\s";]*)\2/gi, (match, key: string, _quote, name: string) =>
      /^(utf-?8|us-ascii|ascii)$/i.test(name) || !knownCharset(name) ? `${key}"windows-1252"` : match,
    )
  return simpleParser(Buffer.from(patched, 'latin1'), { ...OPTIONS, defaultTextCharset: 'windows-1252' })
}

async function parseSafely(source: Buffer, bodyAt: number): Promise<{ parsed: ParsedMail; damaged: boolean }> {
  try {
    return { parsed: await read(source), damaged: false }
  } catch {
    const head = Buffer.concat([source.subarray(0, Math.min(bodyAt, HEADER_LIMIT)), Buffer.from('\r\n\r\n')])
    const parsed = await simpleParser(head, OPTIONS).catch((): ParsedMail => ({ attachments: [], headers: new Map(), headerLines: [] }))
    return { parsed: { ...parsed, attachments: [], html: false, text: '' }, damaged: true }
  }
}

function imageType(data: Buffer) {
  if (data.subarray(0, 4).toString('hex') === '89504e47') return 'image/png'
  if (data.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (data.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif'
  if (data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return null
}

function fileName(part: Pick<Attachment, 'filename' | 'contentType' | 'content'>, mime: string) {
  const given = (part.filename ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]+/g, '_')
    .trim()
  if (given) return given.length > 180 ? `${given.slice(0, 150)}${/\.[a-z0-9]{1,8}$/i.exec(given)?.[0] ?? ''}` : given
  if (part.contentType === 'message/rfc822') return t('Nachricht.eml')
  if (mime === 'text/calendar') return t('Termin.ics')
  const extension = EXTENSIONS[mime]
  return `${mime.startsWith('image/') ? t('Bild') : t('Anhang')}${extension ? `.${extension}` : ''}`
}

interface Part extends InboundFile {
  data: Buffer
}

function readParts(attachments: Attachment[]): Part[] {
  return attachments
    .filter((part) => !STATUS_TYPES.test(part.contentType) && !RECEIPT_TYPES.test(part.contentType))
    .filter((part) => part.content.length > 0 || part.filename)
    .map((part) => {
      const declared = part.contentType.toLowerCase()
      const mime = declared.startsWith('image/') ? declared : (part.cid && imageType(part.content)) || declared
      return {
        id: randomToken(16),
        name: fileName(part, mime),
        mime,
        size: part.content.length,
        hash: '',
        cid: part.cid?.trim() || null,
        inline: false,
        data: part.content,
      }
    })
}

function liftDataImages(html: string, parts: Part[]) {
  return html.replace(
    /(<img\b[^>]{0,2000}?\bsrc\s*=\s*)(["'])data:(image\/(?:png|jpe?g|gif|webp));base64,([^"']+)\2/gi,
    (_match, before: string, mark: string, mime: string, base64: string) => {
      const data = Buffer.from(base64, 'base64')
      const cid = `data-${parts.length}@solva`
      const type = mime.toLowerCase().replace('jpg', 'jpeg')
      parts.push({
        id: randomToken(16),
        name: fileName({ contentType: type, content: data }, type),
        mime: type,
        size: data.length,
        hash: '',
        cid,
        inline: false,
        data,
      })
      return `${before}${mark}cid:${cid}${mark}`
    },
  )
}

const stripTags = (html: string) =>
  html
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+/g, ' ')

const unfold = (body: CleanMail): CleanMail => (body.quoted ? { ...body, html: `${body.html}${body.quoted}`, quoted: null } : body)

function readBody(parsed: ParsedMail, parts: Part[]): CleanMail {
  const plain = (parsed.text ?? '').trim()
  const html = parsed.html ? liftDataImages(parsed.html, parts) : ''
  if (html && html.length <= HTML_LIMIT) {
    const used = new Set<Part>()
    const resolve = (cid: string) => {
      const wanted = cid.trim().toLowerCase()
      const part = parts.find((entry) => entry.cid?.toLowerCase() === wanted && entry.mime.startsWith('image/'))
      if (!part) return null
      used.add(part)
      return `/api/attachments/${part.id}`
    }
    try {
      const clean = cleanIncoming(html, resolve)
      if (clean.html || clean.quoted || clean.original || !plain) {
        for (const part of used) part.inline = true
        return clean
      }
    } catch {
      return cleanText(plain || stripTags(html))
    }
  }
  return cleanText(plain || stripTags(html))
}

const yes = (value: string) => value !== '' && !/^no\b/i.test(value)

function classify(parsed: ParsedMail, headers: Headers, subject: string) {
  const precedence = first(headers, 'precedence').toLowerCase()
  const report = /report-type\s*=\s*"?(?:delivery-status|disposition-notification)/i.test(first(headers, 'content-type'))
  const automatic =
    yes(first(headers, 'auto-submitted')) ||
    ['x-autoreply', 'x-autorespond', 'x-autoresponder', 'x-autoresponse', 'x-autogenerated'].some((key) => yes(first(headers, key))) ||
    /all|oof|autoreply/i.test(first(headers, 'x-auto-response-suppress')) ||
    /auto[-_]?reply|bulk|junk/.test(precedence) ||
    first(headers, 'return-path') === '<>' ||
    report ||
    AUTO_SUBJECT.test(subject)
  const bulk = headers.has('list-id') || headers.has('list-unsubscribe') || /list|bulk/.test(precedence)
  const spam = /^yes/i.test(first(headers, 'x-spam-flag')) || /^yes\b/i.test(first(headers, 'x-spam-status'))
  return { automatic, bulk, spam, urgent: parsed.headers.get('priority') === 'high' }
}

const bounceReason = (status: string, detail: string, recipient: string) => {
  const text = detail
    .replace(/^\s*(?:smtp|x-[\w-]+)\s*;\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  const code = Number(/\b([45]\d\d)\b/.exec(text)?.[1] ?? 0)
  const { title } = replyProblem({ code, status: status || statusOf(text), text, recipient })
  const answer = text.length > 240 ? `${text.slice(0, 239)}…` : text
  return answer ? `${title}: ${answer}` : title
}

const mailbox = (value: string) =>
  /[^\s<>"(),;:]+@[^\s<>"(),;:]+/.exec(value.replace(/^\s*(?:rfc822|utf-8|x400|unknown)\s*;/i, ''))?.[0].toLowerCase() ?? ''

function readBounce(parsed: ParsedMail, headers: Headers, sender: string, subject: string): Bounce | null {
  const report = parsed.attachments.find((part) => STATUS_TYPES.test(part.contentType))
  const original = parsed.attachments.find((part) => ORIGINAL_TYPES.test(part.contentType))
  const source = original ? decode(original.content.subarray(0, HEADER_LIMIT)) : ''
  const known =
    readIds(readHeaders(source).get('message-id'))[0] ??
    readIds([...(headers.get('in-reply-to') ?? []), ...(headers.get('references') ?? [])]).at(-1)
  if (report) {
    const blocks = decode(report.content)
      .split(/\r?\n[ \t]*\r?\n/)
      .map(readHeaders)
    const failed = blocks.find(
      (block) =>
        (block.has('final-recipient') || block.has('original-recipient')) &&
        (/^failed/i.test(first(block, 'action')) || (!block.has('action') && first(block, 'status').startsWith('5'))),
    )
    if (!failed || !known) return null
    const recipient = mailbox(first(failed, 'original-recipient')) || mailbox(first(failed, 'final-recipient'))
    return {
      messageId: known,
      recipient,
      reason: bounceReason(statusOf(first(failed, 'status')), first(failed, 'diagnostic-code'), recipient),
    }
  }
  const daemon = /^(?:mailer-daemon|postmaster|mail-daemon|mdaemon)@/i.test(sender) || first(headers, 'return-path') === '<>'
  const body = `${parsed.text ?? ''}\n${stripTags(parsed.html || '')}\n${source}`
  const own = /<solva\.\d+\.[^<>\s]+>/.exec(body)?.[0]
  if (!daemon || !(BOUNCE_SUBJECT.test(subject) || headers.has('x-failed-recipients')) || !(own ?? known)) return null
  const recipient = mailbox(first(headers, 'x-failed-recipients')) || mailbox(/<([^<>\s@]+@[^<>\s]+)>/.exec(body)?.[1] ?? '')
  const detail = /^.*\b[45]\d\d[ -].{0,300}$/m.exec(body)?.[0] ?? ''
  return { messageId: (own ?? known)!, recipient, reason: bounceReason(statusOf(detail), detail, recipient) }
}

const NOTICE = {
  damaged: msg('Diese Nachricht ließ sich nicht vollständig lesen. Das Original hängt als Datei an.'),
  truncated: msg('Diese Nachricht ist sehr groß. Die Anhänge wurden nicht übernommen und liegen weiter im Postfach.'),
}

export async function parseMail(raw: Buffer, options: ParseOptions = {}): Promise<{ mail: InboundMail; bounce: Bounce | null }> {
  const bodyAt = splitHeader(raw)
  const head = decode(raw.subarray(0, bodyAt))
  const source = Buffer.concat([Buffer.from(head), raw.subarray(bodyAt)])
  const headers = readHeaders(head.slice(0, HEADER_LIMIT * 4))
  const { parsed, damaged } = await parseSafely(source, Buffer.byteLength(head))

  const from = readSender(parsed, headers)
  const subject = (parsed.subject ?? '').replace(/\s+/g, ' ').trim().slice(0, 500)
  const bounce = readBounce(parsed, headers, from.email, subject)
  const parts = options.truncated ? [] : readParts(parsed.attachments)
  const content = readBody(parsed, parts)
  const body = FORWARDED.test(subject) ? unfold(content) : content
  if (damaged) {
    parts.push({
      id: randomToken(16),
      name: t('Original.eml'),
      mime: 'message/rfc822',
      size: raw.length,
      hash: '',
      cid: null,
      inline: false,
      data: raw,
    })
  }
  const notice = damaged ? t(NOTICE.damaged) : options.truncated ? t(NOTICE.truncated) : ''
  const files: InboundFile[] = []
  for (const { data, ...file } of parts) files.push({ ...file, hash: await storage.put(data) })

  const html = notice ? `<p><em>${notice}</em></p>${body.html}` : body.html
  const [replyTo] = readAddresses(parsed.replyTo)
  const identity = ['from', 'to', 'date', 'subject'].map((key) => first(headers, key)).join('\n')
  const fallbackId = `<${sha256(Buffer.concat([Buffer.from(identity), raw.subarray(bodyAt)])).slice(0, 40)}@ohne-id.solva>`
  return {
    bounce,
    mail: {
      messageId: readIds(headers.get('message-id'))[0] ?? parsed.messageId ?? fallbackId,
      inReplyTo: readIds(headers.get('in-reply-to'))[0] ?? null,
      references: readIds(headers.get('references')).slice(-50),
      from,
      replyTo: replyTo && replyTo.email !== from.email ? replyTo : null,
      to: readAddresses(parsed.to),
      cc: readAddresses(parsed.cc),
      subject: subject || t('Ohne Betreff'),
      date: readDate(headers, options.receivedAt),
      html,
      quoted: body.quoted,
      original: body.original,
      remoteImages: body.remoteImages,
      text: htmlToText(html),
      headers: head.slice(0, HEADER_LIMIT),
      files,
      ...classify(parsed, headers, subject),
    },
  }
}
