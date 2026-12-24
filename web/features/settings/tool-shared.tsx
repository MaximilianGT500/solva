import { useQueryClient } from '@tanstack/react-query'
import { useBlocker } from '@tanstack/react-router'
import { Check, Copy } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { fillPlaceholders, PLACEHOLDERS, type PlaceholderValues } from '#shared/placeholders.ts'
import { t } from '#shared/text.ts'
import { IconButton } from '@/components/ui/button.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { bootstrapQuery, useBootstrap } from '@/lib/queries.ts'

export function useAction(keys: readonly (readonly unknown[])[] = [bootstrapQuery.queryKey]) {
  const client = useQueryClient()
  return async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work()
      await Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })))
      if (done) toast(done)
      return true
    } catch (error) {
      toast.error(errorText(error))
      return false
    }
  }
}

export const discard = () =>
  confirm({
    title: t('Änderungen verwerfen?'),
    body: t('Deine Eingaben sind noch nicht gespeichert.'),
    action: t('Verwerfen'),
    danger: true,
  })

export function useUnsaved(dirty: boolean) {
  const free = useRef(false)
  useBlocker({
    shouldBlockFn: async () => dirty && !free.current && !(await discard()),
    enableBeforeUnload: () => dirty && !free.current,
  })
  return () => {
    free.current = true
  }
}

export function useCopy() {
  const [copied, setCopied] = useState(false)
  const copy = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1600)
      },
      () => toast.error(t('Kopieren hat nicht geklappt. Markiere den Text und kopiere ihn von Hand.')),
    )
  return { copied, copy }
}

export function CopyButton({ text, label = t('Kopieren'), className }: { text: string; label?: string; className?: string }) {
  const { copied, copy } = useCopy()
  return (
    <IconButton label={copied ? t('Kopiert') : label} size="sm" className={className} onClick={() => copy(text)}>
      {copied ? <Check className="text-green" /> : <Copy />}
    </IconButton>
  )
}

export const CopyLine = ({ text, label, shown = text, className }: { text: string; label: string; shown?: string; className?: string }) => (
  <div className={cn('flex h-10 min-w-0 items-center gap-1 rounded-md border border-line-strong bg-bg pr-1.5 pl-3', className)}>
    <code className="no-scrollbar min-w-0 flex-1 overflow-x-auto font-mono text-sm whitespace-nowrap select-all">{shown}</code>
    <CopyButton text={text} label={label} />
  </div>
)

export const CodeBlock = ({ title, code, className }: { title: string; code: string; className?: string }) => (
  <figure className={cn('min-w-0 overflow-hidden rounded-lg border bg-bg', className)}>
    <figcaption className="flex h-10 items-center justify-between border-b pr-1.5 pl-4 text-xs text-dim">
      {title}
      <CopyButton text={code} />
    </figcaption>
    <pre className="scroll-area overflow-x-auto px-4 py-3 font-mono text-xs leading-5 text-dim">{code}</pre>
  </figure>
)

export function usePublicUrl() {
  const { publicUrl } = useBootstrap().settings
  return { address: publicUrl || location.origin, missing: !publicUrl }
}

const EXAMPLE_VALUES = Object.fromEntries(PLACEHOLDERS.map(({ id, example }) => [id, example])) as PlaceholderValues
export const fillExample = (text: string, html = true) => fillPlaceholders(text, EXAMPLE_VALUES, html)

export function plainText(html: string) {
  const holder = document.createElement('template')
  holder.innerHTML = html.replace(/<\/(?:p|li|h2|h3|blockquote|pre)>|<br\s*\/?>/g, ' $&')
  return (holder.content.textContent ?? '').replace(/\s+/g, ' ').trim()
}

export const isBlank = (html: string) => !plainText(html) && !/<img\b/i.test(html)
