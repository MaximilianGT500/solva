import { t } from '#shared/text.ts'
import type { MessageItem } from '#shared/types.ts'
import { ImageOff } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { fileUrl } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { persisted, useStore } from '@/lib/store.ts'

const trusted = persisted<string[]>('trusted-senders', [])

const localize = (html: string) => html.replace(/\/api\/attachments\/([\w-]+)/g, (_match, id: string) => fileUrl(id))
const reveal = (html: string) => html.replace(/\sdata-src="(https?:[^"]+)"/g, ' src="$1" referrerpolicy="no-referrer"')

function MailFrame({ html, images }: { html: string; images: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(240)
  const source = useMemo(
    () =>
      `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data: blob:${images ? ' https: http:' : ''}; style-src 'unsafe-inline'"><base target="_blank"><style>html{overflow-y:hidden}body{margin:0;padding:20px;font:14px/1.55 system-ui,sans-serif;color:#111;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}img[data-src]{display:none}table{max-width:100%}</style></head><body>${html}</body></html>`,
    [html, images],
  )
  const measure = () => {
    const body = frame.current?.contentDocument?.body
    if (body) setHeight(Math.min(20_000, Math.ceil(body.getBoundingClientRect().height)))
  }
  const loaded = () => {
    measure()
    const body = frame.current?.contentDocument?.body
    if (!body) return
    const observer = new ResizeObserver(measure)
    observer.observe(body)
  }
  return (
    <iframe
      ref={frame}
      title={t('Originalansicht der E-Mail')}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={source}
      onLoad={loaded}
      style={{ height }}
      className="block w-full rounded-md bg-white"
    />
  )
}

export function MailBody({ message }: { message: MessageItem }) {
  const senders = useStore(trusted)
  const address = message.from.email.toLowerCase()
  const [allowed, setAllowed] = useState(false)
  const [plain, setPlain] = useState(false)
  const [history, setHistory] = useState(false)
  const images = allowed || senders.includes(address)
  const rich = message.original !== null && !plain
  const prepare = (html: string) => localize(images ? reveal(html) : html)
  const content = useRef<HTMLDivElement>(null)

  useEffect(() => {
    for (const link of content.current?.querySelectorAll('a[href^="http"]') ?? []) {
      link.setAttribute('target', '_blank')
      link.setAttribute('rel', 'noopener noreferrer')
    }
  }, [message.html, history, plain])

  return (
    <>
      {message.remoteImages > 0 && !images && (
        <div data-print="hide" className="mb-3 flex flex-wrap items-center gap-x-1 gap-y-1 rounded-md border px-2.5 py-1 text-xs text-dim">
          <ImageOff className="mr-1.5 size-3.5 text-faint" />
          <span className="mr-auto">
            {message.remoteImages === 1
              ? t('1 externes Bild blockiert')
              : t('{remoteImages} externe Bilder blockiert', { remoteImages: message.remoteImages })}
          </span>
          <Button variant="ghost" size="xs" onClick={() => setAllowed(true)}>
            {t('Bilder laden')}
          </Button>
          <Button variant="ghost" size="xs" onClick={() => trusted.set((current) => [...new Set([...current, address])])}>
            {t('Immer von diesem Absender')}
          </Button>
        </div>
      )}
      {rich ? (
        <MailFrame html={prepare(message.original!)} images={images} />
      ) : message.html ? (
        <div ref={content} className="prose-mail" dangerouslySetInnerHTML={{ __html: prepare(message.html) }} />
      ) : (
        <p className="text-sm text-faint">{t('Diese Nachricht hat keinen Text.')}</p>
      )}
      {(message.quoted || message.original !== null) && (
        <div data-print="hide" className="mt-3 flex items-center gap-1.5">
          {message.quoted && !rich && (
            <button
              type="button"
              aria-expanded={history}
              aria-label={history ? t('Zitierten Verlauf ausblenden') : t('Zitierten Verlauf anzeigen')}
              onClick={() => setHistory(!history)}
              className={cn(
                'tap flex h-5 items-center rounded-full border border-line-strong px-2 text-dim hover:bg-hover hover:text-fg',
                history && 'bg-active',
              )}
            >
              <svg viewBox="0 0 16 4" className="h-1 w-4" fill="currentColor" aria-hidden="true">
                <circle cx="2" cy="2" r="1.500" />
                <circle cx="8" cy="2" r="1.500" />
                <circle cx="14" cy="2" r="1.500" />
              </svg>
            </button>
          )}
          {message.original !== null && (
            <Button variant="ghost" size="xs" onClick={() => setPlain(!plain)}>
              {plain ? t('Original anzeigen') : t('Nur Text anzeigen')}
            </Button>
          )}
        </div>
      )}
      {history && message.quoted && !rich && (
        <div
          className="prose-mail mt-3 border-l-2 border-line-strong pl-3.5 text-sm text-dim"
          dangerouslySetInnerHTML={{ __html: prepare(message.quoted) }}
        />
      )}
    </>
  )
}
