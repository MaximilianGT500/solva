import { t } from '#shared/text.ts'
import type { Webhook } from '#shared/types.ts'
import { queryOptions, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { CheckField, RadioCards } from '@/components/ui/controls.tsx'
import { Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { api, errorText } from '@/lib/api.ts'
import { rich } from '@/lib/rich.tsx'
import { useForm } from './save.tsx'
import { CopyButton, discard } from './tool-shared.tsx'

export const webhooksQuery = queryOptions({ queryKey: ['webhooks'], queryFn: () => api.get<Webhook[]>('/webhooks') })

export const HOOK_EVENTS: { id: string; label: string }[] = [
  { id: 'ticket.created', label: t('Neues Ticket') },
  { id: 'message.received', label: t('Antwort vom Kunden') },
  { id: 'message.sent', label: t('Antwort vom Team') },
  { id: 'ticket.assigned', label: t('Ticket zugewiesen') },
  { id: 'ticket.solved', label: t('Ticket gelöst') },
  { id: 'sla.breached', label: t('Frist verpasst') },
  { id: 'survey.answered', label: t('Bewertung erhalten') },
]

export const FORMATS: Record<Webhook['format'], string> = { json: 'JSON', discord: 'Discord', slack: 'Slack' }

type HookValues = Pick<Webhook, 'name' | 'url' | 'format' | 'events' | 'enabled'>

const blankHook: HookValues = { name: '', url: '', format: 'json', events: ['ticket.created'], enabled: true }

const known = (url: string): Webhook['format'] | null => {
  if (/^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\//i.test(url)) return 'discord'
  if (/^https:\/\/hooks\.slack(?:-gov)?\.com\//i.test(url)) return 'slack'
  return null
}

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : '')

function Secret({ value }: { value: string }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">{t('Geheimnis')}</p>
      <div className="flex h-10 items-center gap-1 rounded-md border border-line-strong bg-bg pr-1.5 pl-3">
        <code className="min-w-0 flex-1 truncate font-mono text-sm">{shown ? value : '•'.repeat(24)}</code>
        <IconButton label={shown ? t('Verbergen') : t('Anzeigen')} size="sm" onClick={() => setShown(!shown)}>
          {shown ? <EyeOff /> : <Eye />}
        </IconButton>
        <CopyButton text={value} label={t('Geheimnis kopieren')} />
      </div>
      <p className="text-xs text-pretty text-dim">
        {rich('Damit prüfst du, ob ein Aufruf wirklich von Solva kommt. Der Kopf {header} ist ein HMAC-SHA256 über den Inhalt.', {
          header: <code className="font-mono">{t('x-solva-signature')}</code>,
        })}
      </p>
    </div>
  )
}

export function useHookTest() {
  const client = useQueryClient()
  return async (hook: Webhook) => {
    try {
      const result = await api.post<Webhook>(`/webhooks/${hook.id}/test`)
      if (result.lastError) toast.error(t('Test nicht zugestellt'), { description: result.lastError })
      else
        toast(t('Test zugestellt'), {
          description: t('{name} hat mit {lastStatus} geantwortet.', { name: hook.name, lastStatus: result.lastStatus ?? '' }),
        })
    } catch (error) {
      toast.error(errorText(error))
    }
    await client.invalidateQueries({ queryKey: webhooksQuery.queryKey })
  }
}

export function HookDialog({ hook, open, close }: { hook: Webhook | null; open: boolean; close: () => void }) {
  const client = useQueryClient()
  const start = hook ? { name: hook.name, url: hook.url, format: hook.format, events: hook.events, enabled: hook.enabled } : blankHook
  const form = useForm<HookValues>(
    start,
    async (values) => {
      const body = { ...values, url: values.url.trim(), name: values.name.trim() || hostOf(values.url.trim()) }
      await (hook ? api.patch(`/webhooks/${hook.id}`, body) : api.post('/webhooks', body))
      await client.invalidateQueries({ queryKey: webhooksQuery.queryKey })
    },
    hook ? t('Webhook gespeichert') : t('Webhook angelegt'),
  )
  const { values, set, errors } = form
  const found = known(values.url)
  const setUrl = (url: string) => {
    const format = known(url)
    const automatic = !values.name || Object.values(FORMATS).includes(values.name)
    set({ url, ...(format && { format, ...(automatic && { name: FORMATS[format] }) }) })
  }
  const toggle = (id: string, on: boolean) => set({ events: on ? [...values.events, id] : values.events.filter((event) => event !== id) })
  const leave = async () => {
    if (!form.dirty || (await discard())) close()
  }
  const submit = async () => {
    if (await form.submit()) close()
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && void leave()}
      dismissable={!form.dirty}
      title={hook ? t('Webhook bearbeiten') : t('Webhook anlegen')}
      onSubmit={() => void submit()}
      footer={
        <>
          <Button onClick={() => void leave()}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" loading={form.busy} disabled={!form.dirty || !values.url.trim() || !values.events.length}>
            {hook ? t('Speichern') : t('Anlegen')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-5">
        <Field
          label={t('Adresse')}
          error={errors.url}
          hint={
            found
              ? t('{found} erkannt. Solva schickt dorthin fertige Nachrichten für den Kanal.', { found: FORMATS[found] })
              : t('Dorthin schickt Solva jedes Ereignis. Webhooks von Discord und Slack funktionieren direkt.')
          }
        >
          <Input
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            value={values.url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </Field>
        <Field label={t('Name')} optional error={errors.name}>
          <Input
            value={values.name}
            maxLength={80}
            autoComplete="off"
            placeholder={hostOf(values.url) || t('Zum Beispiel Team-Kanal')}
            onChange={(event) => set({ name: event.target.value })}
          />
        </Field>
        <div className="grid gap-2">
          <p className="text-sm font-medium">{t('Format')}</p>
          <RadioCards
            label={t('Format')}
            value={values.format}
            onChange={(format) => set({ format })}
            options={[
              { value: 'json', label: 'JSON', hint: t('Für eigene Programme') },
              { value: 'discord', label: 'Discord', hint: t('Karte im Kanal') },
              { value: 'slack', label: 'Slack', hint: t('Nachricht im Kanal') },
            ]}
            className="sm:grid-cols-3"
          />
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t('Ereignisse')}</legend>
          <div className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {HOOK_EVENTS.map((event) => (
              <CheckField
                key={event.id}
                label={event.label}
                checked={values.events.includes(event.id)}
                onChange={(on) => toggle(event.id, on)}
              />
            ))}
          </div>
          {errors.events && <p className="mt-2 text-xs text-red">{errors.events}</p>}
        </fieldset>
        {hook && values.format === 'json' && <Secret value={hook.secret} />}
      </div>
    </Dialog>
  )
}

export const HOOK_EXAMPLE = t(
  '{\n  "event": "ticket.created",\n  "at": "2026-12-22T09:14:03.000Z",\n  "ticket": {\n    "id": 1042,\n    "url": "https://support.example.com/tickets/1042",\n    "subject": "Frage zur Rechnung",\n    "status": "new",\n    "priority": "normal",\n    "contact": { "name": "Mia Sommer", "email": "mia@example.com" },\n    "assignee": null,\n    "tags": ["Rechnung"]\n  },\n  "data": {}\n}',
)
