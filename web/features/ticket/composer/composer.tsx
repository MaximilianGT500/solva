import type { Status } from '#shared/domain.ts'
import { fillPlaceholders } from '#shared/placeholders.ts'
import { t } from '#shared/text.ts'
import type { Address, Draft, Macro, MacroActions, MessageItem, TicketDetail } from '#shared/types.ts'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Forward, Lock, Paperclip, Reply, Text } from 'lucide-react'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import { RichEditor, type RichEditorHandle } from '@/components/editor/rich-editor.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { Segmented } from '@/components/ui/controls.tsx'
import { api, errorText } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { fullDate } from '@/lib/format.ts'
import { useShortcuts } from '@/lib/hooks.ts'
import { useBootstrap, useMe, useTicketPatch } from '@/lib/queries.ts'
import { useStore } from '@/lib/store.ts'
import { restored, undoSend } from '../undo.ts'
import { ArticlePicker } from './article-picker.tsx'
import { ActionChips, MacroPicker, placeholderValues } from './macro-picker.tsx'
import { isAddress, Recipients } from './recipients.tsx'
import { macroPatch, safeToSend, SendButton, sendKinds, type SendKind } from './send.tsx'
import { DropZone, UploadChips, useUploads } from './uploads.tsx'

export type ComposerMode = 'reply' | 'note' | 'forward'

export interface ComposerHandle {
  open(mode: ComposerMode, message?: MessageItem): void
}

export interface ComposerProps {
  ticket: TicketDetail
  onSent?: (status: Status | null) => void
  ref?: Ref<ComposerHandle>
}

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const written = (entry: Address) => (entry.name ? `${entry.name} <${entry.email}>` : entry.email)

const forwarded = (message: MessageItem) =>
  `<p><br></p><p>${[
    t('Weitergeleitete Nachricht'),
    t('Von: {sender}', { sender: escape(written(message.from)) }),
    t('Datum: {date}', { date: escape(fullDate(message.createdAt)) }),
    t('Betreff: {subject}', { subject: escape(message.subject) }),
    t('An: {receiver}', { receiver: escape(message.to.map(written).join(', ')) }),
  ].join('<br>')}</p><blockquote>${message.html}</blockquote>`

