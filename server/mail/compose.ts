import { render } from 'dom-serializer'
import { Element, isTag, type ChildNode, type ParentNode } from 'domhandler'
import { DomUtils, parseDocument } from 'htmlparser2'
import MailComposer, { type MailComposerAttachment, type MailComposerOptions } from 'nodemailer/lib/mail-composer'
import { fillPlaceholders, firstName, type PlaceholderValues } from '../../shared/placeholders.ts'
import { language, locale, t } from '../../shared/text.ts'
import type { Address } from '../../shared/types.ts'
import { db, marks, parseJson } from '../db/index.ts'
import type { AttachmentRow, ContactRow, MailboxRow, MessageRow, TicketRow, UserRow } from '../db/rows.ts'
import { storage } from '../lib/storage.ts'
import { getSettings, inHouseLanguage, senderName } from '../services/settings.ts'
import { cleanOutgoing, escapeHtml, htmlToText, mapImages, textToHtml } from './html.ts'

export interface ComposedMail {
  raw: Buffer
  messageId: string
  envelope: { from: string; to: string[] }
}

const MONO = 'ui-monospace,Menlo,Consolas,monospace'
const FRAME = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55"
const STYLES: Record<string, string> = {
  p: 'margin:0 0 14px',
  a: 'color:#0b62d6;text-decoration:underline',
  ul: 'margin:0 0 14px;padding-left:24px',
  ol: 'margin:0 0 14px;padding-left:24px',
  li: 'margin:0 0 4px',
  h2: 'margin:0 0 12px;font-size:20px;line-height:1.3',
  h3: 'margin:0 0 10px;font-size:17px;line-height:1.3',
  hr: 'border:0;border-top:1px solid #d6d6d6;margin:20px 0',
  img: 'max-width:100%;height:auto;border:0',
  blockquote: 'margin:0 0 14px;padding:0 0 0 14px;border-left:3px solid #cfcfcf',
  pre: `margin:0 0 14px;padding:12px;border:1px solid #d6d6d6;border-radius:6px;font-family:${MONO};font-size:13px;white-space:pre-wrap`,
  code: `font-family:${MONO};font-size:13px`,
}
const HISTORY_LENGTH = 3

const parseList = (value: string) => parseJson<Address[]>(value, [])

function applyStyles(html: string) {
  const root = parseDocument(html)
  const visit = (parent: ParentNode) => {
    for (const child of parent.children as ChildNode[]) {
      if (!isTag(child)) continue
      const style = STYLES[child.name]
      if (style) child.attribs.style = [style, child.attribs.style].filter(Boolean).join(';')
      if (child.name === 'span') delete child.attribs['data-mention']
      if (child.name === 'li' && child.children.length === 1 && child.children[0] instanceof Element && child.children[0].name === 'p') {
        const [paragraph] = child.children
        for (const inner of [...paragraph.children]) DomUtils.appendChild(child, inner)
        DomUtils.removeElement(paragraph)
      }
      visit(child)
    }
  }
  visit(root)
  return render(root.children, { encodeEntities: 'utf8' })
}

const layout = (inner: string) =>
  `<!doctype html><html lang="${language()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body><div style="${FRAME}">${inner}</div></body></html>`

const placeholders = (
  ticket: TicketRow,
  mailbox: MailboxRow,
  contact: ContactRow | undefined,
  user: UserRow | undefined,
): PlaceholderValues => ({
  'kunde.vorname': firstName(contact?.name ?? ''),
  'kunde.name': contact?.name ?? '',
  'kunde.email': contact?.email ?? '',
  'ticket.nummer': `#${ticket.id}`,
  'ticket.betreff': ticket.subject,
  'agent.vorname': firstName(user?.name ?? mailbox.name),
  'agent.name': user?.name ?? mailbox.name,
  'postfach.name': mailbox.name,
  'postfach.email': mailbox.email,
})

const signatureHtml = (signature: string) => {
  const html = /<[a-z][^>]*>/i.test(signature) ? cleanOutgoing(signature) : textToHtml(signature)
  return htmlToText(html) || html.includes('<img') ? html : ''
}

function subjectLine(subject: string, ticketId: number) {
  const flat = subject.replace(/\s+/g, ' ').trim()
  const token = `[#${ticketId}]`
  return getSettings().subjectToken && !flat.includes(token) ? `${flat} ${token}`.trim() : flat
}

function history(message: MessageRow, recipients: Address[]) {
  const wanted = new Set(recipients.map(({ email }) => email.toLowerCase()))
  return db
    .all<MessageRow>(
      `SELECT * FROM messages
       WHERE ticket_id = ? AND id <> ? AND type IN ('inbound', 'outbound') AND automatic = 0
         AND state IN ('received', 'sent') AND created_at <= ?
       ORDER BY created_at DESC, id DESC LIMIT 30`,
      message.ticket_id,
      message.id,
      message.created_at,
    )
    .filter((entry) => {
      const people = [{ email: entry.from_email }, ...parseList(entry.recipients), ...parseList(entry.cc)]
      return people.some(({ email }) => wanted.has(email.toLowerCase()))
    })
    .slice(0, HISTORY_LENGTH)
}

