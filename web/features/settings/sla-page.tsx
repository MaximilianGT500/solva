import type { BusinessHours } from '#shared/hours.ts'
import { t } from '#shared/text.ts'
import { useQuery } from '@tanstack/react-query'
import { Clock, Plus } from 'lucide-react'
import { useState } from 'react'
import { Page } from '@/components/shell/page.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Empty, LoadError, Skeleton } from '@/components/ui/misc.tsx'
import { useBootstrap } from '@/lib/queries.ts'
import { usePageTitle } from '@/lib/ui.ts'
import { useForm, useSaveSettings } from './save.tsx'
import { HoursCard } from './sla-hours.tsx'
import { PolicyCard, slaQuery } from './sla-policy.tsx'

export function SlaPage() {
  usePageTitle(t('SLA und Zeiten'))
  const { settings } = useBootstrap()
  const save = useSaveSettings()
  const form = useForm<BusinessHours>(settings.hours, (hours) => save({ hours }), t('Geschäftszeiten gespeichert'))
  const { data, error, refetch } = useQuery(slaQuery)
  const [creating, setCreating] = useState(false)
  return (
    <Page narrow title={t('SLA und Zeiten')} description={t('Wie schnell du antworten und lösen willst, und wann die Uhr dafür läuft.')}>
      <section aria-labelledby="policies" className="mb-12">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="policies" className="text-lg font-semibold tracking-tight">
              {t('Fristen')}
            </h2>
            <p className="mt-1 max-w-[60ch] text-sm text-pretty text-dim">
              {t('Passen mehrere Richtlinien auf ein Ticket, gewinnt die genauere: erst Organisation, dann Postfach.')}
            </p>
          </div>
          {Boolean(data?.length) && !creating && (
            <Button icon={<Plus />} onClick={() => setCreating(true)}>
              {t('Richtlinie anlegen')}
            </Button>
          )}
        </div>
        <div className="grid gap-6">
          {creating && <PolicyCard policy={null} hours={form.values} onClose={() => setCreating(false)} />}
          {error ? (
            <LoadError error={error} retry={() => void refetch()} />
          ) : !data ? (
            <Skeleton className="h-80 w-full rounded-lg" />
          ) : (
            data.map((policy) => <PolicyCard key={policy.id} policy={policy} hours={form.values} />)
          )}
          {data?.length === 0 && !creating && (
            <Empty
              className="rounded-lg border"
              icon={<Clock />}
              title={t('Noch keine Fristen')}
              body={t('Leg fest, bis wann eine Antwort raus sein soll. Solva warnt dich, bevor es knapp wird.')}
              action={<Button onClick={() => setCreating(true)}>{t('Richtlinie anlegen')}</Button>}
            />
          )}
        </div>
      </section>
      <HoursCard form={form} />
    </Page>
  )
}
