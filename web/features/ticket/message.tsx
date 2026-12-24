import { t } from '#shared/text.ts'
import type { Address, MessageItem } from '#shared/types.ts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Bot, ClipboardCopy, Ellipsis, FileCode2, Forward, Lock, MailX, Reply, RotateCw, Send, Split, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Time } from '@/components/status.tsx'
import { Button, IconButton, Spinner } from '@/components/ui/button.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Avatar, Badge } from '@/components/ui/misc.tsx'
import { api, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { fullDate } from '@/lib/format.ts'
import { useIsAdmin, useMe } from '@/lib/queries.ts'
import { Attachments } from './attachments.tsx'
import type { ComposerMode } from './composer/composer.tsx'
import { MailBody } from './mail-body.tsx'
import { undoSend } from './undo.ts'

const written = (entry: Address) => entry.name || entry.email
const complete = (entry: Address) => (entry.name ? `${entry.name} <${entry.email}>` : entry.email)

function useCountdown(until: number | null) {
  const [now, setNow] = useState(() => Date.now())
  const active = until !== null && until > now && until - now < 3_600_000
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [active])
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000))
}

function Delivery({ message, ticketId }: { message: MessageItem; ticketId: number }) {
  const client = useQueryClient()
  const [busy, setBusy] = useState(false)
  const left = useCountdown(message.state === 'queued' ? message.sendAt : null)
  const run = (path: string, text: string) => async () => {
    setBusy(true)
    try {
      await api.post(`/messages/${message.id}/${path}`)
      await client.invalidateQueries({ queryKey: ['ticket', ticketId] })
      toast(text)
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  if (message.state === 'received' || message.state === 'sent') return null
  if (message.state === 'queued' || message.state === 'sending') {
    const later = message.sendAt !== null && message.sendAt - Date.now() > 90_000
    return (
      <div data-print="hide" className="mt-3 flex min-h-9 flex-wrap items-center gap-2 border-t pt-2.5 text-xs text-dim">
        {!later && <Spinner className="size-3.5" />}
        <span className="mr-auto tabular-nums">
          {later
            ? t('Geht am {fullDate} raus', { fullDate: fullDate(message.sendAt!) })
            : left > 0
              ? t('Wird in {left} s gesendet', { left })
              : message.error
                ? t('Neuer Versuch läuft. Zuletzt: {error}', { error: message.error })
                : t('Wird gesendet')}
        </span>
        {message.state === 'queued' && (
          <>
            {!message.automatic && (
              <Button size="sm" variant="ghost" icon={<Undo2 />} disabled={busy} onClick={() => void undoSend(ticketId, message.id)}>
                {later ? t('Zurückziehen und bearbeiten') : t('Rückgängig')}
              </Button>
            )}
            <Button size="sm" variant="ghost" icon={<Send />} loading={busy} onClick={() => void run('send', t('Wird gesendet'))()}>
              {t('Jetzt senden')}
            </Button>
          </>
        )}
      </div>
    )
  }
  return (
    <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 border-t border-red/30 pt-2.5 text-xs text-red">
      <MailX className="size-3.5 shrink-0" />
      <span className="mr-auto min-w-0 flex-1 text-pretty">
        <span className="font-medium">{message.state === 'failed' ? t('Nicht gesendet.') : t('Nicht zustellbar.')}</span> {message.error}
      </span>
      {message.state === 'failed' && (
        <Button size="sm" icon={<RotateCw />} loading={busy} onClick={() => void run('retry', t('Neuer Versuch läuft'))()}>
          {t('Erneut senden')}
        </Button>
      )}
    </div>
  )
}

function HeadersDialog({ id, open, onOpenChange }: { id: number; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data, isPending } = useQuery({
    queryKey: ['headers', id],
    queryFn: () => api.get<{ headers: string }>(`/messages/${id}/headers`),
    enabled: open,
    staleTime: Infinity,
  })
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('Kopfzeilen')}
      size="xl"
      footer={
        <Button
          icon={<ClipboardCopy />}
          disabled={!data?.headers}
          onClick={() => void navigator.clipboard.writeText(data?.headers ?? '').then(() => toast(t('Kopfzeilen kopiert')))}
        >
          {t('Kopieren')}
        </Button>
      }
    >
      <pre className="font-mono text-xs leading-5 break-all whitespace-pre-wrap text-dim">
        {isPending ? t('Wird geladen …') : data?.headers || t('Zu dieser Nachricht gibt es keine Kopfzeilen.')}
      </pre>
    </Dialog>
  )
}

interface MessageProps {
  message: MessageItem
  ticketId: number
  onOpen: (mode: ComposerMode, message: MessageItem) => void
}

