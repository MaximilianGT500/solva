import { isLanguage, type Language } from '../shared/text.ts'
import { resolve } from 'node:path'

const flag = (value: string | undefined) => value === '1' || value === 'true'
const demo = flag(process.env.DEMO) || process.argv.includes('--demo')

const wanted = process.env.DEFAULT_LANGUAGE?.slice(0, 2).toLowerCase()

export const config = {
  language: (isLanguage(wanted) ? wanted : 'de') as Language,
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dataDir: resolve(process.env.DATA_DIR || (demo ? 'data-demo' : 'data')),
  webDir: resolve(process.env.WEB_DIR || 'dist'),
  publicUrl: (process.env.PUBLIC_URL ?? '').replace(/\/+$/, ''),
  secret: process.env.APP_SECRET || process.env.SECRET || '',
  trustProxy: flag(process.env.TRUST_PROXY),
  maxUpload: Number(process.env.MAX_UPLOAD_MB || 25) * 1024 * 1024,
  demo,
}
