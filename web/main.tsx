import { loadLanguage } from '@/lib/language.ts'

await loadLanguage()
await import('@/app.tsx')
