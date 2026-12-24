import { t } from '#shared/text.ts'
import type { AttachmentInfo } from '#shared/types.ts'
import { FileText, RotateCw, X } from 'lucide-react'
import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Spinner } from '@/components/ui/button.tsx'
import { api, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { bytes } from '@/lib/format.ts'

interface Upload {
  key: string
  name: string
  size: number
  file: File | null
  info: AttachmentInfo | null
  error: string | null
}

let counter = 0

const settled = (info: AttachmentInfo): Upload => ({ key: info.id, name: info.name, size: info.size, file: null, info, error: null })

export function useUploads(initial: AttachmentInfo[] = []) {
  const [uploads, setUploads] = useState<Upload[]>(() => initial.map(settled))

  const run = async (entry: Upload) => {
    if (!entry.file) return
    try {
      const [info] = await api.upload([entry.file])
      setUploads((current) => current.map((item) => (item.key === entry.key ? { ...item, info: info ?? null, error: null } : item)))
    } catch (error) {
      setUploads((current) => current.map((item) => (item.key === entry.key ? { ...item, error: errorText(error) } : item)))
    }
  }

  return {
    uploads,
    ids: uploads.flatMap((entry) => (entry.info ? [entry.info.id] : [])),
    infos: uploads.flatMap((entry) => (entry.info ? [entry.info] : [])),
    busy: uploads.some((entry) => !entry.info && !entry.error),
    failed: uploads.some((entry) => entry.error),
    add(files: File[]) {
      const entries = files.map((file): Upload => ({
        key: `upload-${counter++}`,
        name: file.name,
        size: file.size,
        file,
        info: null,
        error: null,
      }))
      setUploads((current) => [...current, ...entries])
      for (const entry of entries) void run(entry)
    },
    retry(key: string) {
      const entry = uploads.find((item) => item.key === key)
      if (!entry) return
      setUploads((current) => current.map((item) => (item.key === key ? { ...item, error: null } : item)))
      void run(entry)
    },
    remove: (key: string) => setUploads((current) => current.filter((item) => item.key !== key)),
    reset: (infos: AttachmentInfo[] = []) => setUploads(infos.map(settled)),
  }
}

export type Uploads = ReturnType<typeof useUploads>

export function UploadChips({ uploads, className }: { uploads: Uploads; className?: string }) {
  if (!uploads.uploads.length) return null
  return (
    <ul className={cn('flex flex-wrap gap-1.5', className)}>
      {uploads.uploads.map((entry) => (
        <li
          key={entry.key}
          className={cn(
            'flex h-8 max-w-full items-center gap-2 rounded-md border pr-1 pl-2.5 text-xs touch:h-10',
            entry.error ? 'border-red/40 bg-red-soft' : 'border-line-strong',
          )}
        >
          {entry.info || entry.error ? (
            <FileText className={cn('size-3.5', entry.error ? 'text-red' : 'text-faint')} />
          ) : (
            <Spinner className="size-3.5 text-dim" />
          )}
          <span className="max-w-56 truncate">{entry.name}</span>
          <span className={cn('truncate', entry.error ? 'max-w-56 text-red' : 'text-faint tabular-nums')}>
            {entry.error ?? bytes(entry.size)}
          </span>
          {entry.error && (
            <button
              type="button"
              onClick={() => uploads.retry(entry.key)}
              aria-label={t('{name} erneut hochladen', { name: entry.name })}
              className="flex size-6 items-center justify-center rounded text-dim hover:bg-active hover:text-fg"
            >
              <RotateCw className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => uploads.remove(entry.key)}
            aria-label={t('{name} entfernen', { name: entry.name })}
            className="flex size-6 items-center justify-center rounded text-faint hover:bg-active hover:text-fg"
          >
            <X className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function DropZone({ onFiles, className, children }: { onFiles: (files: File[]) => void; className?: string; children: ReactNode }) {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const carries = (event: DragEvent) => event.dataTransfer.types.includes('Files')
  return (
    <div
      className={cn('relative', className)}
      onDragEnter={(event) => {
        if (!carries(event)) return
        depth.current++
        setOver(true)
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) setOver(false)
      }}
      onDragOver={(event) => carries(event) && event.preventDefault()}
      onDropCapture={() => {
        depth.current = 0
        setOver(false)
      }}
      onDrop={(event) => {
        if (!carries(event) || event.defaultPrevented) return
        event.preventDefault()
        onFiles([...event.dataTransfer.files])
      }}
    >
      {children}
      {over && (
        <div className="pointer-events-none absolute inset-1.5 z-20 flex items-center justify-center rounded-lg border border-dashed border-fg bg-bg/85 text-sm font-medium">
          {t('Dateien hier ablegen')}
        </div>
      )}
    </div>
  )
}
