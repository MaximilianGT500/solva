import { t } from '#shared/text.ts'
import type { WorkspaceSettings } from '#shared/types.ts'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button.tsx'
import { api, ApiError, errorText } from '@/lib/api.ts'
import { bootstrapQuery } from '@/lib/queries.ts'

export interface Form<T> {
  values: T
  set: (patch: Partial<T>) => void
  errors: Record<string, string>
  dirty: boolean
  busy: boolean
  submit: () => Promise<boolean>
  reset: (values: T) => void
}

export function useForm<T extends object>(source: T, save: (values: T) => Promise<unknown>, done?: string): Form<T> {
  const [saved, setSaved] = useState(source)
  const [values, setValues] = useState(source)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const reset = (next: T) => {
    setSaved(next)
    setValues(next)
    setErrors({})
  }
  const submit = async () => {
    setBusy(true)
    setErrors({})
    try {
      await save(values)
      setSaved(values)
      if (done) toast(done)
      return true
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length) setErrors(error.fields)
      else toast.error(errorText(error))
      return false
    } finally {
      setBusy(false)
    }
  }
  return {
    values,
    set: (patch) => setValues((current) => ({ ...current, ...patch })),
    errors,
    dirty: JSON.stringify(values) !== JSON.stringify(saved),
    busy,
    submit,
    reset,
  }
}

export function useSaveSettings() {
  const client = useQueryClient()
  return async (patch: { [K in keyof WorkspaceSettings]?: Partial<WorkspaceSettings[K]> }) => {
    const settings = await api.patch<WorkspaceSettings>('/settings', patch)
    client.setQueryData(bootstrapQuery.queryKey, (current) => current && { ...current, settings })
    return settings
  }
}

export const SaveBar = <T,>({
  form,
  hint,
  label = t('Speichern'),
  blocked,
}: {
  form: Form<T>
  hint?: ReactNode
  label?: string
  blocked?: boolean
}) => (
  <>
    <span className="max-w-[60ch] text-pretty">{hint}</span>
    <Button type="submit" variant="primary" disabled={!form.dirty || blocked} loading={form.busy} className="ml-auto">
      {label}
    </Button>
  </>
)
