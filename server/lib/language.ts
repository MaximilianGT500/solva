import { AsyncLocalStorage } from 'node:async_hooks'
import { en } from '../../shared/languages/en.ts'
import { addCatalog, type Language } from '../../shared/text.ts'

addCatalog('en', en)

const spoken = new AsyncLocalStorage<Language>()

export const currentLanguage = () => spoken.getStore()
export const speak = <T>(language: Language, work: () => T): T => spoken.run(language, work)
