import { t } from '#shared/text.ts'
import { Spinner } from '../ui/button.tsx'

export const PageLoading = () => (
  <div className="flex min-h-dvh flex-1 items-center justify-center text-faint" role="status" aria-label={t('Wird geladen')}>
    <Spinner className="size-5" />
  </div>
)
