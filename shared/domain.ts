import { labels } from './text.ts'

export const APP_NAME = 'Solva'

export const STATUSES = ['new', 'open', 'pending', 'hold', 'solved', 'closed'] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_LABELS: Record<Status, string> = labels({
  new: 'Neu',
  open: 'Offen',
  pending: 'Wartend',
  hold: 'Angehalten',
  solved: 'Gelöst',
  closed: 'Geschlossen',
})

export const ACTIVE_STATUSES: Status[] = ['new', 'open', 'pending', 'hold']
export const DONE_STATUSES: Status[] = ['solved', 'closed']

export const PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const
export type Priority = (typeof PRIORITIES)[number]

export const PRIORITY_LABELS: Record<Priority, string> = labels({
  urgent: 'Dringend',
  high: 'Hoch',
  normal: 'Normal',
  low: 'Niedrig',
})

export const TICKET_TYPES = ['question', 'incident', 'problem', 'task'] as const
export type TicketType = (typeof TICKET_TYPES)[number]

export const TYPE_LABELS: Record<TicketType, string> = labels({
  question: 'Frage',
  incident: 'Vorfall',
  problem: 'Problem',
  task: 'Aufgabe',
})

export const CHANNELS = ['email', 'form', 'api', 'agent'] as const
export type Channel = (typeof CHANNELS)[number]

export const CHANNEL_LABELS: Record<Channel, string> = labels({
  email: 'E-Mail',
  form: 'Kontaktformular',
  api: 'API',
  agent: 'Team',
})

export const DEMO_PASSWORD = 'polarhafen'

export const ROLES = ['owner', 'admin', 'agent'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_LABELS: Record<Role, string> = labels({
  owner: 'Inhaber',
  admin: 'Administrator',
  agent: 'Agent',
})

export const ROLE_HINTS: Record<Role, string> = labels({
  owner: 'Voller Zugriff, kann nicht entfernt werden',
  admin: 'Voller Zugriff inklusive Einstellungen',
  agent: 'Tickets, Kunden und Berichte',
})

export const FIELD_TYPES = ['text', 'number', 'select', 'date', 'checkbox'] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export const FIELD_LABELS: Record<FieldType, string> = labels({
  text: 'Text',
  number: 'Zahl',
  select: 'Auswahl',
  date: 'Datum',
  checkbox: 'Ja oder Nein',
})

export const TAG_COLORS = ['gray', 'blue', 'purple', 'pink', 'red', 'amber', 'green', 'teal'] as const
export type TagColor = (typeof TAG_COLORS)[number]

export const BUILTIN_VIEWS = ['mine', 'unassigned', 'open', 'pending', 'hold', 'snoozed', 'solved', 'all', 'spam', 'trash'] as const
export type BuiltinView = (typeof BUILTIN_VIEWS)[number]

export const VIEW_LABELS: Record<BuiltinView, string> = labels({
  mine: 'Meine Tickets',
  unassigned: 'Nicht zugewiesen',
  open: 'Offen',
  pending: 'Wartend',
  hold: 'Angehalten',
  snoozed: 'Zurückgestellt',
  solved: 'Gelöst',
  all: 'Alle Tickets',
  spam: 'Spam',
  trash: 'Papierkorb',
})

export const SORTS = ['recent', 'oldest', 'created', 'priority', 'sla'] as const
export type Sort = (typeof SORTS)[number]

export const SORT_LABELS: Record<Sort, string> = labels({
  recent: 'Letzte Aktivität',
  oldest: 'Am längsten wartend',
  created: 'Erstellungsdatum',
  priority: 'Priorität',
  sla: 'Nächste Frist',
})

export const isDone = (status: Status) => status === 'solved' || status === 'closed'
