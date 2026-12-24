import { t } from '#shared/text.ts'
import type { ApiKey } from '#shared/types.ts'
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Page } from '@/components/shell/page.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { confirm, Dialog } from '@/components/ui/dialog.tsx'
import { Field, Input } from '@/components/ui/field.tsx'
import { Empty, LoadError, Notice, Skeleton } from '@/components/ui/misc.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { date, relative } from '@/lib/format.ts'
import { useNow } from '@/lib/hooks.ts'
import { rich } from '@/lib/rich.tsx'
import { usePageTitle } from '@/lib/ui.ts'
import { CodeBlock, CopyLine, useAction, usePublicUrl } from './tool-shared.tsx'

const keysQuery = queryOptions({ queryKey: ['keys'], queryFn: () => api.get<ApiKey[]>('/keys') })

function CreateDialog({ open, close }: { open: boolean; close: () => void }) {
  const client = useQueryClient()
  const [name, setName] = useState('')
  const [secret, setSecret] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const created = await api.post<{ key: ApiKey; secret: string }>('/keys', { name: name.trim() })
      setSecret(created.secret)
      await client.invalidateQueries({ queryKey: keysQuery.queryKey })
    } catch (failure) {
      if (failure instanceof ApiError && failure.fields.name) setError(failure.fields.name)
      else toast.error(errorText(failure))
    } finally {
      setBusy(false)
    }
  }
  if (secret) {
    return (
      <Dialog
        open={open}
        onOpenChange={close}
        dismissable={false}
        title={t('Schlüssel „{trim}“', { trim: name.trim() })}
        footer={
          <Button variant="primary" onClick={close}>
            {t('Fertig')}
          </Button>
        }
      >
        <CopyLine text={secret} label={t('Schlüssel kopieren')} />
        <Notice tone="warning" icon={<TriangleAlert />} className="mt-4">
          {t('Kopier ihn jetzt an einen sicheren Ort. Aus Sicherheitsgründen zeigt Solva ihn kein zweites Mal.')}
        </Notice>
      </Dialog>
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      size="sm"
      title={t('API-Schlüssel anlegen')}
      description={t('Er darf alles, was du auch darfst.')}
      onSubmit={() => name.trim() && void submit()}
      footer={
        <>
          <Button onClick={close}>{t('Abbrechen')}</Button>
          <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
            {t('Anlegen')}
          </Button>
        </>
      }
    >
      <Field label={t('Name')} hint={t('Wofür brauchst du ihn? So erkennst du ihn später wieder.')} error={error}>
        <Input
          value={name}
          maxLength={80}
          autoComplete="off"
          placeholder={t('Zum Beispiel Onlineshop')}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
    </Dialog>
  )
}

export function KeysPage() {
  usePageTitle(t('API-Schlüssel'))
  const now = useNow()
  const act = useAction([keysQuery.queryKey])
  const { address } = usePublicUrl()
  const { data, error, refetch } = useQuery(keysQuery)
  const [dialog, setDialog] = useState({ key: 0, open: false })
  const create = () => setDialog({ key: dialog.key + 1, open: true })
  const revoke = async (key: ApiKey) => {
    const sure = await confirm({
      title: t('„{name}“ widerrufen?', { name: key.name }),
      body: t('Programme mit diesem Schlüssel verlieren sofort den Zugriff.'),
      action: t('Widerrufen'),
      danger: true,
    })
    if (sure) await act(() => api.delete(`/keys/${key.id}`), t('Schlüssel widerrufen'))
  }
  const example = `curl ${address}/api/tickets \\
  -H "Authorization: Bearer sk_…" \\
  -H "Content-Type: application/json" \\
  -d '{
    "to": { "name": "Mia Sommer", "email": "mia@example.com" },
    "subject": "${t('Rückruf erbeten')}",
    "html": "<p>${t('Mia möchte wegen der Rechnung zurückgerufen werden.')}</p>",
    "send": false
  }'`
  return (
    <Page
      title={t('API-Schlüssel')}
      description={t('Damit greifen eigene Programme auf Solva zu, zum Beispiel dein Shop oder ein Skript.')}
      actions={
        Boolean(data?.length) && (
          <Button variant="primary" icon={<Plus />} onClick={create}>
            {t('Schlüssel anlegen')}
          </Button>
        )
      }
    >
      {error ? (
        <LoadError error={error} retry={() => void refetch()} />
      ) : data?.length === 0 ? (
        <Empty
          className="border-t"
          icon={<KeyRound />}
          title={t('Noch keine Schlüssel')}
          body={t('Leg für jedes Programm einen eigenen an. Dann kannst du einzelne sperren, ohne die anderen zu stören.')}
          action={<Button onClick={create}>{t('Schlüssel anlegen')}</Button>}
        />
      ) : (
        <>
          <div className="hidden h-9 items-center gap-6 border-b text-xs text-faint md:flex">
            <span className="flex-1">{t('Name')}</span>
            <span className="w-40">{t('Angelegt von')}</span>
            <span className="w-36">{t('Angelegt')}</span>
            <span className="w-36">{t('Zuletzt benutzt')}</span>
            <span className="w-8" />
          </div>
          <ul className="max-md:border-t">
            {!data &&
              [0, 1].map((index) => (
                <li key={index} className="flex h-14 items-center border-b">
                  <Skeleton className="h-3.5 w-48" />
                </li>
              ))}
            {data?.map((key) => (
              <li key={key.id} className="flex min-h-14 items-center gap-6 border-b py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{key.name}</p>
                  <p className="truncate font-mono text-xs text-dim">{key.prefix}…</p>
                  <p className="mt-0.5 text-xs text-faint md:hidden">
                    {key.lastUsedAt ? t('Benutzt {lastUsedAt}', { lastUsedAt: relative(key.lastUsedAt, now) }) : t('Noch nie benutzt')}
                  </p>
                </div>
                <span className="w-40 truncate text-sm text-dim max-md:hidden">{key.user}</span>
                <span className="w-36 text-sm text-dim tabular-nums max-md:hidden">{date(key.createdAt)}</span>
                <span className="w-36 text-sm text-dim tabular-nums max-md:hidden">
                  {key.lastUsedAt ? relative(key.lastUsedAt, now) : t('Noch nie')}
                </span>
                <IconButton label={t('{name} widerrufen', { name: key.name })} onClick={() => void revoke(key)}>
                  <Trash2 />
                </IconButton>
              </li>
            ))}
          </ul>
        </>
      )}
      <section className="mt-12 grid grid-cols-1 gap-x-10 gap-y-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div>
          <h2 className="text-base font-semibold tracking-tight">{t('Ticket per Skript anlegen')}</h2>
          <p className="mt-1.5 text-sm text-pretty text-dim">
            {rich('Mit <code>send: false</code> bleibt es intern. Mit <code>true</code> geht der Text als Mail an den Kunden.', {
              code: (text) => <code className="font-mono text-xs">{text}</code>,
            })}
          </p>
        </div>
        <CodeBlock title={t('Beispiel mit curl')} code={example} />
      </section>
      <CreateDialog key={dialog.key} open={dialog.open} close={() => setDialog({ ...dialog, open: false })} />
    </Page>
  )
}
