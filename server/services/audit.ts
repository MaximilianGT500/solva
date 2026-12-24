import { t } from '../../shared/text.ts'
import type { AuditEntry } from '../../shared/types.ts'
import { db } from '../db/index.ts'

export function audit(userId: number | null, action: string, detail = '') {
  db.insert('audit', { user_id: userId, action, detail, created_at: Date.now() })
}

export function auditLog(offset = 0, limit = 50) {
  const items = db.all<AuditEntry>(
    `SELECT a.id, u.name AS user, a.action, a.detail, a.created_at AS createdAt
     FROM audit a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.id DESC LIMIT ? OFFSET ?`,
    limit + 1,
    offset,
  )
  return {
    items: items.slice(0, limit).map((entry) => ({ ...entry, action: t(entry.action) })),
    nextOffset: items.length > limit ? offset + limit : null,
  }
}
