import { Link } from '@tanstack/react-router'
import { Mail, Plus, RefreshCw } from 'lucide-react'
import { count, t } from '#shared/text.ts'
import type { Mailbox } from '#shared/types.ts'
import { Page } from '@/components/shell/page.tsx'
import { ButtonLink, IconButton } from '@/components/ui/button.tsx'
import { Card, Empty } from '@/components/ui/misc.tsx'
import { relative } from '@/lib/format.ts'
import { useNow } from '@/lib/hooks.ts'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { MailboxState, useMailboxSync } from './mailbox-status.tsx'

const ConnectLink = () => (
  <ButtonLink to="/einstellungen/postfaecher/neu" variant="primary" icon={<Plus />}>
    {t('Postfach verbinden')}
  </ButtonLink>
)

function MailboxRow({ mailbox, now }: { mailbox: Mailbox; now: number }) {
  const sync = useMailboxSync()
  const { status, statusDetail, lastSyncAt } = mailbox
  return (
    <li className="relative px-4 py-4 transition-colors duration-75 hover:bg-hover sm:px-5">
      <div className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(0,1fr)_9rem_10rem_6.5rem_2rem]">
        <Link
          to="/einstellungen/postfaecher/$id"
          params={{ id: String(mailbox.id) }}
          className="min-w-0 rounded after:absolute after:inset-0 after:rounded-lg"
        >
          <span className="block truncate text-base font-medium">{mailbox.name}</span>
          <span className="block truncate text-sm text-dim">{mailbox.email}</span>
        </Link>
        <IconButton
          label={t('Jetzt abrufen')}
          className="relative z-10 md:order-last"
          loading={sync.isPending}
          disabled={status === 'paused'}
          onClick={() => sync.mutate(mailbox)}
        >
          <RefreshCw />
        </IconButton>
        <div className="col-span-2 flex flex-wrap items-center gap-x-5 gap-y-1 md:contents">
          <MailboxState status={status} />
          <span className="text-sm text-dim tabular-nums">
            {lastSyncAt ? t('Abruf {lastSyncAt}', { lastSyncAt: relative(lastSyncAt, now) }) : t('Noch kein Abruf')}
          </span>
          <span className="text-sm text-dim tabular-nums md:text-right">{count(mailbox.tickets, 'Ticket', 'Tickets')}</span>
        </div>
      </div>
      {statusDetail && (status === 'error' || status === 'syncing') && (
        <p className={`mt-2 max-w-[75ch] text-sm text-pretty wrap-anywhere ${status === 'error' ? 'text-red' : 'text-dim'}`}>
          {statusDetail}
        </p>
      )}
    </li>
  )
}

export function MailboxesPage() {
  usePageTitle(t('Postfächer'))
  const { mailboxes } = useBootstrap()
  const now = useNow()
  return (
    <Page
      title={t('Postfächer')}
      description={t('Jede Mail an diese Adressen wird ein Ticket. Antworten gehen über dasselbe Postfach raus.')}
      actions={mailboxes.length > 0 && <ConnectLink />}
    >
      {mailboxes.length ? (
        <Card>
          <ul className="divide-y">
            {mailboxes.map((mailbox) => (
              <MailboxRow key={mailbox.id} mailbox={mailbox} now={now} />
            ))}
          </ul>
        </Card>
      ) : (
        <Card>
          <Empty
            icon={<Mail />}
            title={t('Noch kein Postfach verbunden')}
            body={t('Verbinde das Postfach, an das deine Kunden schreiben. Du brauchst nur die Adresse und das Passwort.')}
            action={<ConnectLink />}
          />
        </Card>
      )}
    </Page>
  )
}
