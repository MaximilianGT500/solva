import { PRIORITY_LABELS, type Priority, type Status } from '#shared/domain.ts'
import { fillPlaceholders } from '#shared/placeholders.ts'
import { t } from '#shared/text.ts'
import type { Address, Macro } from '#shared/types.ts'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ChevronDown, Lock, Mail, Paperclip, Tag, Text, TriangleAlert, UserRoundPlus } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { RichEditor, type RichEditorHandle } from '@/components/editor/rich-editor.tsx'
import { AssigneePicker, MailboxPicker, PriorityPicker, TagPicker } from '@/components/pickers.tsx'
import { PriorityIcon } from '@/components/status.tsx'
import { Button, ButtonLink, IconButton } from '@/components/ui/button.tsx'
import { Segmented } from '@/components/ui/controls.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Notice } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { useBootstrap, useIsAdmin, useMe } from '@/lib/queries.ts'
import { persisted, useStore } from '@/lib/store.ts'
import { newTicket, type NewTicketState } from '@/lib/ui.ts'
import { MacroPicker, placeholderValues } from './composer/macro-picker.tsx'
import { isAddress, Recipients } from './composer/recipients.tsx'
import { safeToSend, SendButton, sendKinds, type SendKind } from './composer/send.tsx'
import { DropZone, UploadChips, useUploads } from './composer/uploads.tsx'
import { undoSend } from './undo.ts'

const lastMailbox = persisted<number | null>('last-mailbox', null)

export function NewTicketDialog() {
  const state = useStore(newTicket)
  const [round, setRound] = useState(0)
  const [seen, setSeen] = useState(state.open)
  if (state.open !== seen) {
    setSeen(state.open)
    if (state.open) setRound(round + 1)
  }
  return <NewTicketForm key={round} preset={state} />
}

