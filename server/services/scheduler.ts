import { t } from '../../shared/text.ts'
import { db } from '../db/index.ts'
import type { AttachmentRow } from '../db/rows.ts'
import { hub } from '../lib/hub.ts'
import { SYSTEM } from './actor.ts'
import { atomic } from './events.ts'
import { newTicketWatchers, notify } from './notifications.ts'
import { runTimedRules } from './rules.ts'
import { getSettings } from './settings.ts'
import { checkDeadlines } from './sla.ts'
import { sendDueSurveys } from './survey.ts'
import { activeUser, getTicket, purgeTickets, releaseFiles, updateTickets, usedInTemplate } from './tickets.ts'

type Job = () => void | Promise<unknown>

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const PURGE_BATCH = 500

const idsOf = (sql: string, ...params: number[]) => db.all<{ id: number }>(sql, ...params).map((row) => row.id)

export function wakeTickets() {
  const due = idsOf('SELECT id FROM tickets WHERE snoozed_until <= ? AND merged_into IS NULL', Date.now())
  for (const id of due) {
    atomic(() => {
      const ticket = getTicket(id)!
      const hidden = ticket.spam || ticket.deleted_at
      updateTickets([id], hidden ? { snoozedUntil: null } : { snoozedUntil: null, status: 'open' }, SYSTEM)
      if (hidden) return
      const assignee = activeUser(ticket.assignee_id)
      notify(assignee ? [assignee] : newTicketWatchers(), () => ({
        type: 'rule',
        title: t('Zurückgestelltes Ticket ist wieder da'),
        body: ticket.subject,
        ticketId: id,
      }))
    })
  }
}

async function clearFiles() {
  const orphans = db
    .all<AttachmentRow>(
      `SELECT * FROM attachments a WHERE a.message_id IS NULL AND a.created_at < ? AND NOT EXISTS (
         SELECT 1 FROM drafts d, json_each(d.data, '$.attachments') used WHERE used.value = a.id)`,
      Date.now() - 48 * HOUR,
    )
    .filter((file) => !usedInTemplate(file.id))
  for (const file of orphans) db.run('DELETE FROM attachments WHERE id = ?', file.id)
  await releaseFiles(orphans.map((file) => file.hash))
}

function clearRecords() {
  const now = Date.now()
  db.run('DELETE FROM sessions WHERE expires_at < ?', now)
  db.run('DELETE FROM tokens WHERE expires_at < ?', now)
  db.run('DELETE FROM notifications WHERE created_at < ?', now - 60 * DAY)
  db.exec('PRAGMA optimize')
}

async function emptyTrash() {
  const ids = idsOf('SELECT id FROM tickets WHERE deleted_at < ? LIMIT ?', Date.now() - 30 * DAY, PURGE_BATCH)
  if (ids.length) await purgeTickets(ids)
}

async function applyRetention() {
  const { retention } = getSettings()
  if (!retention.enabled) return
  const limit = new Date()
  limit.setMonth(limit.getMonth() - retention.months)
  const ids = idsOf(
    `SELECT id FROM tickets WHERE status IN ('solved', 'closed') AND merged_into IS NULL
       AND max(last_message_at, COALESCE(solved_at, 0)) < ? LIMIT ?`,
    limit.getTime(),
    PURGE_BATCH,
  )
  if (ids.length) await purgeTickets(ids)
}

async function runAll(jobs: Record<string, Job>) {
  for (const [name, job] of Object.entries(jobs)) {
    try {
      await job()
    } catch (error) {
      console.error(`${name} ist fehlgeschlagen:`, error)
    }
  }
}

export const everyMinute = () =>
  runAll({
    'Fristen prüfen': checkDeadlines,
    'Zeitregeln ausführen': runTimedRules,
    'Zurückgestellte wecken': wakeTickets,
    'Umfragen verschicken': sendDueSurveys,
  })

export const everyHour = () =>
  runAll({
    'Abgelaufenes löschen': clearRecords,
    'Papierkorb leeren': emptyTrash,
    'Aufbewahrungsfrist anwenden': applyRetention,
    'Verwaiste Dateien löschen': clearFiles,
  })

function repeat(interval: number, first: number, job: Job) {
  let busy = false
  const run = async () => {
    if (busy) return
    busy = true
    try {
      await job()
    } finally {
      busy = false
    }
  }
  const start = setTimeout(run, first)
  const timer = setInterval(run, interval)
  return () => {
    clearTimeout(start)
    clearInterval(timer)
  }
}

export function startScheduler(): () => void {
  const stops = [
    repeat(20 * SECOND, 20 * SECOND, () => hub.prune()),
    repeat(MINUTE, 3 * SECOND, everyMinute),
    repeat(HOUR, 30 * SECOND, everyHour),
  ]
  return () => stops.forEach((stop) => stop())
}
