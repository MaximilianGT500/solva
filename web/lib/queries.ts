import {
  infiniteQueryOptions,
  QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
  type InfiniteData,
} from '@tanstack/react-query'
import { toast } from 'sonner'
import type {
  AppState,
  ArticleSummary,
  Bootstrap,
  ContactSummary,
  Counts,
  Me,
  Notification,
  OrganizationSummary,
  SearchResult,
  TicketDetail,
  TicketListItem,
  TicketPage,
} from '#shared/types.ts'
import type { Priority, Status, TicketType } from '#shared/domain.ts'
import { language } from '#shared/text.ts'
import { chosenLanguage, switchLanguage } from '@/lib/language.ts'
import { api, ApiError, errorText, type Query } from './api.ts'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failures, error) => failures < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      refetchOnWindowFocus: true,
    },
    mutations: { onError: (error) => toast.error(errorText(error)) },
  },
})

export const stateQuery = queryOptions({
  queryKey: ['state'],
  queryFn: async () => {
    const state = await api.get<AppState>('/auth/state')
    if (!state.me) return state
    const chosen = state.me.prefs.language ? null : chosenLanguage()
    if (chosen) return { ...state, me: await api.patch<Me>('/me', { prefs: { language: chosen } }) }
    if (state.me.language !== language()) switchLanguage(state.me.language)
    return state
  },
  staleTime: Infinity,
})

export const bootstrapQuery = queryOptions({
  queryKey: ['bootstrap'],
  queryFn: () => api.get<Bootstrap>('/bootstrap'),
  staleTime: 5 * 60_000,
})

export const countsQuery = queryOptions({
  queryKey: ['counts'],
  queryFn: () => api.get<Counts>('/tickets/counts'),
})

export const ticketsQuery = (params: Query) =>
  infiniteQueryOptions({
    queryKey: ['tickets', params],
    queryFn: ({ pageParam, signal }) => api.get<TicketPage>('/tickets', { ...params, offset: pageParam, limit: 50 }, signal),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset,
    placeholderData: (previous) => previous,
  })

export const ticketQuery = (id: number) =>
  queryOptions({
    queryKey: ['ticket', id],
    queryFn: ({ signal }) => api.get<TicketDetail>(`/tickets/${id}`, undefined, signal),
  })

export interface ContactPage {
  items: ContactSummary[]
  total: number
  nextOffset: number | null
}

export const contactsQuery = (params: Query) =>
  infiniteQueryOptions({
    queryKey: ['contacts', params],
    queryFn: ({ pageParam, signal }) => api.get<ContactPage>('/contacts', { ...params, offset: pageParam, limit: 50 }, signal),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset,
    placeholderData: (previous) => previous,
  })

export const contactQuery = (id: number) =>
  queryOptions({ queryKey: ['contact', id], queryFn: () => api.get<ContactSummary>(`/contacts/${id}`) })

export const organizationsQuery = (q = '') =>
  queryOptions({
    queryKey: ['organizations', q],
    queryFn: () => api.get<OrganizationSummary[]>('/organizations', { q }),
    placeholderData: (previous) => previous,
  })

export const organizationQuery = (id: number) =>
  queryOptions({ queryKey: ['organization', id], queryFn: () => api.get<OrganizationSummary>(`/organizations/${id}`) })

export const notificationsQuery = queryOptions({
  queryKey: ['notifications'],
  queryFn: () => api.get<{ items: Notification[]; unread: number }>('/notifications'),
})

export const searchQuery = (q: string) =>
  queryOptions({
    queryKey: ['search', q],
    queryFn: ({ signal }) => api.get<SearchResult>('/search', { q }, signal),
    enabled: q.trim().length > 1,
    placeholderData: (previous) => previous,
  })

export const articlesQuery = queryOptions({ queryKey: ['articles'], queryFn: () => api.get<ArticleSummary[]>('/articles') })

export const useBootstrap = () => useSuspenseQuery(bootstrapQuery).data
export const useAppState = () => useSuspenseQuery(stateQuery).data
export const useMe = () => useAppState().me as Me
export const useIsAdmin = () => useMe().role !== 'agent'