function NewTicketForm({ preset }: { preset: NewTicketState }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const me = useMe()
  const isAdmin = useIsAdmin()
  const { mailboxes, macros, users, tags: allTags } = useBootstrap()
  const stored = useStore(lastMailbox)
  const usable = mailboxes.filter((mailbox) => mailbox.enabled).toSorted((left, right) => left.id - right.id)
  const first = usable.find((mailbox) => mailbox.id === (preset.mailboxId ?? stored)) ?? usable[0]
  const [mailboxId, setMailboxId] = useState<number | null>(first?.id ?? null)
  const [kind, setKind] = useState<'mail' | 'internal'>(first ? 'mail' : 'internal')
  const [to, setTo] = useState<Address[]>(preset.to ? [preset.to] : [])
  const [cc, setCc] = useState<Address[]>([])
  const [bcc, setBcc] = useState<Address[]>([])
  const [copies, setCopies] = useState(false)
  const [subject, setSubject] = useState(preset.subject ?? '')
  const [html, setHtml] = useState('')
  const [assignee, setAssignee] = useState<number | null>(me.id)
  const [priority, setPriority] = useState<Priority>('normal')
  const [tags, setTags] = useState<number[]>([])
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const uploads = useUploads()
  const editor = useRef<RichEditorHandle>(null)
  const files = useRef<HTMLInputElement>(null)
  const mailbox = usable.find((entry) => entry.id === mailboxId) ?? null
  const mail = kind === 'mail'
  const person = users.find((user) => user.id === assignee)
  const values = placeholderValues({ contact: to[0] ? { name: to[0].name || to[0].email, email: to[0].email } : undefined, mailbox, me })
  const ready = Boolean(to[0] && subject.trim() && (html || uploads.ids.length)) && !uploads.busy && !uploads.failed && (!mail || mailbox)

  const close = () => newTicket.set({ open: false })
  const request = async (open: boolean) => {
    if (open) return
    if (
      (html || subject.trim() || uploads.uploads.length) &&
      !(await confirm({
        title: t('Entwurf verwerfen?'),
        body: t('Das Ticket ist noch nicht angelegt. Der Text geht verloren.'),
        action: t('Verwerfen'),
        danger: true,
      }))
    )
      return
    close()
  }

  const applyMacro = (macro: Macro) => {
    editor.current?.insertHtml(fillPlaceholders(macro.html, values))
    if (macro.actions.priority) setPriority(macro.actions.priority)
    if (macro.actions.addTags) setTags((current) => [...new Set([...current, ...macro.actions.addTags!])])
    void api.post(`/macros/${macro.id}/use`).catch(() => undefined)
  }

  const create = async (send: SendKind, sendAt?: number) => {
    if (busy || !ready) return
    const wrong = [...to, ...cc, ...bcc].find((entry) => !isAddress(entry.email))
    if (wrong) return void toast.error(t('„{email}“ ist keine gültige Adresse.', { email: wrong.email }))
    if (mail && !(await safeToSend(html, uploads.ids.length > 0))) return
    setBusy(true)
    try {
      const status: Status | null = sendKinds[send].status
      const { id, messageId } = await api.post<{ id: number; messageId?: number }>('/tickets', {
        mailboxId: mailboxId ?? usable[0]?.id ?? null,
        to: to[0],
        cc: mail ? cc : [],
        bcc: mail ? bcc : [],
        subject: subject.trim(),
        html,
        attachments: uploads.ids,
        priority,
        assigneeId: assignee,
        tags,
        send: mail,
        ...(status ? { status } : {}),
        ...(sendAt ? { sendAt } : {}),
      })
      if (mailboxId) lastMailbox.set(mailboxId)
      close()
      const show = () => void navigate({ to: '/tickets/$id', params: { id: String(id) }, search: {} })
      toast(
        mail
          ? sendAt
            ? t('Ticket {id} angelegt, Mail ist geplant', { id })
            : t('Ticket {id} angelegt, Mail wird gesendet', { id })
          : t('Ticket {id} angelegt', { id }),
        {
          action: { label: t('Öffnen'), onClick: show },
          ...(mail && messageId && me.prefs.undoSeconds
            ? { cancel: { label: t('Rückgängig'), onClick: () => void undoSend(id, messageId).then((done) => done && show()) } }
            : {}),
          duration: Math.max(6000, me.prefs.undoSeconds * 1000),
        },
      )
      await Promise.all([client.invalidateQueries({ queryKey: ['tickets'] }), client.invalidateQueries({ queryKey: ['counts'] })])
    } catch (error) {
      toast.error(error instanceof ApiError && Object.values(error.fields)[0] ? Object.values(error.fields)[0] : errorText(error))
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={preset.open}
      onOpenChange={(open) => void request(open)}
      title={t('Neues Ticket')}
      size="lg"
      dismissable={false}
      bodyClass="px-0 py-0 sm:px-0"
      footer={
        <>
          <div className="mr-auto flex items-center gap-1">
            <input
              ref={files}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                uploads.add([...(event.target.files ?? [])])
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
          </div>
          <Button variant="ghost" onClick={() => void request(false)}>
            {t('Abbrechen')}
          </Button>
          {mail ? (
            <SendButton disabled={!ready} loading={busy} override={undefined} onSend={(next, time) => void create(next, time)} />
          ) : (
            <Button variant="primary" disabled={!ready} loading={busy} onClick={() => void create('plain')}>
              {t('Ticket anlegen')}
            </Button>
          )}
        </>
      }
    >
      <DropZone onFiles={uploads.add}>
        <div className="flex flex-wrap items-center gap-2 border-y px-3.5 py-2 sm:px-6">
          <Segmented
            label={t('Art')}
            value={kind}
            onChange={setKind}
            options={[
              { value: 'mail', label: t('Mail senden'), icon: <Mail />, disabled: !usable.length },
              { value: 'internal', label: t('Nur intern anlegen'), icon: <Lock /> },
            ]}
          />
          {mail && (
            <MailboxPicker
              value={mailboxId ?? undefined}
              onChange={setMailboxId}
              align="end"
              trigger={
                <Button variant="ghost" size="sm" className="ml-auto min-w-0">
                  <span className="text-faint">{t('Von')}</span>
                  <span className="truncate text-fg">{mailbox ? mailbox.name : t('Postfach wählen')}</span>
                  <ChevronDown />
                </Button>
              }
            />
          )}
        </div>
        {!usable.length && (
          <Notice
            tone="warning"
            icon={<TriangleAlert />}
            className="mx-3.5 mt-3 sm:mx-6"
            title={t('Noch kein Postfach verbunden')}
            action={
              isAdmin && (
                <ButtonLink to="/einstellungen/postfaecher/neu" size="sm" className="text-fg">
                  {t('Verbinden')}
                </ButtonLink>
              )
            }
          >
            {t('Ohne Postfach kannst du Tickets nur intern anlegen, zum Beispiel nach einem Anruf.')}
          </Notice>
        )}
        <div className="sm:px-2.5">
          <Recipients
            label={mail ? t('An') : t('Kunde')}
            single
            value={to}
            onChange={setTo}
            autoFocus={!preset.to}
            placeholder={t('Name oder Adresse')}
            aside={
              mail &&
              !copies && (
                <Button variant="ghost" size="xs" onClick={() => setCopies(true)}>
                  {t('Kopie')}
                </Button>
              )
            }
          />
          {mail && copies && (
            <>
              <Recipients label={t('Kopie')} value={cc} onChange={setCc} />
              <Recipients label={t('Blind')} value={bcc} onChange={setBcc} />
            </>
          )}
          <div className="flex items-center gap-3 border-b px-3.5 py-1.5">
            <label htmlFor="new-ticket-subject" className="w-10 shrink-0 text-sm text-dim">
              {t('Betreff')}
            </label>
            <input
              id="new-ticket-subject"
              value={subject}
              maxLength={300}
              onChange={(event) => setSubject(event.target.value)}
              className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none touch:h-9 touch:text-lg"
            />
          </div>
          <RichEditor
            ref={editor}
            framed={false}
            label={mail ? t('Nachricht') : t('Notiz zum Ticket')}
            value={html}
            onChange={setHtml}
            tone={mail ? 'default' : 'note'}
            minHeight={180}
            placeholder={
              mail ? t('Schreib deine Nachricht. Mit / fügst du Textbausteine ein.') : t('Worum geht es? Das sieht nur dein Team.')
            }
            macros={macros}
            onMacro={applyMacro}
            onFiles={uploads.add}
            onSubmit={(solve) => void create(solve ? 'solved' : 'plain')}
          />
          <UploadChips uploads={uploads} className="px-3.5 pb-3" />
          <div className="flex flex-wrap items-center gap-1.5 border-t px-3.5 py-3">
            <AssigneePicker
              value={assignee}
              onChange={setAssignee}
              side="top"
              trigger={
                <Button size="sm" icon={<UserRoundPlus />}>
                  {person ? person.name : t('Niemandem zugewiesen')}
                </Button>
              }
            />
            <PriorityPicker
              value={priority}
              onChange={setPriority}
              side="top"
              trigger={
                <Button size="sm" icon={<PriorityIcon priority={priority} />}>
                  {PRIORITY_LABELS[priority]}
                </Button>
              }
            />
            <TagPicker
              value={tags}
              onChange={setTags}
              side="top"
              trigger={
                <Button size="sm" icon={<Tag />}>
                  {tags.length
                    ? allTags
                        .filter((tag) => tags.includes(tag.id))
                        .map((tag) => tag.name)
                        .join(', ')
                    : t('Tags')}
                </Button>
              }
            />
          </div>
        </div>
      </DropZone>
    </Dialog>
  )
}
