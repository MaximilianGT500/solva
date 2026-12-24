import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import { en } from '../shared/languages/en.ts'
import { addCatalog, count, matchLanguage, plural, t, useLanguage, type Catalog } from '../shared/text.ts'
import { currentLanguage, speak } from '../server/lib/language.ts'

interface Node {
  type: string
  [key: string]: unknown
}

const root = join(import.meta.dirname, '..')
const SIMPLE = new Set(['t', 'msg', 'rich', 'marked', 'pattern'])
const catalogs: Record<string, Catalog> = { en }

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && 'type' in value

function leaves(value: unknown): string[] {
  if (!isNode(value)) return []
  if (value.type === 'Literal') return typeof value.value === 'string' ? [value.value] : []
  if (value.type === 'ConditionalExpression') return [...leaves(value.consequent), ...leaves(value.alternate)]
  if (value.type === 'LogicalExpression') return [...leaves(value.left), ...leaves(value.right)]
  if (value.type === 'TSAsExpression') return leaves(value.expression)
  return []
}

const propertiesOf = (value: unknown) => (isNode(value) ? ((value.properties as Node[] | undefined) ?? []) : [])

function read(call: Node, add: (text: string, plural?: boolean) => void) {
  const name = (call.callee as Node).name as string
  const args = call.arguments as Node[]
  if (SIMPLE.has(name)) leaves(args[0]).forEach((text) => add(text))
  if (name === 'plural') leaves(args[2]).forEach((text) => add(text, true))
  if (name === 'count') leaves(args[2]).forEach((text) => add(`{n} ${text}`, true))
  if (name === 'labels') for (const entry of propertiesOf(args[0])) leaves(entry.value).forEach((text) => add(text))
  if (name === 'translated') {
    const keys = args.slice(1).flatMap(leaves)
    const list = (args[0]!.elements as Node[] | undefined) ?? []
    for (const entry of list.flatMap(propertiesOf)) {
      if (keys.includes((entry.key as Node).name as string)) leaves(entry.value).forEach((text) => add(text))
    }
  }
}

function collect() {
  const texts = new Map<string, boolean>()
  const add = (text: string, many = false) => texts.set(text, many || (texts.get(text) ?? false))
  const visit = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!isNode(value)) return
    if (value.type === 'CallExpression' && (value.callee as Node).type === 'Identifier') read(value, add)
    Object.values(value).forEach(visit)
  }
  for (const folder of ['web', 'server', 'shared', 'demo']) {
    for (const file of readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })) {
      const path = join(root, folder, file)
      if (!/\.tsx?$/.test(file) || /(^|\/)(dist|languages)\/|\/text\.ts$|rich\.tsx$/.test(path.slice(root.length))) continue
      visit(parseSync(path, readFileSync(path, 'utf8')).program)
    }
  }
  return texts
}

const holes = (text: string) => [...new Set(text.match(/\{\{?[\w.]+\}?\}/g))].filter((hole) => hole !== '{n}').sort()
const tags = (text: string) => (text.match(/<[^>]+>/g) ?? []).sort()

describe.each(Object.entries(catalogs))('Sprache %s', (_name, catalog) => {
  const texts = collect()

  it('übersetzt jeden Text und enthält nichts Überflüssiges', () => {
    expect([...texts.keys()].filter((text) => !(text in catalog))).toEqual([])
    expect(Object.keys(catalog).filter((text) => !texts.has(text))).toEqual([])
  })

  it('kennt Einzahl und Mehrzahl, wo der Text sie braucht', () => {
    expect([...texts].filter(([text, many]) => many !== (typeof catalog[text] === 'object')).map(([text]) => text)).toEqual([])
  })

  it('behält Platzhalter und Auszeichnungen', () => {
    const broken = Object.entries(catalog).filter(([text, entry]) =>
      (typeof entry === 'string' ? [entry] : Object.values(entry)).some(
        (translation) => String(holes(translation)) !== String(holes(text)) || String(tags(translation)) !== String(tags(text)),
      ),
    )
    expect(broken.map(([text]) => text)).toEqual([])
  })
})

describe('Sprachwahl', () => {
  afterEach(() => useLanguage(() => 'de'))

  it('übersetzt mit Zahlen und fällt sonst auf Deutsch zurück', () => {
    addCatalog('en', en)
    expect(count(2, 'Ticket', 'Tickets')).toBe('2 Tickets')
    useLanguage(() => 'en')
    expect(count(1, 'Ticket', 'Tickets')).toBe('1 ticket')
    expect(plural(1, 'Ticket gelöst', '{n} Tickets gelöst')).toBe('Ticket solved')
    expect(t('An {name}', { name: 'Lea' })).toBe('To Lea')
    expect(t('Unübersetzt {x}', { x: 1 })).toBe('Unübersetzt 1')
  })

  it('findet die Sprache des Browsers', () => {
    expect(matchLanguage(['fr-FR', 'en-US;q=0.8'])).toBe('en')
    expect(matchLanguage(['xx'])).toBeNull()
  })

  it('gilt auf dem Server nur für die laufende Anfrage', async () => {
    const inside = await speak('en', async () => {
      await new Promise((done) => setTimeout(done, 1))
      return currentLanguage()
    })
    expect(inside).toBe('en')
    expect(currentLanguage()).toBeUndefined()
  })
})
