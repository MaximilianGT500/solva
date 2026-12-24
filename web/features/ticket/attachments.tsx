import { t } from '#shared/text.ts'
import type { AttachmentInfo } from '#shared/types.ts'
import { Dialog } from '@base-ui/react/dialog'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { buttonClass } from '@/components/ui/button.tsx'
import { fileUrl } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { bytes } from '@/lib/format.ts'

const isImage = (file: AttachmentInfo) => /^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(file.mime)
const opens = (file: AttachmentInfo) => /^(application\/pdf|text\/plain|audio\/|video\/)/.test(file.mime)

function FileIcon({ file }: { file: AttachmentInfo }) {
  const name = file.name.toLowerCase()
  if (file.mime === 'application/pdf' || /\.(docx?|odt|rtf)$/.test(name)) return <FileText />
  if (/\.(xlsx?|csv|ods|numbers)$/.test(name)) return <FileSpreadsheet />
  if (/\.(zip|rar|7z|gz|tar)$/.test(name)) return <FileArchive />
  if (file.mime.startsWith('audio/')) return <FileAudio />
  if (file.mime.startsWith('video/')) return <FileVideo />
  if (/\.(js|ts|json|html|css|log|txt|xml|ya?ml|php|conf)$/.test(name)) return <FileCode2 />
  return <File />
}

export function Attachments({ files }: { files: AttachmentInfo[] }) {
  const [shown, setShown] = useState<number | null>(null)
  const visible = files.filter((file) => !file.inline)
  const images = visible.filter(isImage)
  const others = visible.filter((file) => !isImage(file))
  if (!visible.length) return null
  return (
    <div className="mt-4 flex flex-col gap-2" data-print="hide">
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((file, index) => (
            <button
              key={file.id}
              type="button"
              onClick={() => setShown(index)}
              aria-label={t('{name} ansehen', { name: file.name })}
              className="group relative size-24 overflow-hidden rounded-md border border-line-strong bg-raised hover:border-[#4d4d4d]"
            >
              <img src={fileUrl(file.id)} alt="" loading="lazy" className="size-full object-cover" />
              <span className="absolute inset-x-0 bottom-0 truncate bg-black/75 px-1.5 py-1 text-left text-2xs text-fg opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                {file.name}
              </span>
            </button>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {others.map((file) => (
            <li key={file.id} className="flex h-11 max-w-full items-center rounded-md border border-line-strong">
              <a
                href={fileUrl(file.id, !opens(file))}
                target="_blank"
                rel="noreferrer"
                className="flex h-full min-w-0 items-center gap-2.5 rounded-l-md pr-3 pl-3 hover:bg-hover"
              >
                <span className="text-dim [&_svg]:size-4">
                  <FileIcon file={file} />
                </span>
                <span className="min-w-0">
                  <span className="block max-w-60 truncate text-xs font-medium">{file.name}</span>
                  <span className="block text-2xs text-faint tabular-nums">{bytes(file.size)}</span>
                </span>
              </a>
              <a
                href={fileUrl(file.id, true)}
                download={file.name}
                aria-label={t('{name} herunterladen', { name: file.name })}
                className="flex h-full w-9 items-center justify-center rounded-r-md border-l text-faint hover:bg-hover hover:text-fg"
              >
                <Download className="size-3.5" />
              </a>
            </li>
          ))}
        </ul>
      )}
      <Lightbox images={images} index={shown} onChange={setShown} />
    </div>
  )
}

function Lightbox({
  images,
  index,
  onChange,
}: {
  images: AttachmentInfo[]
  index: number | null
  onChange: (index: number | null) => void
}) {
  const file = index === null ? null : images[index]
  const step = (by: number) => index !== null && onChange((index + by + images.length) % images.length)
  const arrow = 'absolute top-1/2 -translate-y-1/2 bg-black/60'
  return (
    <Dialog.Root open={Boolean(file)} onOpenChange={(open) => !open && onChange(null)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/90 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          className="fixed inset-0 z-50 flex flex-col outline-none"
          onKeyDown={(event) => {
            if (event.key === 'ArrowRight') step(1)
            if (event.key === 'ArrowLeft') step(-1)
          }}
        >
          <header className="flex h-13 shrink-0 items-center gap-2 px-4">
            <Dialog.Title className="min-w-0 truncate text-sm font-medium">{file?.name}</Dialog.Title>
            <span className="text-xs text-dim tabular-nums">{file && bytes(file.size)}</span>
            <span className="ml-auto flex items-center gap-1">
              {file && (
                <a
                  href={fileUrl(file.id, true)}
                  download={file.name}
                  aria-label={t('Herunterladen')}
                  className={buttonClass({ variant: 'ghost', square: true })}
                >
                  <Download />
                </a>
              )}
              <Dialog.Close aria-label={t('Schließen')} className={buttonClass({ variant: 'ghost', square: true })}>
                <X />
              </Dialog.Close>
            </span>
          </header>
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center p-4"
            onClick={(event) => event.target === event.currentTarget && onChange(null)}
          >
            {file && <img src={fileUrl(file.id)} alt={file.name} className="max-h-full max-w-full rounded-md object-contain" />}
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  aria-label={t('Vorheriges Bild')}
                  className={cn(buttonClass({ variant: 'secondary', size: 'lg', square: true }), arrow, 'left-4')}
                >
                  <ChevronLeft />
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  aria-label={t('Nächstes Bild')}
                  className={cn(buttonClass({ variant: 'secondary', size: 'lg', square: true }), arrow, 'right-4')}
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