export function Message({ message, ticketId, onOpen }: MessageProps) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const me = useMe()
  const isAdmin = useIsAdmin()
  const [details, setDetails] = useState(false)
  const [headers, setHeaders] = useState(false)
  const note = message.type === 'note'
  const inbound = message.type === 'inbound'
  const broken = message.state === 'failed' || message.state === 'bounced'
  const name = message.author?.name || message.from.name || message.from.email || t('System')
  const others = message.to.length + message.cc.length + message.bcc.length

  const split = async () => {
    const ok = await confirm({
      title: t('In neues Ticket auslagern?'),
      body: t('Die Nachricht samt Anhängen wandert in ein eigenes Ticket desselben Kunden.'),
      action: t('Auslagern'),
    })
    if (!ok) return
    try {
      const { id } = await api.post<{ id: number }>(`/messages/${message.id}/split`)
      await client.invalidateQueries()
      toast(t('Ticket {id} angelegt', { id }))
      await navigate({ to: '/tickets/$id', params: { id: String(id) }, search: {} })
    } catch (error) {
      toast.error(errorText(error))
    }
  }
  const remove = async () => {
    if (!(await confirm({ title: t('Notiz löschen?'), action: t('Löschen'), danger: true }))) return
    try {
      await api.delete(`/messages/${message.id}`)
      await client.invalidateQueries({ queryKey: ['ticket', ticketId] })
      toast(t('Notiz gelöscht'))
    } catch (error) {
      toast.error(errorText(error))
    }
  }
  const copy = () => {
    const holder = document.createElement('div')
    holder.innerHTML = message.html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n$&')
    void navigator.clipboard.writeText((holder.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()).then(() => toast(t('Text kopiert')))
  }

  return (
    <li
      id={`nachricht-${message.id}`}
      className={cn(
        'group/message rounded-lg border px-4 pt-3 pb-4 sm:px-5',
        inbound && 'bg-raised',
        note && 'border-dashed border-amber/40 bg-[#120d02]',
        broken && 'border-red/40',
      )}
    >
      <header className="flex items-start gap-3">
        <Avatar name={name} size="md" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium">{name}</span>
            {note && (
              <Badge tone="amber" icon={<Lock />}>
                {t('Interne Notiz')}
              </Badge>
            )}
            {message.automatic && <Badge icon={<Bot />}>{t('Automatisch')}</Badge>}
          </p>
          {!note && (
            <button
              type="button"
              aria-expanded={details}
              onClick={() => setDetails(!details)}
              className="tap block max-w-full rounded text-left text-xs text-dim hover:text-fg"
            >
              <span className="block truncate">
                {inbound
                  ? message.from.email
                  : others
                    ? others > 2
                      ? t('an {names} und {n} weitere', {
                          names: [...message.to, ...message.cc].slice(0, 2).map(written).join(', '),
                          n: others - 2,
                        })
                      : t('an {names}', { names: [...message.to, ...message.cc].map(written).join(', ') })
                    : message.from.email}
              </span>
            </button>
          )}
        </div>
        <div className="relative flex h-7 shrink-0 items-center gap-1">
          <Time
            value={message.createdAt}
            className="text-xs text-faint group-focus-within/message:invisible group-hover/message:invisible print:visible touch:visible!"
          />
          <span
            data-print="hide"
            className="flex opacity-0 group-focus-within/message:opacity-100 group-hover/message:opacity-100 has-[[data-popup-open]]:opacity-100 not-touch:absolute not-touch:top-0 not-touch:right-0 touch:opacity-100"
          >
            {!note && (
              <IconButton label={t('Antworten')} size="sm" className="max-sm:hidden" onClick={() => onOpen('reply', message)}>
                <Reply />
              </IconButton>
            )}
            <Menu
              align="end"
              trigger={
                <Button size="sm" variant="ghost" square aria-label={t('Aktionen für diese Nachricht')}>
                  <Ellipsis />
                </Button>
              }
              items={[
                !note && { label: t('Antworten'), icon: <Reply />, onSelect: () => onOpen('reply', message) },
                !note && { label: t('Weiterleiten'), icon: <Forward />, onSelect: () => onOpen('forward', message) },
                { label: t('Text kopieren'), icon: <ClipboardCopy />, onSelect: copy },
                inbound && { label: t('In neues Ticket auslagern'), icon: <Split />, onSelect: () => void split() },
                !note && { label: t('Kopfzeilen anzeigen'), icon: <FileCode2 />, onSelect: () => setHeaders(true) },
                note && (message.author?.id === me.id || isAdmin) && 'separator',
                note &&
                  (message.author?.id === me.id || isAdmin) && {
                    label: t('Notiz löschen'),
                    icon: <Trash2 />,
                    danger: true,
                    onSelect: () => void remove(),
                  },
              ]}
            />
          </span>
        </div>
      </header>
      {details && (
        <dl className="mt-3 grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md border px-3 py-2.5 text-xs">
          {(
            [
              [t('Von'), [message.from]],
              [t('An'), message.to],
              [t('Kopie'), message.cc],
              [t('Blind'), message.bcc],
            ] as const
          ).map(
            ([label, list]) =>
              list.length > 0 && (
                <div key={label} className="contents">
                  <dt className="text-faint">{label}</dt>
                  <dd className="break-words">{list.map(complete).join(', ')}</dd>
                </div>
              ),
          )}
          <dt className="text-faint">{t('Datum')}</dt>
          <dd>{fullDate(message.createdAt)}</dd>
          {message.subject && (
            <>
              <dt className="text-faint">{t('Betreff')}</dt>
              <dd className="break-words">{message.subject}</dd>
            </>
          )}
        </dl>
      )}
      <div className="mt-3.5 sm:pl-11">
        <MailBody message={message} />
        <Attachments files={message.attachments} />
        <Delivery message={message} ticketId={ticketId} />
      </div>
      {!note && <HeadersDialog id={message.id} open={headers} onOpenChange={setHeaders} />}
    </li>
  )
}
