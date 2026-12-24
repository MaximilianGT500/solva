import { addCatalog, isLanguage, matchLanguage, useLanguage, useRegion, type Catalog, type Language } from '#shared/text.ts'

const KEY = 'solva:language'
const CHOSEN = 'solva:language-chosen'
const PUBLIC = /^\/(kontakt|bewerten|hilfe)(\/|$)/

const catalogs: Record<Exclude<Language, 'de'>, () => Promise<Catalog>> = {
  en: async () => (await import('#shared/languages/en.ts')).en,
}

function remembered() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

function choose(): Language {
  const page = document.documentElement.lang
  const house = isLanguage(page) ? page : 'de'
  if (PUBLIC.test(location.pathname)) return matchLanguage([new URLSearchParams(location.search).get('lang') ?? '']) ?? house
  const saved = remembered()
  return isLanguage(saved) ? saved : (matchLanguage(navigator.languages) ?? house)
}

export async function loadLanguage() {
  const language = choose()
  if (language !== 'de') addCatalog(language, await catalogs[language]())
  useLanguage(() => language)
  useRegion((wanted) => navigator.languages.find((tag) => tag.startsWith(`${wanted}-`)) ?? { de: 'de-DE', en: 'en-GB' }[wanted])
  document.documentElement.lang = language
  return language
}

export function switchLanguage(language: Language, chosen = false) {
  try {
    localStorage.setItem(KEY, language)
    if (chosen) localStorage.setItem(CHOSEN, language)
    else localStorage.removeItem(CHOSEN)
  } catch {
    return
  }
  location.reload()
}

export function chosenLanguage(): Language | null {
  try {
    const chosen = localStorage.getItem(CHOSEN)
    return isLanguage(chosen) ? chosen : null
  } catch {
    return null
  }
}
