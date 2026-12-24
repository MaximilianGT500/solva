import { t } from '#shared/text.ts'
import type { Webhook } from '#shared/types.ts'
import { useQuery } from '@tanstack/react-query'
import { Copy, Ellipsis, Plus, Send, SquarePen, Trash2, Webhook as WebhookIcon } from 'lucide-react'
import { useState } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { Button, IconButton } from '@/components/ui/button.tsx'
import { Switch } from '@/components/ui/controls.tsx'
import { confirm } from '@/components/ui/dialog.tsx'
import { Menu } from '@/components/ui/menu.tsx'
import { Empty, LoadError, Skeleton } from '@/components/ui/misc.tsx'
import { api } from '@/lib/api.ts'
import { cn } from '@/lib/cn.ts'
import { relative } from '@/lib/format.ts'
import { useNow } from '@/lib/hooks.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { CodeBlock, useAction, useCopy } from './tool-shared.tsx'
import { FORMATS, HOOK_EVENTS, HOOK_EXAMPLE, HookDialog, useHookTest, webhooksQuery } from './tool-webhook.tsx'

const eventList = (hook: Webhook) =>
  hook.events.length === HOOK_EVENTS.length
    ? t('Alle Ereignisse')
    : HOOK_EVENTS.filter((event) => hook.events.includes(event.id))
        .map((event) => event.label)
        .join(', ')

function HookState({ hook }: { hook: Webhook }) {
  const now = useNow()
  if (!hook.enabled) return <span className="text-faint">{t('Ausgeschaltet')}</span>
  if (!hook.lastAt) return <span className="text-faint">{t('Noch nichts verschickt')}</span>
  const when = relative(hook.lastAt, now)
  return (
    <span className={cn('inline-flex items-center gap-2 tabular-nums', hook.lastError ? 'text-red' : 'text-dim')}>
      <span aria-hidden="true" className={cn('size-2 rounded-full', hook.lastError ? 'bg-red' : 'bg-green')} />
      {hook.lastError ? t('Fehler {when}', { when }) : t('Zugestellt {when}', { when })}
    </span>
  )
}

function HookRow({ hook, onEdit }: { hook: Webhook; onEdit: () => void }) {
  const act = useAction([webhooksQuery.queryKey])
  const test = useHookTest()
  const { copy } = useCopy()
  const [testing, setTesting] = useState(false)
  const runTest = async () => {
    setTesting(true)
    await test(hook)
    setTesting(false)
  }
  const remove = async () => {
    const sure = await confirm({
      title: t('„{name}“ löschen?', { name: hook.name }),
      body: t('Solva schickt dann nichts mehr an diese Adresse.'),
      action: t('Löschen'),
      danger: true,
    })
    if (sure) await act(() => api.delete(`/webhooks/${hook.id}`), t('Webhook gelöscht'))
  }
  return (
    <li className="relative -mx-2 rounded-md px-2 py-4 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-line hover:bg-hover">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1fr)_11rem_auto]">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onEdit}
            className="block max-w-full truncate rounded text-left text-sm font-medium before:absolute before:inset-0 before:rounded-md"
          >
            {hook.name}
          </button>
          <span className="mt-0.5 block truncate font-mono text-xs text-dim">{hook.url}</span>
          <span className="mt-1 block truncate text-xs text-faint">
            {FORMATS[hook.format]}: {eventList(hook)}
          </span>
        </div>
        <span className="text-xs max-md:order-last max-md:col-span-2">
          <HookState hook={hook} />
        </span>
        <span className="relative flex items-center gap-2">
          <Button size="sm" icon={<Send />} loading={testing} onClick={() => void runTest()} className="max-sm:hidden">
            {t('Test senden')}
          </Button>
          <Switch
            label={t('{name} einschalten', { name: hook.name })}
            checked={hook.enabled}
            onChange={(enabled) =>
              void act(
                () => api.patch(`/webhooks/${hook.id}`, { enabled }),
                enabled ? t('Webhook eingeschaltet') : t('Webhook ausgeschaltet'),
              )
            }
          />
          <Menu
            align="end"
            trigger={
              <IconButton label={t('Weitere Aktionen')}>
                <Ellipsis />
              </IconButton>
            }
            items={[
              { label: t('Bearbeiten'), icon: <SquarePen />, onSelect: onEdit },
              { label: t('Test senden'), icon: <Send />, onSelect: () => void runTest() },
              hook.format === 'json' && { label: t('Geheimnis kopieren'), icon: <Copy />, onSelect: () => copy(hook.secret) },
              'separator',
              { label: t('Löschen'), icon: <Trash2 />, danger: true, onSelect: () => void remove() },
            ]}
          />
        </span>
      </div>
      {hook.enabled && hook.lastError && <p className="mt-2 max-w-[80ch] text-xs text-pretty text-red">{hook.lastError}</p>}
    </li>
  )
}

export function WebhooksPage() {
  usePageTitle(t('Webhooks'))
  const { data, error, refetch } = useQuery(webhooksQuery)
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<{ key: number; hook: Webhook | null }>({ key: 0, hook: null })
  const show = (hook: Webhook | null) => {
    setTarget({ key: target.key + 1, hook })
    setOpen(true)
  }
  return (
    <Page
      title={t('Webhooks')}
      description={t('Meldet Ereignisse sofort an andere Programme, zum Beispiel in einen Kanal bei Discord oder Slack.')}
      actions={
        Boolean(data?.length) && (
          <Button variant="primary" icon={<Plus />} onClick={() => show(null)}>
            {t('Webhook anlegen')}
          </Button>
        )
      }
    >
      {error ? (
        <LoadError error={error} retry={() => void refetch()} />
      ) : !data ? (
        <div className="border-t">
          {[0, 1].map((index) => (
            <div key={index} className="grid gap-2.5 border-b py-5">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-80 max-w-full" />
            </div>
          ))}
        </div>
      ) : data.length ? (
        <ul className="border-t">
          {data.map((hook) => (
            <HookRow key={hook.id} hook={hook} onEdit={() => show(hook)} />
          ))}
        </ul>
      ) : (
        <Empty
          className="border-t"
          icon={<WebhookIcon />}
          title={t('Noch keine Webhooks')}
          body={t(
            'Füg die Webhook-Adresse aus Discord, Slack oder deinem eigenen Programm ein. Solva meldet sich dann bei jedem Ereignis.',
          )}
          action={<Button onClick={() => show(null)}>{t('Webhook anlegen')}</Button>}
        />
      )}
      <section className="mt-12 grid grid-cols-1 gap-x-10 gap-y-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div>
          <h2 className="text-base font-semibold tracking-tight">{t('So kommt es als JSON an')}</h2>
          <p className="mt-1.5 text-sm text-pretty text-dim">
            {t('Solva wartet 10 Sekunden auf eine Antwort und versucht es bei Fehlern noch zweimal.')}
          </p>
        </div>
        <CodeBlock title={t('POST an deine Adresse')} code={HOOK_EXAMPLE} />
      </section>
      <HookDialog key={target.key} hook={target.hook} open={open} close={() => setOpen(false)} />
    </Page>
  )
}