function quoteHtml(entries: MessageRow[]) {
  const timeZone = getSettings().hours.timezone
  const day = new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeZone })
  const time = new Intl.DateTimeFormat(locale(), { timeStyle: 'short', timeZone })
  return entries
    .map((entry) => {
      const name = entry.from_name || entry.from_email
      const intro = t('Am {created_at} um {created_at2} schrieb {name}:', {
        created_at: day.format(entry.created_at),
        created_at2: time.format(entry.created_at),
        name,
      })
      const html = mapImages(entry.html, () => null)
      return `<p>${escapeHtml(intro)}</p><blockquote type="cite">${html}</blockquote>`
    })
    .join('')
}

async function collectFiles(message: MessageRow, html: string) {
  const embedded = [...new Set([...html.matchAll(/\/api\/attachments\/([\w-]+)/g)].map((match) => match[1]!))]
  const rows = db.all<AttachmentRow>(
    `SELECT * FROM attachments WHERE message_id = ?${embedded.length ? ` OR id IN (${marks(embedded)})` : ''} ORDER BY created_at, rowid`,
    message.id,
    ...embedded,
  )
  const files: MailComposerAttachment[] = []
  const images = new Map<string, string>()
  for (const row of rows) {
    const inline = embedded.includes(row.id)
    if (!inline && row.inline) continue
    let content: Buffer
    try {
      content = Buffer.from(await storage.get(row.hash))
    } catch {
      if (inline) continue
      throw new Error(t('Der Anhang „{name}“ fehlt auf dem Server. Füge ihn neu hinzu und sende die Nachricht erneut.', { name: row.name }))
    }
    const cid = `${row.id}@solva`
    if (inline) images.set(row.id, `cid:${cid}`)
    files.push({ filename: row.name, content, contentType: row.mime, ...(inline ? { cid, contentDisposition: 'inline' } : {}) })
  }
  const resolved = embedded.length
    ? mapImages(html, (source) => images.get(source.replace('/api/attachments/', '')) ?? (source.startsWith('cid:') ? source : null))
    : html
  return { html: resolved, files }
}

async function build(options: MailComposerOptions, envelope: { from: string; to: string[] }): Promise<ComposedMail> {
  const node = new MailComposer({
    ...options,
    envelope,
    newline: 'win',
    disableFileAccess: true,
    disableUrlAccess: true,
  }).compile()
  const { from, to } = node.getEnvelope()
  if (!from || !to.length) throw new Error(t('Die Nachricht hat keinen gültigen Empfänger. Prüfe die Adressen in An, CC und BCC.'))
  return { raw: await node.build(), messageId: node.messageId(), envelope: { from, to } }
}

const people = (list: Address[]) => list.map(({ name, email }) => ({ name, address: email }))

export const composeMessage = (message: MessageRow, mailbox: MailboxRow) => inHouseLanguage(() => compose(message, mailbox))

async function compose(message: MessageRow, mailbox: MailboxRow): Promise<ComposedMail> {
  const settings = getSettings()
  const ticket = db.get<TicketRow>('SELECT * FROM tickets WHERE id = ?', message.ticket_id)!
  const contact = db.get<ContactRow>('SELECT * FROM contacts WHERE id = ?', ticket.contact_id)
  const user = message.user_id && !message.automatic ? db.get<UserRow>('SELECT * FROM users WHERE id = ?', message.user_id) : undefined
  const to = parseList(message.recipients)
  const cc = parseList(message.cc)
  const bcc = parseList(message.bcc)

  const template = (user && signatureHtml(user.signature) ? user.signature : mailbox.signature) ?? ''
  const signature = signatureHtml(fillPlaceholders(template, placeholders(ticket, mailbox, contact, user), /<[a-z][^>]*>/i.test(template)))
  const quotes = settings.quoteHistory && !message.automatic ? quoteHtml(history(message, to)) : ''
  const { html, files } = await collectFiles(
    message,
    `${message.html}${signature ? `<div style="margin-top:20px">${signature}</div>` : ''}`,
  )
  const quoteBlock = quotes ? `<div class="solva-quote" style="margin-top:24px;color:#6b6b6b;font-size:13px">${quotes}</div>` : ''
  const body = applyStyles(html + quoteBlock)
  const text = [htmlToText(message.html), signature && `-- \n${htmlToText(signature)}`, quotes && htmlToText(quotes)]

  return build(
    {
      from: { name: senderName(mailbox.name, user?.name), address: mailbox.email },
      to: people(to),
      cc: people(cc),
      subject: subjectLine(message.subject || ticket.subject, ticket.id),
      messageId: message.message_id ?? undefined,
      inReplyTo: message.in_reply_to ?? undefined,
      references: parseJson<string[]>(message.refs, []),
      date: new Date(),
      text: text.filter(Boolean).join('\n\n'),
      html: layout(body),
      attachments: files,
      headers: {
        'X-Solva-Ticket': String(ticket.id),
        ...(message.automatic ? { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All' } : {}),
      },
    },
    { from: mailbox.email, to: [...new Set([...to, ...cc, ...bcc].map(({ email }) => email))] },
  )
}

export function composeSystem(mailbox: MailboxRow, input: { to: Address; subject: string; html: string }): Promise<ComposedMail> {
  const html = cleanOutgoing(input.html)
  return build(
    {
      from: { name: getSettings().workspace, address: mailbox.email },
      to: people([input.to]),
      subject: input.subject,
      text: htmlToText(html),
      html: layout(applyStyles(html)),
      headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
    },
    { from: mailbox.email, to: [input.to.email] },
  )
}
