import { addCatalog, type Language } from '../shared/text.ts'
import { en } from '../shared/languages/en.ts'

addCatalog('en', en)

let spoken: Language | undefined

export const currentLanguage = () => spoken

export function speak<T>(language: Language, work: () => T): T {
  const before = spoken
  const quiet = () => {
    spoken = before
  }
  spoken = language
  let result: T
  try {
    result = work()
  } catch (error) {
    quiet()
    throw error
  }
  if (result instanceof Promise) void result.then(quiet, quiet)
  else quiet()
  return result
}
