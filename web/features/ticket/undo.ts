import { t } from '#shared/text.ts'
import type { Draft, TicketDetail } from '#shared/types.ts'
import { toast } from 'sonner'
import { api, errorText } from '@/lib/api.ts'
import { queryClient } from '@/lib/queries.ts'
import { createStore } from '@/lib/store.ts'

export const restored = createStore<{ ticketId: number; draft: Draft } | null>(null)

export async function undoSend(ticketId: number, messageId: number) {
  try {
    const draft = await api.post<Draft>(`/messages/${messageId}/cancel`)
    queryClient.setQueryData<TicketDetail>(['ticket', ticketId], (current) =>
      current
        ? { ...current, draft, timeline: current.timeline.filter((item) => item.kind !== 'message' || item.id !== messageId) }
        : current,
    )
    restored.set({ ticketId, draft })
    toast(t('Versand abgebrochen'), { description: t('Der Text liegt wieder als Entwurf bereit.') })
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['ticket', ticketId] }),
      queryClient.invalidateQueries({ queryKey: ['tickets'] }),
      queryClient.invalidateQueries({ queryKey: ['counts'] }),
    ])
    return true
  } catch (error) {
    toast.error(errorText(error))
    return false
  }
}
