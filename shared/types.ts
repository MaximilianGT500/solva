import type { BuiltinView, Channel, FieldType, Priority, Role, Sort, Status, TagColor, TicketType } from './domain.ts'
import type { BusinessHours } from './hours.ts'
import type { RuleAction, RuleCondition, RuleEvent } from './rules.ts'
import type { Language } from './text.ts'

export interface Address {
  name: string
  email: string
}

export interface PersonRef {
  id: number
  name: string
  email: string
}

export interface Named {
  id: number
  name: string
}

export interface Prefs {
  desktop: boolean
  sound: boolean
  notifyNew: boolean
  undoSeconds: number
  afterSend: 'stay' | 'next' | 'list'
  language?: Language
}

export const DEFAULT_PREFS: Prefs = {
  desktop: true,
  sound: false,
  notifyNew: true,
  undoSeconds: 10,
  afterSend: 'stay',
}

export interface Me extends PersonRef {
  role: Role
  signature: string
  away: boolean
  twoFactor: boolean
  prefs: Prefs
  language: Language
}

export interface AppState {
  setup: boolean
  demo: boolean
  workspace: string
  me: Me | null
  canReset: boolean
}

export interface Tag {
  id: number
  name: string
  color: TagColor
}

export interface CustomField {
  id: number
  name: string
  type: FieldType
  options: string[]
  inForm: boolean
  required: boolean
  tickets: number
}

export type FormField = Pick<CustomField, 'id' | 'name' | 'type' | 'options' | 'required'>

export interface TimeEntry {
  id: number
  user: Named | null
  minutes: number
  note: string
  createdAt: number
}

export interface ArticleSummary {
  id: number
  slug: string
  title: string
  category: string
  excerpt: string
  published: boolean
  views: number
  helpful: number
  unhelpful: number
  author: string | null
  updatedAt: number
}

export interface Article extends ArticleSummary {
  html: string
}

export interface HelpHit {
  slug: string
  title: string
  category: string
  excerpt: string
}

export interface HelpInfo {
  enabled: boolean
  title: string
  intro: string
  workspace: string
  form: boolean
  articles: HelpHit[]
}

export interface HelpArticle {
  slug: string
  title: string
  category: string
  html: string
  updatedAt: number
  related: HelpHit[]
}

export interface TagWithCount extends Tag {
  tickets: number
}

export interface TeamMember extends PersonRef {
  role: Role
  away: boolean
  disabled: boolean
  pending: boolean
  twoFactor: boolean
  teams: number[]
  openTickets: number
  lastSeenAt: number | null
  createdAt: number
}

export interface Team extends Named {
  members: number[]
  openTickets: number
}

export interface SlaState {
  replyDue: number | null
  solveDue: number | null
  replyBreached: boolean
  solveBreached: boolean
  paused: boolean
}

export interface TicketListItem {
  id: number
  subject: string
  snippet: string
  status: Status
  priority: Priority
  type: TicketType | null
  channel: Channel
  contact: PersonRef
  assignee: PersonRef | null
  team: Named | null
  mailbox: PersonRef | null
  tags: Tag[]
  unread: boolean
  draft: boolean
  failed: boolean
  lastFrom: 'contact' | 'team' | 'note'
  messageCount: number
  attachmentCount: number
  snoozedUntil: number | null
  sla: SlaState
  createdAt: number
  updatedAt: number
  lastMessageAt: number
  spam: boolean
  deleted: boolean
}

export interface TicketPage {
  items: TicketListItem[]
  total: number
  nextOffset: number | null
}

export interface TicketFilter {
  view?: BuiltinView
  status?: Status[]
  priority?: Priority[]
  type?: TicketType[]
  channel?: Channel[]
  assignee?: (number | 'me' | 'none')[]
  team?: (number | 'none')[]
  tag?: number[]
  mailbox?: number[]
  contact?: number
  organization?: number
  sla?: 'breached' | 'soon'
  unread?: boolean
  q?: string
}

export interface SavedView {
  id: number
  name: string
  filter: TicketFilter
  sort: Sort
  shared: boolean
  mine: boolean
}

export interface Counts {
  builtin: Record<BuiltinView, number>
  custom: Record<string, number>
  unread: number
}

export interface AttachmentInfo {
  id: string
  name: string
  mime: string
  size: number
  inline: boolean
}

