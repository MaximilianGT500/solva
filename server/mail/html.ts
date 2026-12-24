import { render } from 'dom-serializer'
import { Document, Element, Text, hasChildren, isTag, isText, type ChildNode, type ParentNode } from 'domhandler'
import { DomUtils, parseDocument } from 'htmlparser2'
import sanitize from 'sanitize-html'

const { removeElement, textContent, findAll, replaceElement } = DomUtils

const DROP = new Set([
  'script',
  'style',
  'title',
  'meta',
  'link',
  'base',
  'template',
  'noscript',
  'object',
  'embed',
  'iframe',
  'svg',
  'math',
  'xml',
])
const BLOCKS = new Set([
  'p',
  'div',
  'section',
  'article',
  'header',
  'footer',
  'table',
  'tr',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'figure',
  'address',
  'dl',
  'dt',
  'dd',
])

const INTRO =
  /^(?:>?\s*)(?:am|on|le|el|il|op|em|den)\s(?=[\s\S]{0,240}\d)[\s\S]{4,240}?(?:schrieb(?!\s+(?:ich|wir)\b)|wrote|a écrit|escribió|ha scritto|schreef|escreveu|skrev)[\s\S]{0,160}?[:>]\s*$/i
const INTRO_BY_NAME = /^[^\n<>]{0,120}<[^<>\s]+@[^<>\s]+>\s+(?:schrieb|wrote)\s+(?:am|on)\s[\s\S]{4,80}:\s*$/i
const RULER =
  /^\s*[-_*]{2,}\s*(?:ursprüngliche nachricht|original message|original-nachricht|originalnachricht|message d'origine|mensaje original|messaggio originale)\s*[-_*]{0,}\s*$/i
const FORWARD = /(?:forwarded message|weitergeleitete nachricht|begin forwarded message|anfang der weitergeleiteten|message transféré)/i
const HEADER_START = /^\s*\*?(?:von|from|de|da|van|gesendet|sent|datum|date)\s?:\*?\s/i
const HEADER_LABELS = [
  /(?:^|[\s*\d])(?:von|from|de|da|van)\s?:/i,
  /(?:gesendet|sent|datum|date|envoyé|enviado)\s?:/i,
  /(?:^|[\s*>])(?:an|to|betreff|subject|à|para)\s?:/i,
]

const clean = (value: string) =>
  value
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '')
    .replace(/\u00a0/g, ' ')
    .trim()
const content = (node: ChildNode | ParentNode) => clean(textContent(node as ChildNode))
const isHeaderBlock = (value: string) => HEADER_START.test(value) && HEADER_LABELS.every((label) => label.test(value))
const classes = (node: Element) => (node.attribs.class ?? '').toLowerCase()

export const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const serialize = (node: ParentNode | Document) => render(hasChildren(node) ? node.children : [], { encodeEntities: 'utf8' })

function dropNoise(root: Document) {
  for (const node of findAll((element) => DROP.has(element.name.toLowerCase()), root.children)) removeElement(node)
  const walk = (parent: ParentNode) => {
    for (const child of [...parent.children]) {
      if (child.type === 'comment' || child.type === 'directive') removeElement(child)
      else if (hasChildren(child)) walk(child)
    }
  }
  walk(root)
}

function isQuoteElement(node: Element) {
  const name = classes(node)
  const id = (node.attribs.id ?? '').toLowerCase()
  if (node.name === 'blockquote') return node.attribs.type === 'cite' || /quote|cite/.test(name) || Boolean(node.attribs.cite)
  if (
    /(^|\s)(gmail_quote|gmail_quote_container|gmail_extra|yahoo_quoted|protonmail_quote|tutanota_quote|moz-cite-prefix|zmail_extra|solva-quote|ms-outlook-mobile-reference-message|front-blockquote|mail-quote|zimbra_quote)(\s|$)/.test(
      name,
    )
  )
    return true
  if (/(^|_)(divrplyfwdmsg|appendonsend|olk_src_body_section|reply-intro|mail-editor-reference-message-container|orc-full-body)$/.test(id))
    return true
  if (node.attribs.name?.toLowerCase() === 'quote') return true
  const style = (node.attribs.style ?? '').toLowerCase()
  return /border-top:\s*solid\s*#?(b5c4df|e1e1e1)/.test(style) && HEADER_START.test(content(node))
}