export function Composer({ ticket, onSent, ref }: ComposerProps) {
  const client = useQueryClient()
  const me = useMe()
  const data = useBootstrap()
  const { mutateAsync: patchTicket } = useTicketPatch()
  const draft = ticket.draft
  const [expanded, setExpanded] = useState(Boolean(draft))
  const [mode, setMode] = useState<ComposerMode>(draft?.mode ?? 'reply')
  const [html, setHtml] = useState(draft?.html ?? '')
  const [to, setTo] = useState<Address[]>(draft?.to.length ? draft.to : [ticket.replyTo])
  const [cc, setCc] = useState<Address[]>(draft?.cc ?? ticket.cc)
  const [bcc, setBcc] = useState<Address[]>(draft?.bcc ?? [])
  const [copies, setCopies] = useState(Boolean((draft?.cc ?? ticket.cc).length || draft?.bcc.length))
  const [actions, setActions] = useState<MacroActions>({})
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(Boolean(draft))
  const uploads = useUploads(draft?.attachments ?? [])
  const editor = useRef<RichEditorHandle>(null)
  const files = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLElement>(null)
  const dirty = useRef(false)
  const typing = useRef({ at: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined })
  const mailbox = ticket.mailbox
  const note = mode === 'note'
  const hasContent = Boolean(html || uploads.uploads.length)

  const snapshot = useRef({ mode, html, to, cc, bcc, attachments: uploads.ids })
  snapshot.current = { mode, html, to, cc, bcc, attachments: uploads.ids }

  const persist = useCallback(async () => {
    if (!dirty.current) return
    dirty.current = false
    const { html: body, attachments } = snapshot.current
    try {
      if (body || attachments.length) await api.put(`/tickets/${ticket.id}/draft`, snapshot.current)
      else await api.delete(`/tickets/${ticket.id}/draft`)
      setSaved(Boolean(body || attachments.length))
    } catch {
      dirty.current = true
    }
  }, [ticket.id])

  const signature = JSON.stringify([mode, html, to, cc, bcc, uploads.ids])
  const known = useRef(signature)
  useEffect(() => {
    if (signature === known.current) return
    known.current = signature
    dirty.current = true
    setSaved(false)
    const timer = setTimeout(() => void persist(), 900)
    return () => clearTimeout(timer)
  }, [signature, persist])

  useEffect(
    () => () => {
      clearTimeout(typing.current.timer)
      if (!dirty.current) return
      void persist().then(() => client.invalidateQueries({ queryKey: ['ticket', ticket.id] }))
    },
    [client, persist, ticket.id],
  )

  const load = useCallback((next: Draft) => {
    setMode(next.mode)
    setHtml(next.html)
    setTo(next.to.length ? next.to : [ticket.replyTo])
    setCc(next.cc)
    setBcc(next.bcc)
    setCopies(Boolean(next.cc.length || next.bcc.length))
    uploads.reset(next.attachments)
    setExpanded(true)
    setSaved(true)
    known.current = JSON.stringify([next.mode, next.html, next.to, next.cc, next.bcc, next.attachments.map((file) => file.id)])
    setTimeout(() => editor.current?.focus(), 50)
  }, [])

  const recovered = useStore(restored)
  useEffect(() => {
    if (recovered?.ticketId !== ticket.id) return
    restored.set(null)
    load(recovered.draft)
  }, [recovered, ticket.id, load])

  const reset = () => {
    setHtml('')
    setTo([ticket.replyTo])
    setCc(ticket.cc)
    setBcc([])
    setActions({})
    uploads.reset()
    setExpanded(false)
    setSaved(false)
    dirty.current = false
    known.current = JSON.stringify([mode, '', [ticket.replyTo], ticket.cc, [], []])
  }

  const open = useCallback(
    (next: ComposerMode, message?: MessageItem) => {
      flushSync(() => {
        setExpanded(true)
        setMode(next)
        if (next === 'forward') {
          setTo([])
          if (message) {
            setHtml(forwarded(message))
            uploads.reset(message.attachments.filter((file) => !file.inline))
          }
        } else if (next === 'reply') {
          setTo((current) => (message?.type === 'inbound' ? [message.from] : current.length ? current : [ticket.replyTo]))
        }
      })
      if (next !== 'forward') editor.current?.focus()
      box.current?.scrollIntoView({ block: 'end' })
    },
    [ticket.replyTo, uploads],
  )
  useImperativeHandle(ref, () => ({ open }), [open])

  const announce = (state: 'typing' | 'viewing') => void api.post(`/tickets/${ticket.id}/presence`, { state }).catch(() => undefined)
  const write = (next: string) => {
    setHtml(next)
    if (Date.now() - typing.current.at > 10_000) {
      typing.current.at = Date.now()
      announce('typing')
    }
    clearTimeout(typing.current.timer)
    typing.current.timer = setTimeout(() => {
      typing.current.at = 0
      announce('viewing')
    }, 6000)
  }

  const values = placeholderValues({ contact: ticket.contact, ticket, mailbox, me })
  const applyMacro = (macro: Macro) => {
    setExpanded(true)
    setTimeout(() => editor.current?.insertHtml(fillPlaceholders(macro.html, values)), 0)
    setActions((current) => ({
      ...current,
      ...macro.actions,
      ...(macro.actions.addTags || current.addTags
        ? { addTags: [...new Set([...(current.addTags ?? []), ...(macro.actions.addTags ?? [])])] }
        : {}),
    }))
    void api.post(`/macros/${macro.id}/use`).catch(() => undefined)
  }

  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ['ticket', ticket.id] }),
      client.invalidateQueries({ queryKey: ['tickets'] }),
      client.invalidateQueries({ queryKey: ['counts'] }),
    ])

  const blocked = !hasContent || uploads.busy || uploads.failed
  const send = async (kind: SendKind, sendAt?: number) => {
    if (busy || blocked) return
    const recipients = [...to, ...cc, ...bcc]
    if (!to.length) return void toast.error(t('Gib mindestens einen Empfänger an.'))
    const wrong = recipients.find((entry) => !isAddress(entry.email))
    if (wrong) return void toast.error(t('„{email}“ ist keine gültige Adresse.', { email: wrong.email }))
    if (!(await safeToSend(html, uploads.uploads.length > 0))) return
    setBusy(true)
    try {
      const status = sendKinds[kind].status
      const { messageId } = await api.post<{ messageId: number }>(`/tickets/${ticket.id}/reply`, {
        html,
        to,
        cc,
        bcc,
        attachments: uploads.ids,
        ...(status ? { status } : {}),
        ...(sendAt ? { sendAt } : {}),
      })
      const patch = macroPatch(actions)
      if (Object.keys(patch).length) await patchTicket({ ids: [ticket.id], patch })
      reset()
      const seconds = me.prefs.undoSeconds
      toast(
        sendAt ? t('Geplant für {sendAt}', { sendAt: fullDate(sendAt) }) : seconds ? t('Antwort wird gesendet') : t('Antwort gesendet'),
        {
          duration: sendAt ? 8000 : Math.max(4000, seconds * 1000),
          ...(sendAt || seconds ? { action: { label: t('Rückgängig'), onClick: () => void undoSend(ticket.id, messageId) } } : {}),
        },
      )
      await refresh()
      onSent?.(status)
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  const saveNote = async () => {
    if (busy || blocked) return
    setBusy(true)
    try {
      const mentions = [...html.matchAll(/data-mention="(\d+)"/g)].map((match) => Number(match[1]))
      await api.post(`/tickets/${ticket.id}/note`, { html, attachments: uploads.ids, mentions: [...new Set(mentions)] })
      const patch = { ...macroPatch(actions), ...(actions.status ? { status: actions.status } : {}) }
      if (Object.keys(patch).length) await patchTicket({ ids: [ticket.id], patch })
      reset()
      toast(t('Notiz gespeichert'))
      await refresh()
    } catch (error) {
      toast.error(errorText(error))
    } finally {
      setBusy(false)
    }
  }

  const discard = async () => {
    reset()
    await api.delete(`/tickets/${ticket.id}/draft`).catch(() => undefined)
    await client.invalidateQueries({ queryKey: ['ticket', ticket.id] })
    toast(t('Entwurf verworfen'))
  }

  const lastMessage = ticket.timeline.findLast((item): item is MessageItem => item.kind === 'message' && item.type !== 'note')
  useShortcuts({
    r: () => open('reply'),
    n: () => open('note'),
    f: () => open('forward', lastMessage),
    m: () => {
      setExpanded(true)
      setTimeout(() => setPicking(true), 0)
    },
  })

  const people = data.users.filter((user) => !user.disabled && !user.pending && user.id !== me.id)
  const receiver = ticket.replyTo.name || ticket.replyTo.email

  const submit = (solve: boolean) => void (note ? saveNote() : send(solve ? 'solved' : 'plain'))
  const attach = (list: File[]) => {
    uploads.add(list)
    editor.current?.focus()
  }

  if (!expanded) {
    return (
      <section ref={box} data-print="hide" className="flex items-center gap-2 px-3 py-2.5 sm:px-4">
        <button
          type="button"
          onClick={() => open('reply')}
          className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md border border-line-strong px-3 text-left text-sm text-faint hover:border-[#4d4d4d] hover:text-dim touch:h-11"
        >
          <Reply className="size-4 shrink-0" />
          <span className="truncate">{t('Antwort an {receiver}', { receiver })}</span>
        </button>
        <Button icon={<Lock />} size="md" className="h-9" onClick={() => open('note')}>
          {t('Notiz')}
        </Button>
      </section>
    )
  }

  return (
    <section
      ref={box}
      data-print="hide"
      aria-label={note ? t('Interne Notiz schreiben') : t('Antwort schreiben')}
      className="px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4 sm:pt-3 sm:pb-3"
      onKeyDown={(event) => {
        if (event.defaultPrevented) return
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          submit(event.shiftKey)
        }
        if (event.key !== 'Escape') return
        event.stopPropagation()
        ;(document.activeElement as HTMLElement | null)?.blur()
        void persist()
        setExpanded(false)
      }}
    >
      <DropZone onFiles={attach}>
        <div
          className={cn(
            'rounded-lg border transition-colors duration-150',
            note ? 'border-dashed border-amber/50 bg-[#120d02]' : 'border-line-strong bg-raised focus-within:border-[#4d4d4d]',
          )}
        >
          <header className="flex items-center gap-2 border-b py-1.5 pr-1.5 pl-2">
            <Segmented
              label={t('Art der Nachricht')}
              value={mode}
              onChange={(next) => {
                if (next === 'forward') open('forward', lastMessage)
                else {
                  setMode(next)
                  if (next === 'reply' && !to.length) setTo([ticket.replyTo])
                  setTimeout(() => editor.current?.focus(), 0)
                }
              }}
              options={[
                { value: 'reply', label: t('Antwort'), icon: <Reply /> },
                { value: 'note', label: t('Notiz'), icon: <Lock /> },
                { value: 'forward', label: t('Weiterleiten'), icon: <Forward className="max-sm:hidden" /> },
              ]}
            />
            <span className="ml-auto flex min-w-0 items-center gap-1 text-xs text-faint" aria-live="polite">
              {saved && hasContent && (
                <>
                  <span className="truncate max-sm:hidden">{t('Entwurf gespeichert')}</span>
                  <Button variant="ghost" size="xs" onClick={() => void discard()}>
                    {t('Verwerfen')}
                  </Button>
                </>
              )}
            </span>
            <IconButton
              label={t('Einklappen')}
              keys="escape"
              size="sm"
              onClick={() => {
                void persist()
                setExpanded(false)
              }}
            >
              <ChevronDown />
            </IconButton>
          </header>

          {note ? (
            <p className="flex items-center gap-2 border-b border-amber/20 px-3.5 py-2 text-xs text-amber">
              <Lock className="size-3.5 shrink-0" />
              {t('Nur dein Team sieht diese Notiz. Mit @ holst du jemanden dazu.')}
            </p>
          ) : (
            <>
              <Recipients
                key={`to-${mode}`}
                label={t('An')}
                value={to}
                onChange={setTo}
                autoFocus={mode === 'forward'}
                placeholder={mode === 'forward' ? t('Name oder Adresse') : undefined}
                aside={
                  !copies && (
                    <Button variant="ghost" size="xs" onClick={() => setCopies(true)}>
                      {t('Kopie')}
                    </Button>
                  )
                }
              />
              {copies && (
                <>
                  <Recipients label={t('Kopie')} value={cc} onChange={setCc} />
                  <Recipients label={t('Blind')} value={bcc} onChange={setBcc} />
                </>
              )}
            </>
          )}

          <RichEditor
            ref={editor}
            framed={false}
            label={note ? t('Notiz') : t('Antwort')}
            value={html}
            onChange={write}
            tone={note ? 'note' : 'default'}
            placeholder={note ? t('Was sollte das Team wissen?') : t('Schreib deine Antwort. Mit / fügst du Textbausteine ein.')}
            minHeight={92}
            maxHeight={Math.max(160, Math.round(innerHeight * 0.36))}
            macros={data.macros}
            onMacro={applyMacro}
            mentions={note ? people : []}
            onFiles={attach}
            onSubmit={submit}
            footer={
              <div className="flex shrink-0 items-center gap-1 max-sm:w-full">
                <input
                  ref={files}
                  type="file"
                  multiple
                  hidden
                  onChange={(event) => {
                    attach([...(event.target.files ?? [])])
                    event.target.value = ''
                  }}
                />
                <IconButton label={t('Datei anhängen')} onClick={() => files.current?.click()}>
                  <Paperclip />
                </IconButton>
                <MacroPicker
                  open={picking}
                  onOpenChange={setPicking}
                  values={values}
                  onPick={applyMacro}
                  trigger={
                    <Button variant="ghost" square aria-label={t('Textbaustein einfügen')}>
                      <Text />
                    </Button>
                  }
                />
                {!note && <ArticlePicker onPick={(link) => editor.current?.insertHtml(link)} />}
                <span className="ml-auto pl-1.5">
                  {note ? (
                    <Button variant="primary" disabled={blocked} loading={busy} onClick={() => void saveNote()}>
                      {t('Notiz speichern')}
                    </Button>
                  ) : (
                    <SendButton
                      disabled={blocked}
                      loading={busy}
                      override={actions.status}
                      onSend={(kind, time) => void send(kind, time)}
                    />
                  )}
                </span>
              </div>
            }
          />
          {(uploads.uploads.length > 0 || Object.keys(actions).length > 0) && (
            <div className="flex flex-col gap-2 border-t px-3 py-2.5">
              <UploadChips uploads={uploads} />
              <ActionChips
                actions={note ? actions : { ...actions, status: undefined }}
                onChange={(next) => setActions(note ? next : { ...next, ...(actions.status ? { status: actions.status } : {}) })}
              />
            </div>
          )}
        </div>
      </DropZone>
      {!note && mailbox && (
        <p className="mt-1.5 truncate px-1 text-xs text-faint">
          {t('Absender: {name} ({email})', { name: mailbox.name, email: mailbox.email })}
        </p>
      )}
    </section>
  )
}
