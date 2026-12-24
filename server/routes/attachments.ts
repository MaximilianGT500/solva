import { getMimeType } from 'hono/utils/mime'
import { t } from '../../shared/text.ts'
import type { AttachmentInfo } from '../../shared/types.ts'
import { config } from '../config.ts'
import { db } from '../db/index.ts'
import type { AttachmentRow } from '../db/rows.ts'
import { randomToken } from '../lib/crypto.ts'
import { HttpError, notFound } from '../lib/http.ts'
import { storage } from '../lib/storage.ts'
import { disposition, router, type Ctx } from './context.ts'

export const attachments = router()

const INLINE =
  /^(?:image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)|application\/pdf|audio\/[\w.+-]+|video\/[\w.+-]+|text\/plain)$/

function cleanName(name: string) {
  const base = name
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  if (base.length <= 150) return base || t('Datei')
  const ending = /\.[^.]{1,12}$/.exec(base)?.[0] ?? ''
  return base.slice(0, 150 - ending.length) + ending
}

function cleanMime(type: string, name: string) {
  const found = (type.split(';')[0] ?? '').trim().toLowerCase() || (getMimeType(name)?.split(';')[0] ?? '')
  return /^[a-z0-9][\w.+-]*\/[\w.+-]+$/.test(found) && found.length <= 100 ? found : 'application/octet-stream'
}

export async function readForm(c: Ctx) {
  try {
    return await c.req.formData()
  } catch {
    throw new HttpError(400, t('Die Anfrage enthält kein gültiges Formular.'))
  }
}

export async function storeFiles(entries: FormDataEntryValue[], userId: number | null, most: number): Promise<AttachmentInfo[]> {
  const files = entries.filter((entry) => entry instanceof File).filter((file) => file.name || file.size)
  if (files.length > most) throw new HttpError(422, t('Höchstens {most} Dateien auf einmal.', { most }))
  const large = files.find((file) => file.size > config.maxUpload)
  if (large) {
    throw new HttpError(
      413,
      t('„{name}“ ist zu groß. Erlaubt sind {round} MB pro Datei.', {
        name: cleanName(large.name),
        round: Math.round(config.maxUpload / 1024 / 1024),
      }),
    )
  }
  const stored: AttachmentInfo[] = []
  for (const file of files) {
    const hash = await storage.put(new Uint8Array(await file.arrayBuffer()))
    const name = cleanName(file.name)
    const info = { id: randomToken(18), name, mime: cleanMime(file.type, name), size: file.size, inline: false }
    db.insert('attachments', { ...info, hash, user_id: userId, created_at: Date.now() })
    stored.push(info)
  }
  return stored
}

attachments.post('/', async (c) => {
  const stored = await storeFiles((await readForm(c)).getAll('file'), c.get('user').id, 20)
  if (!stored.length) throw new HttpError(422, t('Wähle mindestens eine Datei aus.'))
  return c.json(stored)
})

function policy(mime: string) {
  const base = "default-src 'none'; style-src 'unsafe-inline'"
  if (mime === 'application/pdf') return `${base}; object-src 'self'`
  if (/^(audio|video)\//.test(mime)) return `${base}; media-src 'self'`
  return mime.startsWith('image/') ? `sandbox; ${base}; img-src 'self'` : `sandbox; ${base}`
}

function contentType(mime: string, data: Uint8Array) {
  if (mime !== 'text/plain') return mime
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(data)
    return 'text/plain; charset=utf-8'
  } catch {
    return 'text/plain; charset=windows-1252'
  }
}

function byteRange(header: string | undefined, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return { start, end, valid: start <= end && start < size }
}

export async function sendAttachment(c: Ctx, id: string) {
  const row = db.get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', id)
  if (!row) throw notFound(t('Der Anhang'))
  const data = await storage.get(row.hash).catch(() => null)
  if (!data) throw new HttpError(404, t('Die Datei fehlt auf dem Server. Prüfe den Ordner mit den Anhängen.'))
  const harmless = INLINE.test(row.mime)
  c.header('Content-Type', harmless ? contentType(row.mime, data) : 'application/octet-stream')
  c.header('Content-Disposition', disposition(harmless && !c.req.query('download') ? 'inline' : 'attachment', row.name))
  c.header('Content-Security-Policy', harmless ? policy(row.mime) : "sandbox; default-src 'none'")
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Cache-Control', 'private, max-age=604800, immutable')
  c.header('Accept-Ranges', 'bytes')
  const size = data.byteLength
  const range = byteRange(c.req.header('range'), size)
  if (!range) {
    c.header('Content-Length', String(size))
    return c.body(data as Uint8Array<ArrayBuffer>)
  }
  if (!range.valid) {
    c.header('Content-Range', `bytes */${size}`)
    return c.body(null, 416)
  }
  const part = data.subarray(range.start, range.end + 1) as Uint8Array<ArrayBuffer>
  c.header('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
  c.header('Content-Length', String(part.byteLength))
  return c.body(part, 206)
}

attachments.get('/:id', (c) => sendAttachment(c, c.req.param('id')))