function isQuoteIntro(value: string) {
  if (!value || value.length > 420) return false
  return INTRO.test(value) || INTRO_BY_NAME.test(value) || RULER.test(value) || isHeaderBlock(value)
}

function findQuote(root: Document): ChildNode | null {
  const visit = (parent: ParentNode): ChildNode | null => {
    for (const child of parent.children) {
      if (isTag(child)) {
        if (isQuoteElement(child)) return child
        const value = content(child)
        if (value && isQuoteIntro(value)) return child
        const inner = visit(child)
        if (inner) return inner
      } else if (isText(child) && isQuoteIntro(clean(child.data))) {
        return child
      }
    }
    return null
  }
  return visit(root)
}

function detachFrom(start: ChildNode, root: Document) {
  const taken: ChildNode[] = []
  let node: ChildNode | null = start
  let parent = start.parent
  while (node) {
    const next: ChildNode | null = node.nextSibling as ChildNode | null
    removeElement(node)
    taken.push(node)
    node = next
  }
  while (parent && parent !== root) {
    let sibling = (parent as Element).nextSibling as ChildNode | null
    const upper = (parent as Element).parent
    while (sibling) {
      const next = sibling.nextSibling as ChildNode | null
      removeElement(sibling)
      taken.push(sibling)
      sibling = next
    }
    parent = upper
  }
  return taken
}

const hasImages = (nodes: ChildNode[]) => findAll((element) => element.name === 'img', nodes).length > 0
const isSignature = (node: ChildNode) => (isTag(node) && classes(node).includes('signature')) || /^--(\s|$)/.test(content(node))

function attach(nodes: ChildNode[]) {
  const holder = new Document([])
  for (const node of nodes) DomUtils.appendChild(holder, node)
  return holder
}

function splitQuote(html: string, root: Document): { visible: Document; quoted: Document | null } {
  const start = findQuote(root)
  if (!start) return { visible: root, quoted: null }
  const whole = () => {
    const again = parseDocument(html)
    dropNoise(again)
    return { visible: again, quoted: null }
  }
  if (FORWARD.test(content(start).slice(0, 200))) return whole()
  const taken = detachFrom(start, root)
  const before = content(root)
  const isQuoted = (node: ChildNode, index: number) =>
    index === 0 || (isTag(node) && (isQuoteElement(node) || findAll((element) => element.name === 'blockquote', [node]).length > 0))
  const explicit = isTag(start) && start.name !== 'blockquote' && isQuoteElement(start) && !classes(start).includes('moz-cite-prefix')
  const rest = explicit ? [] : taken.filter((node, index) => !isQuoted(node, index))
  const hasQuoteBlock = taken.some((node) => isTag(node) && findAll((element) => element.name === 'blockquote', [node]).length > 0)
  const written = rest.filter((node) => content(node))
  const trailing = hasQuoteBlock && !(written[0] && isSignature(written[0])) ? written.map(content).join('') : ''
  const lastQuote = taken.findLastIndex(isQuoted)
  if (trailing && taken.some((node, index) => index < lastQuote && written.includes(node))) return whole()
  if (!before && !hasImages(root.children)) {
    if (!trailing) return whole()
    const quoted = taken.filter((node, index) => isQuoted(node, index))
    return { visible: attach(rest), quoted: attach(quoted) }
  }
  if (trailing.length > 1) return whole()
  return { visible: root, quoted: attach(taken) }
}