export type MessageState = 'received' | 'queued' | 'sending' | 'sent' | 'failed' | 'bounced'

export interface MessageItem {
  kind: 'message'
  id: number
  type: 'inbound' | 'outbound' | 'note'
  author: PersonRef | null
  authorKind: 'user' | 'contact' | 'system'
  from: Address
  to: Address[]
  cc: Address[]
  bcc: Address[]
  subject: string
  html: string
  quoted: string | null
  original: string | null
  remoteImages: number
  automatic: boolean
  state: MessageState
  error: string | null
  sendAt: number | null
  attachments: AttachmentInfo[]
  createdAt: number
}

export type EventType =
  | 'created'
  | 'status'
  | 'priority'
  | 'type'
  | 'assignee'
  | 'team'
  | 'tags'
  | 'subject'
  | 'contact'
  | 'merged'
  | 'split'
  | 'snoozed'
  | 'woken'
  | 'spam'
  | 'trash'
  | 'sla'
  | 'bounce'
  | 'survey'
  | 'rule'
  | 'field'

export interface EventItem {
  kind: 'event'
  id: number
  type: EventType
  actor: Named | null
  source: 'user' | 'contact' | 'rule' | 'system'
  sourceName: string | null
  data: Record<string, unknown>
  createdAt: number
}

export type TimelineItem = MessageItem | EventItem

export interface Draft {
  mode: 'reply' | 'note' | 'forward'
  html: string
  to: Address[]
  cc: Address[]
  bcc: Address[]
  attachments: AttachmentInfo[]
  updatedAt: number
}

export interface Survey {
  score: 'good' | 'bad' | null
  comment: string | null
  answeredAt: number | null
  sentAt: number | null
}

export interface ContactSummary extends PersonRef {
  aliases: string[]
  phone: string
  title: string
  notes: string
  blocked: boolean
  organization: Named | null
  ticketCount: number
  openCount: number
  createdAt: number
  lastSeenAt: number | null
}

export interface TicketDetail extends Omit<TicketListItem, 'contact' | 'draft'> {
  contact: ContactSummary
  replyTo: Address
  cc: Address[]
  followers: PersonRef[]
  following: boolean
  mergedInto: number | null
  followUpOf: number | null
  firstResponseAt: number | null
  solvedAt: number | null
  survey: Survey
  draft: Draft | null
  fields: Record<number, string>
  time: TimeEntry[]
  timeline: TimelineItem[]
  related: { id: number; subject: string; status: Status; createdAt: number }[]
}

export interface Presence {
  id: number
  name: string
  state: 'viewing' | 'typing'
}

export interface OrganizationSummary extends Named {
  domains: string[]
  notes: string
  contacts: number
  tickets: number
  openTickets: number
  createdAt: number
}

export interface MacroActions {
  status?: Status
  priority?: Priority
  type?: TicketType
  assign?: 'me' | number
  addTags?: number[]
}

export interface Macro {
  id: number
  title: string
  html: string
  actions: MacroActions
  shared: boolean
  mine: boolean
  uses: number
  updatedAt: number
}

export interface Rule {
  id: number
  name: string
  enabled: boolean
  event: RuleEvent
  match: 'all' | 'any'
  conditions: RuleCondition[]
  actions: RuleAction[]
  runs: number
  lastRunAt: number | null
}

export interface SlaTargets {
  reply: number | null
  next: number | null
  solve: number | null
}

export interface SlaPolicy {
  id: number
  name: string
  enabled: boolean
  mailboxIds: number[]
  organizationIds: number[]
  targets: Record<Priority, SlaTargets>
}

export type Security = 'tls' | 'starttls' | 'none'

export interface ServerSettings {
  host: string
  port: number
  security: Security
  user: string
}

export type MailboxStatus = 'connected' | 'connecting' | 'syncing' | 'error' | 'paused'

export interface Mailbox {
  id: number
  name: string
  email: string
  imap: ServerSettings
  smtp: ServerSettings
  allowSelfSigned: boolean
  folder: string
  saveSent: boolean
  trackSent: boolean
  markSeen: boolean
  enabled: boolean
  signature: string
  autoReply: { enabled: boolean; subject: string; html: string }
  defaultAssignee: number | null
  defaultTeam: number | null
  status: MailboxStatus
  statusDetail: string | null
  progress: number | null
  lastSyncAt: number | null
  tickets: number
  createdAt: number
}

