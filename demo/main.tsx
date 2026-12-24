import { loadLanguage } from '@/lib/language.ts'
import { config } from './config.ts'

config.language = await loadLanguage()
await import('./start.tsx')