function isRich(root: Document) {
  const tables = findAll((element) => element.name === 'table', root.children)
  const styled = findAll((element) => {
    const style = (element.attribs.style ?? '').toLowerCase()
    const color = element.attribs.bgcolor ?? /background(?:-color)?:\s*([^;]+)/.exec(style)?.[1] ?? ''
    return Boolean(color) && !/^\s*(#fff(fff)?|white|transparent|none|inherit|initial|rgb\(255,\s*255,\s*255\))\s*$/i.test(color)
  }, root.children)
  const nested = tables.filter((table) => findAll((element) => element.name === 'table', table.children).length > 0)
  return nested.length > 0 || (tables.length > 0 && styled.length > 0) || styled.length > 3
}

const SCHEMES = ['http', 'https', 'mailto', 'tel']

const safeHref = (value: string | undefined): sanitize.Attributes =>
  /^\s*(https?:\/\/|mailto:|tel:)/i.test(value ?? '') ? { href: value!.trim() } : {}

const link: sanitize.Transformer = (_tag, attribs) => ({
  tagName: 'a',
  attribs: { ...safeHref(attribs.href), target: '_blank', rel: 'noopener noreferrer nofollow' },
})

interface Images {
  remote: number
  resolve: (cid: string) => string | null
}

const isTiny = (attribs: sanitize.Attributes) =>
  [attribs.width, attribs.height].some((value) => value !== undefined && Number.parseInt(value, 10) <= 2) ||
  /(?:^|;)\s*(?:max-)?(?:width|height)\s*:\s*[0-2](?:px)?\s*(?:;|$)|display\s*:\s*none/i.test(attribs.style ?? '')

const decodeCid = (value: string) => {
  try {
    return decodeURIComponent(value).replace(/^<|>$/g, '')
  } catch {
    return value
  }
}

function image(images: Images, keepStyle: boolean): sanitize.Transformer {
  return (_tag, attribs) => {
    const source = (attribs.src ?? '').trim()
    const base: sanitize.Attributes = { alt: attribs.alt ?? '' }
    if (keepStyle) {
      for (const key of ['style', 'width', 'height', 'align', 'border']) if (attribs[key]) base[key] = attribs[key]
    }
    if (/^cid:/i.test(source)) {
      const url = images.resolve(decodeCid(source.slice(4)))
      return url ? { tagName: 'img', attribs: { ...base, src: url } } : { tagName: 'span', attribs: {} }
    }
    if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(source) || source.startsWith('/api/attachments/')) {
      return { tagName: 'img', attribs: { ...base, src: source } }
    }
    if (/^https?:\/\//i.test(source)) {
      if (isTiny(attribs)) return { tagName: 'span', attribs: {} }
      images.remote++
      return { tagName: 'img', attribs: { ...base, 'data-src': source } }
    }
    return { tagName: 'span', attribs: {} }
  }
}

const SIMPLE_TAGS = [
  'p',
  'div',
  'br',
  'a',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'strike',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'h1',
  'h2',
  'h3',
  'h4',
  'hr',
  'img',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'span',
  'sub',
  'sup',
]

