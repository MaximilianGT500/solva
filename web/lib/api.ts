import { language, t } from '#shared/text.ts'
import type { AttachmentInfo, LiveEvent } from '#shared/types.ts'

export class ApiError extends Error {
  status: number
  fields: Record<string, string>

  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

type Listener = (event: LiveEvent) => void

interface Platform {
  fetch: (path: string, init?: RequestInit) => Promise<Response>
  fileUrl: (id: string, download?: boolean) => string
  stream: (listener: Listener, onOpen: () => void, onDrop: () => void) => () => void
  save: (blob: Blob, name: string) => void
}

const platform: Platform = {
  fetch: (path, init) => fetch(path, init),
  fileUrl: (id, download) => `/api/attachments/${id}${download ? '?download=1' : ''}`,
  stream(listener, onOpen, onDrop) {
    const source = new EventSource('/api/stream')
    source.onopen = onOpen
    source.onerror = onDrop
    source.onmessage = (message) => listener(JSON.parse(message.data as string) as LiveEvent)
    return () => source.close()
  },
  save(blob, name) {
    const url = URL.createObjectURL(blob)
    Object.assign(document.createElement('a'), { href: url, download: name }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  },
}

export const usePlatform = (parts: Partial<Platform>) => Object.assign(platform, parts)
export const fileUrl: Platform['fileUrl'] = (id, download) => platform.fileUrl(id, download)
export const saveFile: Platform['save'] = (blob, name) => platform.save(blob, name)
export const openStream: Platform['stream'] = (...args) => platform.stream(...args)

let onUnauthorized = () => {}
export const whenUnauthorized = (handler: () => void) => {
  onUnauthorized = handler
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const form = body instanceof FormData
  let response: Response
  try {
    response = await platform.fetch(`/api${path}`, {
      method,
      ...(signal ? { signal } : {}),
      ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
      headers: {
        accept: 'application/json',
        'accept-language': language(),
        ...(body === undefined || form ? {} : { 'content-type': 'application/json' }),
      },
    })
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new ApiError(0, t('Keine Verbindung zum Server. Prüfe dein Netzwerk und versuch es erneut.'))
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string; fields?: Record<string, string> }) | null
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) onUnauthorized()
    throw new ApiError(response.status, data?.error ?? t('Der Server hat unerwartet geantwortet.'), data?.fields)
  }
  return data as T
}

export type Query = Record<string, string | number | boolean | null | undefined>

export function queryString(query: Query = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '' || value === false) continue
    params.set(key, value === true ? '1' : String(value))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export const api = {
  get: <T>(path: string, query?: Query, signal?: AbortSignal) => request<T>('GET', path + queryString(query), undefined, signal),
  post: <T = { ok: true }>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T = { ok: true }>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
  patch: <T = { ok: true }>(path: string, body: unknown = {}) => request<T>('PATCH', path, body),
  delete: <T = { ok: true }>(path: string, body?: unknown) => request<T>('DELETE', path, body),
  upload(files: File[]) {
    const form = new FormData()
    for (const file of files) form.append('file', file, file.name)
    return request<AttachmentInfo[]>('POST', '/attachments', form)
  },
}

export async function download(path: string, name: string) {
  const response = await platform.fetch(`/api${path}`, { headers: { 'accept-language': language() } })
  if (!response.ok) throw new ApiError(response.status, t('Der Download hat nicht geklappt.'))
  platform.save(await response.blob(), name)
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : t('Da ist etwas schiefgelaufen.'))
