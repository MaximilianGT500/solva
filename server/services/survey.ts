import { labels, t } from '../../shared/text.ts'
import type { Survey } from '../../shared/types.ts'
import { db } from '../db/index.ts'
import type { TicketRow } from '../db/rows.ts'
import { randomToken } from '../lib/crypto.ts'
import { addEvent, afterCommit, atomic } from './events.ts'
import { mayWriteTo, sendAutomatic } from './messages.ts'
import { notify } from './notifications.ts'
import { getInternal, getSettings, publicUrl, setInternal } from './settings.ts'
import { activeUser, contactOf, touch } from './tickets.ts'
import { fireWebhooks } from './webhooks.ts'

type Score = NonNullable<Survey['score']>

const HOUR = 3_600_000
const LATEST = 72 * HOUR
const BATCH = 50
const SINCE = 'survey-since'
const SCORES: Record<Score, string> = labels({ good: 'Gut', bad: 'Nicht gut' })

function sendSurvey(ticket: TicketRow) {
  const { survey } = getSettings()
  const token = randomToken()
  const link = (score: Score) => ({ label: SCORES[score], url: `${publicUrl()}/bewerten/${token}?score=${score}` })
  atomic(() => {
    db.update('tickets', ticket.id, { survey_token: token, survey_sent_at: Date.now() })
    if (!mayWriteTo(ticket)) return
    sendAutomatic(ticket.id, {
      subject: survey.subject,
      html: survey.html,
      links: [link('good'), link('bad')],
    })
  })
}

function enabledSince() {
  const known = Number(getInternal(SINCE)) || null
  if (getSettings().survey.enabled) {
    if (!known) setInternal(SINCE, String(Date.now()))
    return known ?? Date.now()
  }
  if (known) setInternal(SINCE, '')
  return null
}

export function sendDueSurveys(): void {
  const { survey } = getSettings()
  const since = enabledSince()
  if (since === null || !publicUrl() || !db.value('SELECT id FROM mailboxes LIMIT 1')) return
  const due = Date.now() - survey.delayHours * HOUR
  const tickets = db.all<TicketRow>(
    `SELECT t.* FROM tickets t
     WHERE t.solved_at <= ? AND t.solved_at >= ? AND t.survey_sent_at IS NULL AND t.reply_count > 0
       AND t.imported = 0 AND t.spam = 0 AND t.deleted_at IS NULL AND t.merged_into IS NULL
       AND EXISTS (SELECT 1 FROM messages m WHERE m.ticket_id = t.id AND m.type = 'inbound' AND m.automatic = 0)
     ORDER BY t.solved_at LIMIT ?`,
    due,
    Math.max(due - LATEST, since),
    BATCH,
  )
  for (const ticket of tickets) {
    try {
      sendSurvey(ticket)
    } catch (error) {
      db.update('tickets', ticket.id, { survey_sent_at: Date.now() })
      console.error(`Umfrage zu Ticket #${ticket.id} konnte nicht verschickt werden:`, error)
    }
  }
}

const findTicket = (token: string) => db.get<TicketRow>('SELECT * FROM tickets WHERE survey_token = ? AND deleted_at IS NULL', token)

export function surveyByToken(token: string): { workspace: string; subject: string; score: Score | null } | null {
  const ticket = findTicket(token)
  return ticket ? { workspace: getSettings().workspace, subject: ticket.subject, score: ticket.survey_score } : null
}

export function answerSurvey(token: string, score: Score, comment?: string): void {
  atomic(() => {
    const ticket = findTicket(token)
    if (!ticket) return
    const text = comment?.trim() || ticket.survey_comment
    if (ticket.survey_score === score && ticket.survey_comment === text) return
    const contact = contactOf(ticket)
    db.update('tickets', ticket.id, { survey_score: score, survey_comment: text, survey_at: Date.now() })
    db.run(`DELETE FROM events WHERE ticket_id = ? AND type = 'survey'`, ticket.id)
    addEvent(ticket.id, 'survey', { kind: 'contact', id: contact.id, name: contact.name }, { score, comment: text })
    const assignee = activeUser(ticket.assignee_id)
    if (assignee) {
      notify([assignee], () => ({
        type: 'survey',
        title: t('{name} bewertet mit „{score}“', { name: contact.name, score: SCORES[score] }),
        body: text ?? ticket.subject,
        ticketId: ticket.id,
      }))
    }
    touch(ticket.id)
    afterCommit(() => fireWebhooks('survey.answered', ticket.id, { score, comment: text }))
  })
}