function simplify(html: string, images: Images) {
  const cleaned = sanitize(html, {
    allowedTags: SIMPLE_TAGS,
    allowedAttributes: {
      a: ['href', 'target', 'rel'],
      img: ['src', 'alt', 'data-src'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
      ol: ['start'],
      span: ['data-mention'],
    },
    allowedSchemes: SCHEMES,
    allowedSchemesByTag: { img: ['data', 'http', 'https'] },
    allowProtocolRelative: false,
    transformTags: {
      a: link,
      img: image(images, false),
      p: (tagName, attribs) => ({ tagName: /mso|x_mso/i.test(attribs.class ?? '') ? 'div' : tagName, attribs: {} }),
      h5: 'h4',
      h6: 'h4',
      section: 'div',
      article: 'div',
      center: 'div',
      address: 'div',
    },
  })
  return tidy(cleaned)
}

const isEmpty = (node: ChildNode): boolean => {
  if (isText(node)) return !clean(node.data)
  if (!isTag(node)) return true
  if (['img', 'hr', 'td', 'th', 'table'].includes(node.name)) return false
  if (node.name === 'br') return true
  return node.children.every(isEmpty)
}

function trimEdge(parent: ParentNode, end: boolean) {
  for (;;) {
    const child = end ? parent.children.at(-1) : parent.children[0]
    if (!child) return
    if (isEmpty(child)) {
      removeElement(child)
      continue
    }
    if (isTag(child) && hasChildren(child) && !['table', 'pre'].includes(child.name)) trimEdge(child, end)
    return
  }
}

function tidy(html: string) {
  const root = parseDocument(html)
  const spans = findAll((element) => element.name === 'span' && !Object.keys(element.attribs).length, root.children)
  for (const span of spans.reverse()) {
    for (const child of [...span.children]) DomUtils.prepend(span, child)
    removeElement(span)
  }
  const collapse = (parent: ParentNode) => {
    let gap = 0
    for (const child of [...parent.children]) {
      const breaks = isTag(child) && (child.name === 'br' || BLOCKS.has(child.name)) && isEmpty(child)
      if (breaks) {
        gap++
        if (gap > (isTag(child) && child.name === 'br' ? 2 : 1)) removeElement(child)
      } else if (isText(child) && !clean(child.data)) {
        continue
      } else {
        gap = 0
        if (isTag(child) && child.name !== 'pre') collapse(child)
      }
    }
  }
  collapse(root)
  trimEdge(root, false)
  trimEdge(root, true)
  return serialize(root).trim()
}

function sanitizeRich(html: string, images: Images) {
  return sanitize(html, {
    allowedTags: [
      ...SIMPLE_TAGS,
      'h5',
      'h6',
      'font',
      'center',
      'small',
      'big',
      'tfoot',
      'caption',
      'colgroup',
      'col',
      'dl',
      'dt',
      'dd',
      'figure',
      'figcaption',
      'section',
      'article',
      'header',
      'footer',
      'address',
    ],
    allowedAttributes: {
      '*': ['style', 'align', 'valign', 'width', 'height', 'bgcolor', 'dir', 'lang'],
      a: ['href', 'target', 'rel', 'style'],
      img: ['src', 'alt', 'data-src', 'style', 'width', 'height', 'align', 'border'],
      font: ['color', 'face', 'size'],
      table: ['border', 'cellpadding', 'cellspacing', 'role'],
      td: ['colspan', 'rowspan', 'background'],
      th: ['colspan', 'rowspan'],
      ol: ['start', 'type'],
    },
    allowedSchemes: SCHEMES,
    allowedSchemesByTag: { img: ['data', 'http', 'https'] },
    allowProtocolRelative: false,
    parseStyleAttributes: false,
    transformTags: {
      a: (_tag, { href, ...attribs }) => ({
        tagName: 'a',
        attribs: { ...attribs, ...safeHref(href), target: '_blank', rel: 'noopener noreferrer nofollow' },
      }),
      img: image(images, true),
    },
  })
}

export interface CleanMail {
  html: string
  quoted: string | null
  original: string | null
  remoteImages: number
}

export function cleanIncoming(html: string, resolve: Images['resolve'] = () => null): CleanMail {
  const root = parseDocument(html)
  dropNoise(root)
  const { visible, quoted } = splitQuote(html, root)
  const images: Images = { remote: 0, resolve }
  const rich = isRich(visible)
  const simple = simplify(serialize(visible), images)
  const quote = quoted ? simplify(serialize(quoted), { remote: 0, resolve }) : null
  return {
    html: simple,
    quoted: quote || null,
    original: rich ? sanitizeRich(html, { remote: 0, resolve }) : null,
    remoteImages: images.remote,
  }
}

const LINK = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]}])|([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi

function linkify(value: string) {
  let output = ''
  let last = 0
  for (const match of value.matchAll(LINK)) {
    const found = match[0]
    output += escapeHtml(value.slice(last, match.index))
    const href = match[1] ? found : `mailto:${found}`
    output += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(found)}</a>`
    last = match.index + found.length
  }
  return output + escapeHtml(value.slice(last))
}

export function textToHtml(value: string) {
  return value
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .filter((part) => part.trim())
    .map(
      (part) =>
        `<p>${part
          .split('\n')
          .map((line) => linkify(line.trimEnd()))
          .join('<br>')}</p>`,
    )
    .join('')
}

export function cleanText(value: string): CleanMail {
  const lines = value.replace(/\r\n?/g, '\n').split('\n')
  let start = -1
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!.trim()
    if (!line) continue
    const pair = `${line} ${lines[index + 1]?.trim() ?? ''}`.trim()
    const block = lines.slice(index, index + 7).join('\n')
    if (FORWARD.test(line)) break
    if (RULER.test(line) || INTRO.test(line) || INTRO_BY_NAME.test(line)) start = index
    else if (/^(am|on|le|el|il|op)\s/i.test(line) && INTRO.test(pair)) start = index
    else if (isHeaderBlock(block)) start = index
    else if (line.startsWith('>')) start = index
    if (start >= 0) break
  }
  const whole = { html: textToHtml(value), quoted: null, original: null, remoteImages: 0 }
  if (start < 0) return whole
  const before = lines.slice(0, start).join('\n').trim()
  const after = lines.slice(start)
  const marked = after.some((line) => line.trim().startsWith('>'))
  const introLength = after.findIndex((line) => line.trim().startsWith('>'))
  const trailing = marked
    ? after
        .slice(Math.max(introLength, 0))
        .filter((line) => line.trim() && !line.trim().startsWith('>'))
        .join('\n')
        .trim()
    : ''
  if (before && !trailing) {
    return { ...whole, html: textToHtml(before), quoted: textToHtml(after.map((line) => line.replace(/^\s*(>\s?)+/, '')).join('\n')) }
  }
  const answered = after.findIndex((line, index) => index >= introLength && line.trim() && !line.trim().startsWith('>'))
  const interleaved = answered >= 0 && after.slice(answered).some((line) => line.trim().startsWith('>'))
  if (!before && trailing && !interleaved) {
    const quoted = after.filter((line) => line.trim().startsWith('>')).map((line) => line.replace(/^\s*(>\s?)+/, ''))
    return { ...whole, html: textToHtml(trailing), quoted: textToHtml(quoted.join('\n')) }
  }
  return whole
}

export function cleanOutgoing(html: string) {
  const cleaned = sanitize(html, {
    allowedTags: [
      'p',
      'br',
      'a',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'ul',
      'ol',
      'li',
      'blockquote',
      'pre',
      'code',
      'h2',
      'h3',
      'hr',
      'img',
      'span',
      'div',
    ],
    allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt'], span: ['data-mention'], ol: ['start'] },
    allowedSchemes: SCHEMES,
    allowedSchemesByTag: { img: [] },
    allowProtocolRelative: false,
    transformTags: { a: link },
    exclusiveFilter: (frame) => frame.tag === 'img' && !/^\/api\/attachments\/[\w-]+$/.test(frame.attribs.src ?? ''),
  })
  const root = parseDocument(cleaned)
  trimEdge(root, true)
  return serialize(root).trim()
}

export function htmlToText(html: string) {
  const root = parseDocument(html)
  dropNoise(root)
  let output = ''
  const breakLine = (count: number) => {
    const trailing = /\n*$/.exec(output)?.[0].length ?? 0
    if (output) output += '\n'.repeat(Math.max(0, count - trailing))
  }
  const walk = (node: ChildNode, prefix: string, pre: boolean, order: { index: number } | null) => {
    if (isText(node)) {
      const value = pre ? node.data : node.data.replace(/[\s\u00a0]+/g, ' ')
      output += /\s$/.test(output) && !pre ? value.trimStart() : value
      return
    }
    if (!isTag(node)) return
    const name = node.name
    if (name === 'br') {
      output = `${output.replace(/[ \t]+$/, '')}\n`
      return
    }
    if (name === 'hr') {
      breakLine(2)
      output += '---'
      breakLine(2)
      return
    }
    if (name === 'img') {
      if (node.attribs.alt) output += `[${node.attribs.alt}]`
      return
    }
    if (name === 'li') {
      breakLine(1)
      output += `${prefix}${order ? `${order.index++}.` : '-'} `
      for (const child of node.children) walk(child, `${prefix}  `, pre, null)
      breakLine(1)
      return
    }
    if (name === 'blockquote') {
      breakLine(2)
      const before = output
      output = ''
      for (const child of node.children) walk(child, '', pre, null)
      const quote = output
        .trim()
        .split('\n')
        .map((line) => `> ${line}`.trimEnd())
        .join('\n')
      output = before + quote
      breakLine(2)
      return
    }
    if (name === 'a') {
      const start = output.length
      for (const child of node.children) walk(child, prefix, pre, order)
      const label = output.slice(start).trim()
      const href = (node.attribs.href ?? '').replace(/^mailto:/i, '')
      if (href && label && href !== label && !href.startsWith('#')) output += ` (${href})`
      return
    }
    const block = BLOCKS.has(name)
    const space = ['p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'pre', 'table'].includes(name) ? 2 : 1
    if (block) breakLine(prefix ? 1 : space)
    const list = name === 'ol' ? { index: Number(node.attribs.start ?? 1) } : null
    for (const child of node.children) walk(child, prefix, pre || name === 'pre', list)
    if (name === 'td' || name === 'th') output += '  '
    if (block) breakLine(prefix ? 1 : space)
  }
  for (const child of root.children) walk(child, '', false, null)
  return output
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export const excerpt = (value: string, length = 200) => {
  const flat = clean(value).replace(/\s+/g, ' ')
  return flat.length > length ? `${flat.slice(0, length - 1).trimEnd()}…` : flat
}

export function mapImages(html: string, map: (source: string) => string | null) {
  const root = parseDocument(html)
  for (const node of findAll((element) => element.name === 'img', root.children)) {
    const next = map(node.attribs.src ?? '')
    if (next === null) replaceElement(node, new Text(''))
    else node.attribs.src = next
  }
  return serialize(root)
}
