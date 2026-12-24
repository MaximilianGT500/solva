export const LANGUAGES = {
  de: { name: 'Deutsch', locale: 'de-DE' },
  en: { name: 'English', locale: 'en-GB' },
} as const

export type Language = keyof typeof LANGUAGES
export type Values = Record<string, string | number>
type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }
export type Catalog = Record<string, string | Forms>

export const languageIds = Object.keys(LANGUAGES) as Language[]
export const isLanguage = (value: unknown): value is Language => typeof value === 'string' && Object.hasOwn(LANGUAGES, value)

export const matchLanguage = (wanted: readonly string[]) =>
  wanted.map((tag) => tag.trim().slice(0, 2).toLowerCase()).find(isLanguage) ?? null

const catalogs: Partial<Record<Language, Catalog>> = {}
let current: () => Language = () => 'de'
let regional: (language: Language) => string = (language) => LANGUAGES[language].locale

export const addCatalog = (language: Language, catalog: Catalog) => {
  catalogs[language] = catalog
}
export const useLanguage = (read: () => Language) => {
  current = read
}
export const useRegion = (read: (language: Language) => string) => {
  regional = read
}
export const language = () => current()
export const locale = () => regional(current())

const cache = new Map<string, unknown>()

export function cached<T>(name: string, create: (locale: string) => T): T {
  const tag = locale()
  const key = `${tag} ${name}`
  if (!cache.has(key)) cache.set(key, create(tag))
  return cache.get(key) as T
}

const whole = () => cached('number', (tag) => new Intl.NumberFormat(tag))
const rules = () => cached('plural', (tag) => new Intl.PluralRules(tag))

const source = (text: string) => text.replace(/\|[^|]*$/, '')
const fill = (text: string, values: Values | undefined) =>
  values ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match)) : text

function find(text: string, amount?: number) {
  const entry = catalogs[current()]?.[text]
  if (entry === undefined || typeof entry === 'string') return entry
  return (amount === undefined ? undefined : entry[rules().select(amount)]) ?? entry.other
}

export const msg = (text: string) => text
export const pattern = (text: string) => find(text) ?? source(text)
export const t = (text: string, values?: Values) => fill(pattern(text), values)

export const plural = (amount: number, one: string, many: string, values?: Values) =>
  fill(find(many, amount) ?? source(amount === 1 ? one : many), { n: whole().format(amount), ...values })

export const count = (amount: number, one: string, many: string, values?: Values) => plural(amount, `{n} ${one}`, `{n} ${many}`, values)

export const labels = <K extends string>(texts: Record<K, string>): Record<K, string> =>
  Object.defineProperties(
    {} as Record<K, string>,
    Object.fromEntries(Object.entries<string>(texts).map(([key, text]) => [key, { enumerable: true, get: () => t(text) }])),
  )

export const translated = <const T extends readonly object[], K extends string>(list: T, ...keys: K[]): T =>
  list.map((entry) =>
    Object.defineProperties(
      { ...entry },
      Object.fromEntries(
        keys
          .filter((key) => key in entry)
          .map((key) => {
            const text = (entry as Record<string, unknown>)[key] as string
            return [key, { enumerable: true, get: () => t(text) }]
          }),
      ),
    ),
  ) as unknown as T

export const listed = (items: string[], type: 'conjunction' | 'disjunction' = 'conjunction') =>
  cached(type, (tag) => new Intl.ListFormat(tag, { type })).format(items)