export interface MailboxLog {
  at: number
  level: 'info' | 'error'
  text: string
}

export interface MailboxInput {
  name: string
  email: string
  imap: ServerSettings & { password?: string }
  smtp: ServerSettings & { password?: string }
  allowSelfSigned: boolean
  importDays?: number
}

export interface Discovery {
  provider: string | null
  source: 'provider' | 'autoconfig' | 'dns' | 'guess' | 'none'
  imap: ServerSettings | null
  smtp: ServerSettings | null
  hint: string | null
  link: string | null
  blocked: boolean
}

export interface ConnectionResult {
  ok: boolean
  title: string
  hint: string | null
  certificate: boolean
  ms: number
}

export interface ConnectionTest {
  imap: ConnectionResult & { folders: string[] }
  smtp: ConnectionResult
}

export interface WorkspaceSettings {
  language: Language
  workspace: string
  publicUrl: string
  subjectToken: boolean
  quoteHistory: boolean
  senderName: 'mailbox' | 'agent' | 'both'
  hours: BusinessHours
  survey: { enabled: boolean; delayHours: number; subject: string; html: string }
  help: { enabled: boolean; title: string; intro: string }
  form: { enabled: boolean; mailboxId: number | null; title: string; intro: string; success: string }
  retention: { enabled: boolean; months: number }
}

export interface Notification {
  id: number
  type: 'assigned' | 'reply' | 'new' | 'mention' | 'sla' | 'failed' | 'mailbox' | 'survey' | 'rule'
  title: string
  body: string
  ticketId: number | null
  read: boolean
  createdAt: number
}

export interface Webhook {
  id: number
  name: string
  url: string
  format: 'json' | 'discord' | 'slack'
  events: string[]
  secret: string
  enabled: boolean
  lastStatus: number | null
  lastError: string | null
  lastAt: number | null
}

export interface ApiKey {
  id: number
  name: string
  prefix: string
  user: string
  createdAt: number
  lastUsedAt: number | null
}

export interface SessionInfo {
  id: string
  current: boolean
  device: string
  ip: string
  createdAt: number
  lastSeenAt: number
}

export interface AuditEntry {
  id: number
  user: string | null
  action: string
  detail: string
  createdAt: number
}

export interface Metric {
  value: number | null
  previous: number | null
}

export interface Report {
  from: number
  to: number
  created: Metric
  solved: Metric
  firstResponse: Metric
  resolution: Metric
  replies: Metric
  minutes: Metric
  satisfaction: Metric
  slaMet: Metric
  oneTouch: Metric
  backlog: { total: number; new: number; open: number; pending: number; hold: number; unassigned: number }
  series: { date: string; created: number; solved: number; backlog: number }[]
  heatmap: number[][]
  responseBuckets: { label: string; count: number }[]
  agents: {
    id: number
    name: string
    assigned: number
    solved: number
    replies: number
    minutes: number
    firstResponse: number | null
    satisfaction: number | null
  }[]
  mailboxes: { id: number; name: string; count: number }[]
  tags: { id: number; name: string; color: TagColor; count: number }[]
  priorities: { priority: Priority; count: number }[]
  surveys: { ticketId: number; subject: string; contact: string; score: 'good' | 'bad'; comment: string | null; at: number }[]
}

export interface SearchHit {
  id: number
  subject: string
  status: Status
  contact: string
  excerpt: string
  lastMessageAt: number
}

export interface SearchResult {
  tickets: SearchHit[]
  contacts: PersonRef[]
  organizations: Named[]
}

export type LiveEvent =
  | { type: 'ticket'; id: number }
  | { type: 'tickets' }
  | { type: 'presence'; id: number; users: Presence[] }
  | { type: 'mailbox'; id: number }
  | { type: 'notification'; notification: Notification }
  | { type: 'message-state'; ticketId: number; messageId: number; state: MessageState }
  | { type: 'refresh'; scope: string }
  | { type: 'hello' }

export interface Bootstrap {
  users: TeamMember[]
  teams: Team[]
  tags: TagWithCount[]
  mailboxes: Mailbox[]
  views: SavedView[]
  macros: Macro[]
  fields: CustomField[]
  settings: WorkspaceSettings
  fixedUrl: boolean
}
