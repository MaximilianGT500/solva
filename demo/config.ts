import type { Language } from '../shared/text.ts'

export const config = {
  language: 'de' as Language,
  port: 0,
  host: '',
  dataDir: '',
  webDir: '',
  publicUrl: '',
  secret: '',
  trustProxy: false,
  maxUpload: 25 * 1024 * 1024,
  demo: true,
}
