import type { Channel, FieldType, Priority, Role, Status, TagColor, TicketType } from '../../shared/domain.ts'
import type { MessageState } from '../../shared/types.ts'

export interface UserRow {
  id: number
  name: string
  email: string
  password: string | null
  role: Role
  signature: string
  prefs: string
  away: number
  disabled: number
  totp_secret: string | null
  totp_enabled: number
  totp_last: number
  recovery: string
  last_seen_at: number | null
  created_at: number
}

export interface MailboxRow {
  id: number
  name: string
  email: string
  imap_host: string
  imap_port: number
  imap_security: 'tls' | 'starttls' | 'none'
  imap_user: string
  imap_secret: string
  smtp_host: string
  smtp_port: number
  smtp_security: 'tls' | 'starttls' | 'none'
  smtp_user: string
  smtp_secret: string
  allow_self_signed: number
  folder: string
  save_sent: number
  track_sent: number
  mark_seen: number
  enabled: number
  demo: number
  signature: string
  auto_reply: number
  auto_reply_subject: string
  auto_reply_html: string
  default_assignee: number | null
  default_team: number | null
  import_days: number
  import_done: number
  uid_validity: string | null
  last_uid: number
  sent_validity: string | null
  sent_uid: number
  last_sync_at: number | null
  created_at: number
}

export interface ContactRow {
  id: number
  name: string
  email: string
  phone: string
  title: string
  notes: string
  organization_id: number | null
  blocked: number
  last_seen_at: number | null
  created_at: number
}

export interface OrganizationRow {
  id: number
  name: string
  domains: string
  notes: string
  created_at: number
}

export interface TicketRow {
  id: number
  subject: string
  snippet: string
  status: Status
  priority: Priority
  type: TicketType | null
  channel: Channel
  mailbox_id: number | null
  contact_id: number
  assignee_id: number | null
  team_id: number | null
  cc: string
  message_count: number
  attachment_count: number
  reply_count: number
  reopen_count: number
  last_from: 'contact' | 'team' | 'note'
  last_message_at: number
  last_inbound_at: number | null
  waiting_since: number | null
  first_response_at: number | null
  solved_at: number | null
  solved_by: number | null
  closed_at: number | null
  snoozed_until: number | null
  spam: number
  deleted_at: number | null
  merged_into: number | null
  follow_up_of: number | null
  sla_id: number | null
  reply_due: number | null
  solve_due: number | null
  solve_left: number | null
  reply_breached: number
  solve_breached: number
  alerted_due: number
  survey_token: string | null
  survey_sent_at: number | null
  survey_score: 'good' | 'bad' | null
  survey_comment: string | null
  survey_at: number | null
  imported: number
  created_by: number | null
  created_at: number
  updated_at: number
}

export interface MessageRow {
  id: number
  ticket_id: number
  type: 'inbound' | 'outbound' | 'note'
  user_id: number | null
  contact_id: number | null
  mailbox_id: number | null
  from_name: string
  from_email: string
  recipients: string
  cc: string
  bcc: string
  subject: string
  html: string
  text: string
  quoted: string | null
  original: string | null
  remote_images: number
  headers: string | null
  message_id: string | null
  in_reply_to: string | null
  refs: string
  automatic: number
  state: MessageState
  error: string | null
  attempts: number
  send_at: number | null
  sent_at: number | null
  undo: string | null
  created_at: number
}

export interface AttachmentRow {
  id: string
  ticket_id: number | null
  message_id: number | null
  user_id: number | null
  name: string
  mime: string
  size: number
  hash: string
  cid: string | null
  inline: number
  created_at: number
}

export interface EventRow {
  id: number
  ticket_id: number
  type: string
  user_id: number | null
  source: 'user' | 'contact' | 'rule' | 'system'
  source_name: string | null
  data: string
  created_at: number
}

export interface TagRow {
  id: number
  name: string
  color: TagColor
}

export interface MacroRow {
  id: number
  title: string
  html: string
  actions: string
  user_id: number | null
  shared: number
  uses: number
  updated_at: number
}

export interface RuleRow {
  id: number
  name: string
  enabled: number
  event: string
  match: 'all' | 'any'
  conditions: string
  actions: string
  position: number
  runs: number
  last_run_at: number | null
}

export interface SlaRow {
  id: number
  name: string
  enabled: number
  position: number
  mailbox_ids: string
  organization_ids: string
  targets: string
}

export interface WebhookRow {
  id: number
  name: string
  url: string
  format: 'json' | 'discord' | 'slack'
  events: string
  secret: string
  enabled: number
  last_status: number | null
  last_error: string | null
  last_at: number | null
}

export interface NotificationRow {
  id: number
  user_id: number
  ticket_id: number | null
  type: string
  title: string
  body: string
  read_at: number | null
  created_at: number
}

export interface FieldRow {
  id: number
  name: string
  type: FieldType
  options: string
  in_form: number
  required: number
  position: number
  created_at: number
}

export interface ArticleRow {
  id: number
  slug: string
  title: string
  category: string
  html: string
  text: string
  published: number
  views: number
  helpful: number
  unhelpful: number
  user_id: number | null
  created_at: number
  updated_at: number
}
