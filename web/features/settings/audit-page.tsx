import { t } from '#shared/text.ts'
import type { AuditEntry } from '#shared/types.ts'
import { useInfiniteQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { Page } from '@/components/shell/page.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Avatar, Empty, LoadError, Skeleton } from '@/components/ui/misc.tsx'
import { api } from '@/lib/api.ts'
import { clockTime, dayLabel, fullDate } from '@/lib/format.ts'
import { usePageTitle } from '@/lib/ui.ts'

interface AuditPageData {
  items: AuditEntry[]
  nextOffset: number | null
}

const Entry = ({ entry }: { entry: AuditEntry }) => (
  <li className="flex min-h-12 items-start gap-3 border-b py-3 sm:gap-4">
    <time
      title={fullDate(entry.createdAt)}
      dateTime={new Date(entry.createdAt).toISOString()}
      className="w-11 shrink-0 text-sm text-faint tabular-nums"
    >
      {clockTime(entry.createdAt)}
    </time>
    <span className="flex w-44 shrink-0 items-center gap-2 text-sm text-dim max-sm:hidden">
      {entry.user && <Avatar name={entry.user} size="xs" />}
      <span className="truncate">{entry.user ?? t('System')}</span>
    </span>
    <span className="min-w-0 flex-1 text-sm">
      {entry.action}
      {entry.detail && <span className="text-dim wrap-anywhere">{`: ${entry.detail}`}</span>}
      <span className="mt-0.5 block text-xs text-faint sm:hidden">{entry.user ?? t('System')}</span>
    </span>
  </li>
)

export function AuditPage() {
  usePageTitle(t('Protokoll'))
  const { data, error, isPending, refetch, hasNextPage, fetchNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['audit'],
    queryFn: ({ pageParam }) => api.get<AuditPageData>('/audit', { offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset,
  })
  const days = Map.groupBy(data?.pages.flatMap((page) => page.items) ?? [], (entry) => dayLabel(entry.createdAt))
  return (
    <Page narrow title={t('Protokoll')} description={t('Wer hat wann etwas an den Einstellungen, am Team oder an Kundendaten geändert?')}>
      {error ? (
        <LoadError error={error} retry={() => void refetch()} />
      ) : isPending ? (
        <div className="border-t">
          {[56, 72, 48, 64].map((width) => (
            <div key={width} className="flex h-12 items-center gap-4 border-b">
              <Skeleton className="h-3 w-9" />
              <Skeleton className="h-3 w-28 max-sm:hidden" />
              <Skeleton className="h-3 w-48" />
            </div>
          ))}
        </div>
      ) : days.size ? (
        <>
          {[...days].map(([day, entries]) => (
            <section key={day} className="mb-8">
              <h2 className="border-b pb-2 text-xs font-medium text-faint">{day}</h2>
              <ul>
                {entries.map((entry) => (
                  <Entry key={entry.id} entry={entry} />
                ))}
              </ul>
            </section>
          ))}
          {hasNextPage && (
            <Button loading={isFetchingNextPage} onClick={() => void fetchNextPage()}>
              {t('Ältere laden')}
            </Button>
          )}
        </>
      ) : (
        <Empty
          className="border-t"
          icon={<History />}
          title={t('Noch nichts passiert')}
          body={t('Sobald jemand etwas an Solva ändert, steht es hier.')}
        />
      )}
    </Page>
  )
}
