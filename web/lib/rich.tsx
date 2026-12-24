import { locale, pattern, type Values } from '#shared/text.ts'
import { Fragment, type ReactNode } from 'react'

type Part = ReactNode | ((text: string) => ReactNode)

export const nodes = (text: string, parts: Record<string, Part>) =>
  text.split(/(<\w+>[^<]*<\/\w+>|\{\w+\})/).map((piece, index) => {
    const [, tag = '', inner = ''] = /^<(\w+)>([^<]*)</.exec(piece) ?? []
    const part = parts[tag || piece.slice(1, -1)]
    return (
      <Fragment key={index}>{part === undefined || index % 2 === 0 ? piece : typeof part === 'function' ? part(inner) : part}</Fragment>
    )
  })

export const rich = (text: string, parts: Record<string, Part>) => nodes(pattern(text), parts)

export const enumerate = (items: ReactNode[]) =>
  new Intl.ListFormat(locale(), { type: 'conjunction' })
    .formatToParts(items.map((_, index) => String(index)))
    .map(({ type, value }, index) => <Fragment key={index}>{type === 'element' ? items[Number(value)] : value}</Fragment>)

const OPEN = '\u0001'
const CLOSE = '\u0002'

export const marked = (text: string, values: Values = {}) =>
  pattern(text)
    .replaceAll('<b>', OPEN)
    .replaceAll('</b>', CLOSE)
    .replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match))

export const unmarked = (text: string) => text.replaceAll(OPEN, '').replaceAll(CLOSE, '')

export const Marked = ({ text }: { text: string }) =>
  text.split(new RegExp(`[${OPEN}${CLOSE}]`)).map((part, index) =>
    index % 2 ? (
      <span key={index} className="font-medium text-fg">
        {part}
      </span>
    ) : (
      part
    ),
  )
