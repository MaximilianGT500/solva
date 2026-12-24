import type { Status } from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import type { MacroActions } from '#shared/types.ts'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { StatusIcon } from '@/components/status.tsx'
import { Button, buttonClass } from '@/components/ui/button.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { WhenDialog } from '@/components/when.tsx'
import { cn } from '@/lib/cn.ts'
import type { TicketPatchInput } from '@/lib/queries.ts'
import { persisted, useStore } from '@/lib/store.ts'

export type SendKind = 'plain' | 'open' | 'pending' | 'solved'

export const sendKinds: Record<SendKind, { label: string; hint: string; status: Status | null }> = {
  plain: { label: t('Senden'), hint: t('Status bleibt, neue Tickets werden offen'), status: null },
  open: { label: t('Senden und offen lassen'), hint: t('Dein Team bleibt dran'), status: 'open' },
  pending: { label: t('Senden und warten'), hint: t('Status Wartend, bis eine Antwort kommt'), status: 'pending' },
  solved: { label: t('Senden und lösen'), hint: t('Status Gelöst'), status: 'solved' },
}

const lastKind = persisted<SendKind>('send-kind', 'plain')

interface SendButtonProps {
  disabled: boolean
  loading: boolean
  override: Status | undefined
  onSend: (kind: SendKind, sendAt?: number) => void
}

export function SendButton({ disabled, loading, override, onSend }: SendButtonProps) {
  const stored = useStore(lastKind)
  const [later, setLater] = useState(false)
  const kind = override ? ((Object.keys(sendKinds) as SendKind[]).find((entry) => sendKinds[entry].status === override) ?? 'plain') : stored
  const pick = (next: SendKind) => {
    lastKind.set(next)
    onSend(next)
  }
  return (
    <span className="inline-flex shrink-0">
      <Button type="button" variant="primary" disabled={disabled} loading={loading} onClick={() => onSend(kind)} className="rounded-r-none">
        {sendKinds[kind].label}
      </Button>
      <Menu
        side="top"
        align="end"
        className="min-w-72"
        trigger={
          <button
            type="button"
            disabled={disabled || loading}
            aria-label={t('Weitere Arten zu senden')}
            className={cn(buttonClass({ variant: 'primary', square: true }), 'w-7 rounded-l-none border-l border-black/20')}
          >
            <ChevronDown />
          </button>
        }
        items={[
          ...(Object.keys(sendKinds) as SendKind[]).map((entry) => ({
            label: sendKinds[entry].label,
            hint: sendKinds[entry].hint,
            icon: sendKinds[entry].status ? <StatusIcon status={sendKinds[entry].status!} /> : undefined,
            checked: entry === kind,
            onSelect: () => pick(entry),
          })),
          'separator' as const,
          { label: t('Später senden'), hint: t('Zeitpunkt wählen'), onSelect: () => setLater(true) },
        ]}
      />
      <WhenDialog
        open={later}
        onOpenChange={setLater}
        title={t('Später senden')}
        description={t('Bis dahin kannst du die Nachricht im Ticket noch ändern oder zurückziehen.')}
        action={t('Einplanen')}
        onPick={(time) => onSend(kind, time)}
      />
    </span>
  )
}

const mentionsFile = /\b(anbei|im anhang|angehängt|beigefügt|siehe anhang|attached|attachment)\b/i

export async function safeToSend(html: string, hasFiles: boolean) {
  const own = html.replace(/<blockquote[\s\S]*<\/blockquote>/gi, '')
  const plain = own.replace(/<[^>]+>/g, ' ')
  const left = /\{\{\s*[^}]+\}\}/.exec(plain)
  if (left) {
    return confirm({
      title: t('Ein Platzhalter ist noch leer'),
      body: t('Im Text steht noch „{value}“. So käme es beim Kunden an.', { value: left[0] }),
      action: t('Trotzdem senden'),
    })
  }
  if (!hasFiles && mentionsFile.test(plain) && !/<img/i.test(own)) {
    return confirm({
      title: t('Ohne Anhang senden?'),
      body: t('Du erwähnst einen Anhang, aber es hängt keiner dran.'),
      action: t('Trotzdem senden'),
    })
  }
  return true
}

export const macroPatch = (actions: MacroActions): TicketPatchInput => ({
  ...(actions.priority ? { priority: actions.priority } : {}),
  ...(actions.type ? { type: actions.type } : {}),
  ...(actions.assign ? { assignee: actions.assign } : {}),
  ...(actions.addTags?.length ? { addTags: actions.addTags } : {}),
})
