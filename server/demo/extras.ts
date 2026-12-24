import { db } from '../db/index.ts'
import { createArticle, slugify } from '../services/articles.ts'
import { changeValues, createField } from '../services/fields.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

const articles = [
  {
    title: 'Rechnung herunterladen',
    category: 'Rechnungen',
    helpful: 41,
    unhelpful: 3,
    views: 512,
    html: '<p>Alle Rechnungen liegen im Kundenbereich, auch die aus früheren Jahren.</p><ol><li><p>Melden Sie sich im Kundenbereich an.</p></li><li><p>Öffnen Sie <strong>Vertrag und Rechnungen</strong>.</p></li><li><p>Klicken Sie neben dem Monat auf <strong>PDF</strong>.</p></li></ol><p>Soll die Rechnung künftig an eine andere Adresse gehen, tragen Sie sie unter <strong>Rechnungsadresse</strong> ein.</p>',
  },
  {
    title: 'Zahlungsart ändern',
    category: 'Rechnungen',
    helpful: 18,
    unhelpful: 2,
    views: 233,
    html: '<p>Sie können jederzeit zwischen Lastschrift und Überweisung wechseln. Die Änderung gilt ab der nächsten Rechnung.</p><ol><li><p>Öffnen Sie <strong>Vertrag und Rechnungen</strong>.</p></li><li><p>Wählen Sie unter <strong>Zahlungsart</strong> die neue Art aus.</p></li><li><p>Bestätigen Sie die Änderung.</p></li></ol>',
  },
  {
    title: 'Mails kommen nicht an oder landen im Spam',
    category: 'E-Mail',
    helpful: 67,
    unhelpful: 9,
    views: 894,
    html: '<p>Meist fehlt einer der drei Einträge, mit denen andere Mailserver Ihre Domain prüfen.</p><ul><li><p><strong>SPF</strong> sagt, welche Server für Sie senden dürfen.</p></li><li><p><strong>DKIM</strong> unterschreibt jede Mail.</p></li><li><p><strong>DMARC</strong> legt fest, was bei Fehlern passiert.</p></li></ul><p>Im Kundenbereich unter <strong>Domains</strong> setzen Sie alle drei mit einem Klick. Bis die Änderung überall gilt, vergehen bis zu 24 Stunden.</p>',
  },
  {
    title: 'Postfach auf dem Handy einrichten',
    category: 'E-Mail',
    helpful: 52,
    unhelpful: 4,
    views: 731,
    html: '<p>Sie brauchen Ihre Mailadresse, das Passwort des Postfachs und den Servernamen aus dem Kundenbereich.</p><ol><li><p>Legen Sie in Ihrer Mail-App ein neues Konto an und wählen Sie <strong>IMAP</strong>.</p></li><li><p>Tragen Sie den Servernamen für Eingang und Ausgang ein.</p></li><li><p>Wählen Sie für beide <strong>SSL/TLS</strong>.</p></li></ol>',
  },
  {
    title: 'Webseite aus einer Sicherung wiederherstellen',
    category: 'Webseite',
    helpful: 29,
    unhelpful: 1,
    views: 318,
    html: '<p>Wir sichern Ihre Webseite jede Nacht und heben die Sicherungen 30 Tage auf.</p><ol><li><p>Öffnen Sie <strong>Sicherungen</strong> und wählen Sie den Tag.</p></li><li><p>Entscheiden Sie, ob Sie Dateien, Datenbank oder beides zurückholen.</p></li><li><p>Starten Sie die Wiederherstellung. Sie dauert meist unter zehn Minuten.</p></li></ol><p>Was Sie seit der Sicherung geändert haben, geht dabei verloren.</p>',
  },
  {
    title: 'PHP-Version umstellen',
    category: 'Webseite',
    helpful: 0,
    unhelpful: 0,
    views: 0,
    draft: true,
    html: '<p>Die Version stellen Sie pro Domain ein. Prüfen Sie vorher, ob Ihre Erweiterungen sie unterstützen.</p>',
  },
]

const times: [string, number, number, string, number][] = [
  ['abbuchung', 1, 15, 'Buchungen geprüft', 7],
  ['abbuchung', 2, 10, 'Rücksprache Buchhaltung', 5],
]

export function addExtras(now: number, known: Map<string, number>) {
  const contract = createField({ name: 'Vertragsnummer', type: 'text', options: [], inForm: true, required: false })
  const product = createField({
    name: 'Produkt',
    type: 'select',
    options: ['Webhosting', 'E-Mail', 'Domain', 'Server'],
    inForm: true,
    required: false,
  })
  const callback = createField({ name: 'Rückruf erwünscht', type: 'checkbox', options: [], inForm: false, required: false })
  const rows = db.all<{ id: number; subject: string }>('SELECT id, subject FROM tickets WHERE spam = 0 ORDER BY id')
  for (const { id, subject } of rows) {
    if (id % 3 === 2) continue
    const kind = /mail|postfach|spam/i.test(subject)
      ? 'E-Mail'
      : /domain|dns/i.test(subject)
        ? 'Domain'
        : /server|php|ssl/i.test(subject)
          ? 'Server'
          : 'Webhosting'
    changeValues(id, { [contract]: `V-${20400 + id * 7}`, [product]: kind, ...(id % 11 === 0 ? { [callback]: '1' } : {}) })
  }
  for (const [key, user, minutes, note, ago] of times) {
    db.insert('time_entries', { ticket_id: known.get(key), user_id: user, minutes, note, created_at: now - ago * HOUR })
  }
  db.run(
    `INSERT INTO time_entries (ticket_id, user_id, minutes, note, created_at)
     SELECT id, solved_by, 5 + (id * 7) % 9 * 5, '', solved_at FROM tickets
     WHERE solved_by IS NOT NULL AND solved_at IS NOT NULL AND id % 4 <> 1`,
  )
  articles.forEach(({ title, category, html, helpful, unhelpful, views, draft }, index) => {
    createArticle({ title, category, html, published: !draft }, 1 + (index % 2))
    const at = now - (index * 9 + 4) * 24 * HOUR
    db.run(
      'UPDATE articles SET helpful = ?, unhelpful = ?, views = ?, created_at = ?, updated_at = ? WHERE slug = ?',
      helpful,
      unhelpful,
      views,
      at,
      at,
      slugify(title),
    )
  })
}