export interface TicketPatchInput {
  status?: Status
  priority?: Priority
  type?: TicketType | null
  assignee?: number | 'me' | null
  team?: number | null
  addTags?: number[]
  removeTags?: number[]
  tags?: number[]
  subject?: string
  contactId?: number
  cc?: { name: string; email: string }[]
  snoozedUntil?: number | null
  spam?: boolean
  trashed?: boolean
  fields?: Record<number, string | null>
}

type Listed = Pick<
  TicketListItem,
  'status' | 'priority' | 'type' | 'assignee' | 'team' | 'tags' | 'subject' | 'snoozedUntil' | 'spam' | 'deleted'
>

function applyPatch<T extends Listed>(ticket: T, patch: TicketPatchInput, data: Bootstrap | undefined, me: Me | null): T {
  const next: T = { ...ticket }
  if (patch.status) next.status = patch.status
  if (patch.priority) next.priority = patch.priority
  if (patch.type !== undefined) next.type = patch.type
  if (patch.subject !== undefined) next.subject = patch.subject
  if (patch.snoozedUntil !== undefined) next.snoozedUntil = patch.snoozedUntil
  if (patch.spam !== undefined) next.spam = patch.spam
  if (patch.trashed !== undefined) next.deleted = patch.trashed
  if (patch.assignee !== undefined) {
    const id = patch.assignee === 'me' ? me?.id : patch.assignee
    const user = data?.users.find((entry) => entry.id === id)
    next.assignee = user ? { id: user.id, name: user.name, email: user.email } : null
    if (user && ticket.status === 'new' && !patch.status) next.status = 'open'
  }
  if (patch.team !== undefined) next.team = data?.teams.find((entry) => entry.id === patch.team) ?? null
  if (patch.tags || patch.addTags || patch.removeTags) {
    const wanted = new Set(patch.tags ?? ticket.tags.map((tag) => tag.id))
    for (const id of patch.addTags ?? []) wanted.add(id)
    for (const id of patch.removeTags ?? []) wanted.delete(id)
    next.tags = (data?.tags ?? ticket.tags).filter((tag) => wanted.has(tag.id))
  }
  return next
}

export function useTicketPatch() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ ids, patch }: { ids: number[]; patch: TicketPatchInput }) => api.patch<{ ids: number[] }>('/tickets', { ids, patch }),
    onMutate: async ({ ids, patch }) => {
      await client.cancelQueries({ queryKey: ['tickets'] })
      const data = client.getQueryData(bootstrapQuery.queryKey)
      const me = client.getQueryData(stateQuery.queryKey)?.me ?? null
      const lists = client.getQueriesData<InfiniteData<TicketPage>>({ queryKey: ['tickets'] })
      const details = ids.map((id) => [id, client.getQueryData<TicketDetail>(['ticket', id])] as const)
      const wanted = new Set(ids)
      client.setQueriesData<InfiniteData<TicketPage>>({ queryKey: ['tickets'] }, (current) =>
        current
          ? {
              ...current,
              pages: current.pages.map((page) => ({
                ...page,
                items: page.items.map((item) => (wanted.has(item.id) ? applyPatch(item, patch, data, me) : item)),
              })),
            }
          : current,
      )
      for (const [id, detail] of details) {
        if (!detail) continue
        const fields = Object.fromEntries(Object.entries({ ...detail.fields, ...patch.fields }).filter(([, value]) => value !== null))
        client.setQueryData<TicketDetail>(['ticket', id], {
          ...applyPatch(detail, patch, data, me),
          fields: fields as TicketDetail['fields'],
        })
      }
      return { lists, details }
    },
    onError: (error, _input, context) => {
      for (const [key, value] of context?.lists ?? []) client.setQueryData(key, value)
      for (const [id, value] of context?.details ?? []) if (value) client.setQueryData(['ticket', id], value)
      toast.error(errorText(error))
    },
    onSettled: (_result, _error, { ids }) => {
      void client.invalidateQueries({ queryKey: ['tickets'] })
      void client.invalidateQueries({ queryKey: ['counts'] })
      for (const id of ids) void client.invalidateQueries({ queryKey: ['ticket', id] })
    },
  })
}
