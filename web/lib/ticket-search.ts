import {
  BUILTIN_VIEWS,
  CHANNELS,
  PRIORITIES,
  SORTS,
  STATUSES,
  TICKET_TYPES,
  VIEW_LABELS,
  type BuiltinView,
  type Sort,
} from '#shared/domain.ts'
import { t } from '#shared/text.ts'
import type { SavedView, TicketFilter } from '#shared/types.ts'

export interface TicketSearch {
  view?: string
  saved?: string
  status?: string
  priority?: string
  type?: string
  channel?: string
  assignee?: string
  team?: string
  tag?: string
  mailbox?: string
  contact?: string
  organization?: string
  sla?: string
  unread?: string
  q?: string
  sort?: string
}

export interface BoardSearch extends TicketSearch {
  gruppe?: string
}

const KEYS = [
  'view',
  'saved',
  'status',
  'priority',
  'type',
  'channel',
  'assignee',
  'team',
  'tag',
  'mailbox',
  'contact',
  'organization',
  'sla',
  'unread',
  'q',
  'sort',
] as const satisfies readonly (keyof TicketSearch)[]

export const FILTER_KEYS = [
  'status',
  'priority',
  'assignee',
  'team',
  'tag',
  'mailbox',
  'type',
  'channel',
  'sla',
  'unread',
] as const satisfies readonly (keyof TicketSearch)[]

export function cleanSearch(input: Record<string, unknown>): TicketSearch {
  const output: TicketSearch = {}
  for (const key of KEYS) {
    const value = input[key]
    if (value !== undefined && value !== null && value !== '') output[key] = String(value)
  }
  return output
}

const pick = <T extends string>(value: string | undefined, allowed: readonly T[]) => {
  const list = (value ?? '').split(',').filter((part): part is T => allowed.includes(part as T))
  return list.length ? list : undefined
}

const ids = <T extends string>(value: string | undefined, words: readonly T[]) => {
  const list = (value ?? '')
    .split(',')
    .map((part) => (words.includes(part as T) ? (part as T) : Number(part)))
    .filter((part) => typeof part === 'string' || (Number.isInteger(part) && part > 0))
  return list.length ? list : undefined
}

export function toFilter(search: TicketSearch): TicketFilter {
  const filter: TicketFilter = {
    view: BUILTIN_VIEWS.includes(search.view as BuiltinView) ? (search.view as BuiltinView) : undefined,
    status: pick(search.status, STATUSES),
    priority: pick(search.priority, PRIORITIES),
    type: pick(search.type, TICKET_TYPES),
    channel: pick(search.channel, CHANNELS),
    assignee: ids(search.assignee, ['me', 'none']),
    team: ids(search.team, ['none']),
    tag: ids(search.tag, []) as number[] | undefined,
    mailbox: ids(search.mailbox, []) as number[] | undefined,
    contact: Number(search.contact) || undefined,
    organization: Number(search.organization) || undefined,
    sla: search.sla === 'breached' || search.sla === 'soon' ? search.sla : undefined,
    unread: search.unread === '1' ? true : undefined,
    q: search.q || undefined,
  }
  return Object.fromEntries(Object.entries(filter).filter(([, value]) => value !== undefined))
}

export function fromFilter(filter: TicketFilter): TicketSearch {
  const output: Record<string, string> = {}
  for (const [key, value] of Object.entries(filter)) {
    if (value === undefined || value === null || value === false) continue
    output[key] = value === true ? '1' : Array.isArray(value) ? value.join(',') : String(value)
  }
  return cleanSearch(output)
}

export function resolveSearch(search: TicketSearch, views: SavedView[]) {
  const saved = views.find((view) => String(view.id) === search.saved)
  const { saved: _saved, sort, ...rest } = search
  const own = Object.keys(rest).length > 0
  const base: TicketSearch = saved && !own ? fromFilter(saved.filter) : { ...rest }
  if (!base.view) base.view = saved || base.q ? 'all' : 'open'
  const wanted = sort ?? saved?.sort
  const active: Sort = SORTS.includes(wanted as Sort) ? (wanted as Sort) : 'recent'
  const title = saved?.name ?? VIEW_LABELS[base.view as BuiltinView] ?? t('Tickets')
  return { saved, params: base, sort: active, title, modified: Boolean(saved) && (own || (sort !== undefined && sort !== saved?.sort)) }
}

export const hasFilters = (search: TicketSearch) => FILTER_KEYS.some((key) => search[key]) || Boolean(search.q)
