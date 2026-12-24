import { Readable } from 'node:stream'
import SMTPConnection, { type SMTPConnectionOptions, type SMTPConnectionSendInfo } from 'nodemailer/lib/smtp-connection'
import { t } from '../../shared/text.ts'
import type { Address } from '../../shared/types.ts'
import { db } from '../db/index.ts'
import type { MailboxRow, MessageRow } from '../db/rows.ts'
import { markBounced, markFailed, markSending, markSent } from '../services/messages.ts'
import { composeMessage, composeSystem, type ComposedMail } from './compose.ts'
import { describeError, problemText, type ServerInfo } from './errors.ts'
import { savesSent } from './providers.ts'
import { accountOf, fileSentCopy, journal, type Account } from './sync.ts'

const PARALLEL = 3
const TICK = 1000
const IDLE_CLOSE = 30_000
const COPY_RETRY = 30_000
const CHUNK = 64 * 1024

const smtpOptions = (account: Account): SMTPConnectionOptions => ({
  host: account.host,
  port: account.port,
  secure: account.security === 'tls',
  requireTLS: account.security === 'starttls',
  ignoreTLS: account.security === 'none',
  tls: { rejectUnauthorized: !account.allowSelfSigned, minVersion: 'TLSv1.2' },
  connectionTimeout: 20_000,
  greetingTimeout: 15_000,
  dnsTimeout: 10_000,
  socketTimeout: 5 * 60_000,
})

export function openSmtp(account: Account, limits: SMTPConnectionOptions = {}) {
  return new Promise<SMTPConnection>((done, fail) => {
    const connection = new SMTPConnection({ ...smtpOptions(account), ...limits })
    const reject = (error: Error) => {
      fail(error)
      connection.close()
    }
    connection.on('error', reject)
    connection.once('end', () => fail(Object.assign(new Error(t('Verbindung beendet')), { code: 'ECONNRESET' })))
    connection.connect((error) => {
      if (error) return reject(error)
      if (!account.user) return done(connection)
      connection.login({ user: account.user, pass: account.password }, (refused) => (refused ? reject(refused) : done(connection)))
    })
  })
}

interface Line {
  connection: SMTPConnection
  key: string
  timer: NodeJS.Timeout
}

class UnclearDelivery extends Error {}

const lines = new Map<number, Line[]>()

function closeLines(mailboxId: number) {
  for (const { connection, timer } of lines.get(mailboxId) ?? []) {
    clearTimeout(timer)
    connection.quit()
  }
  lines.delete(mailboxId)
}

function borrow(mailboxId: number, key: string) {
  const idle = lines.get(mailboxId) ?? []
  const line = idle.find((entry) => entry.key === key && !entry.connection.destroyed)
  if (!line) return null
  clearTimeout(line.timer)
  lines.set(
    mailboxId,
    idle.filter((entry) => entry !== line),
  )
  return line.connection
}

function giveBack(mailboxId: number, key: string, connection: SMTPConnection) {
  if (connection.destroyed) return
  if (stopping) return connection.quit()
  const line: Line = { connection, key, timer: setTimeout(() => connection.quit(), IDLE_CLOSE) }
  line.timer.unref()
  lines.set(mailboxId, [...(lines.get(mailboxId) ?? []), line])
}

function forgetLine(mailboxId: number, connection: SMTPConnection) {
  const idle = lines.get(mailboxId) ?? []
  clearTimeout(idle.find((line) => line.connection === connection)?.timer)
  lines.set(
    mailboxId,
    idle.filter((line) => line.connection !== connection),
  )
}

function transmit(connection: SMTPConnection, mail: ComposedMail) {
  let started = false
  let handed = false
  const source = Readable.from(
    (function* () {
      started = true
      for (let at = 0; at < mail.raw.length; at += CHUNK) yield mail.raw.subarray(at, at + CHUNK)
      handed = true
    })(),
  )
  return new Promise<{ info: SMTPConnectionSendInfo } | { retry: Error }>((done, fail) => {
    connection.send({ ...mail.envelope, size: mail.raw.length }, source, (error, info) => {
      if (!error) return done({ info })
      if (error.responseCode) return fail(error)
      if (handed) return fail(new UnclearDelivery(error.message))
      if (started) return fail(error)
      done({ retry: error })
    })
  })
}

const reset = (connection: SMTPConnection) =>
  new Promise<void>((done) => {
    connection.once('end', done)
    connection.reset((error) => {
      connection.off('end', done)
      if (error) connection.close()
      done()
    })
  })

async function openLine(mailboxId: number, account: Account) {
  const connection = await openSmtp(account)
  connection.once('end', () => forgetLine(mailboxId, connection))
  return connection
}

async function submit(mailbox: MailboxRow, mail: ComposedMail): Promise<SMTPConnectionSendInfo> {
  const account = accountOf(mailbox, 'smtp')
  const key = JSON.stringify(account)
  const used = borrow(mailbox.id, key)
  for (const connection of used ? [used, null] : [null]) {
    const line = connection ?? (await openLine(mailbox.id, account))
    try {
      const outcome = await transmit(line, mail)
      if ('info' in outcome) {
        giveBack(mailbox.id, key, line)
        return outcome.info
      }
      line.close()
      if (!connection) throw outcome.retry
    } catch (error) {
      if ((error as { responseCode?: number }).responseCode) {
        await reset(line)
        giveBack(mailbox.id, key, line)
      } else {
        line.close()
      }
      throw error
    }
  }
  throw new Error(t('Die Nachricht wurde nicht übergeben.'))
}

const running = new Set<number>()
const copies = new Set<Promise<void>>()
let timer: NodeJS.Timeout | null = null
let stopping = false

const smtpInfo = (mailbox: MailboxRow): ServerInfo => ({
  kind: 'smtp',
  host: mailbox.smtp_host,
  port: mailbox.smtp_port,
  security: mailbox.smtp_security,
})

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms).unref())

function keepCopy(mailbox: MailboxRow, mail: ComposedMail) {
  if (!mailbox.save_sent || savesSent(mailbox.smtp_host)) return
  const work = (async () => {
    for (const wait of [0, COPY_RETRY]) {
      try {
        if (wait) await pause(wait)
        if (wait && stopping) return
        return await fileSentCopy(mailbox, mail.raw, mail.messageId)
      } catch (error) {
        const problem = describeError(error, {
          kind: 'imap',
          host: mailbox.imap_host,
          port: mailbox.imap_port,
          security: mailbox.imap_security,
        })
        journal.log(mailbox.id, t('Die Kopie im Gesendet-Ordner fehlt. {problem}', { problem: problemText(problem) }), 'error')
      }
    }
  })()
  copies.add(work)
  void work.finally(() => copies.delete(work))
}

const names = (mail: ComposedMail) => mail.envelope.to.slice(0, 3).join(', ') + (mail.envelope.to.length > 3 ? t(' und weitere') : '')

async function deliver(message: MessageRow) {
  const mailbox = message.mailbox_id && db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', message.mailbox_id)
  if (!mailbox) return markFailed(message.id, t('Das Postfach für diese Nachricht gibt es nicht mehr.'), true)
  if (!mailbox.enabled) {
    return markFailed(
      message.id,
      t('Das Postfach „{name}“ ist pausiert. Aktiviere es und sende die Nachricht erneut.', { name: mailbox.name }),
      true,
    )
  }
  markSending(message.id)
  let mail: ComposedMail
  try {
    mail = await composeMessage(message, mailbox)
  } catch (error) {
    return markFailed(message.id, (error as Error).message, true)
  }
  try {
    const info = await submit(mailbox, mail)
    if (info.serverMessageId && info.serverMessageId !== message.message_id) {
      db.update('messages', message.id, { message_id: info.serverMessageId })
    }
    markSent(message.id)
    journal.log(mailbox.id, t('Nachricht an {mail} verschickt.', { mail: names(mail) }))
    for (const refused of info.rejectedErrors ?? []) {
      const problem = describeError(refused, smtpInfo(mailbox))
      markBounced(info.serverMessageId ?? mail.messageId, refused.recipient ?? '', problemText(problem))
    }
    keepCopy(mailbox, mail)
  } catch (error) {
    if (error instanceof UnclearDelivery) {
      const text = t(
        'Die Verbindung brach ab, bevor der Server den Empfang bestätigt hat. Die Mail kann trotzdem angekommen sein. Prüfe das, bevor du sie erneut sendest.',
      )
      journal.log(mailbox.id, t('Nachricht an {mail}: {text}', { mail: names(mail), text }), 'error')
      return markFailed(message.id, text, true)
    }
    const problem = describeError(error, smtpInfo(mailbox))
    journal.log(
      mailbox.id,
      t('Nachricht an {mail} nicht verschickt. {problem}', { mail: names(mail), problem: problemText(problem) }),
      'error',
    )
    markFailed(message.id, problemText(problem), problem.permanent)
  }
}

function kickOutbox() {
  if (!timer || stopping) return
  const free = PARALLEL - running.size
  if (free <= 0) return
  const due = db.all<MessageRow>(
    `SELECT m.* FROM messages m LEFT JOIN mailboxes b ON b.id = m.mailbox_id
     WHERE m.type = 'outbound' AND m.state = 'queued' AND m.send_at <= ? AND COALESCE(b.demo, 0) = 0
     ORDER BY m.send_at, m.id LIMIT ?`,
    Date.now(),
    PARALLEL * 2,
  )
  for (const message of due.filter(({ id }) => !running.has(id)).slice(0, free)) {
    running.add(message.id)
    void deliver(message)
      .catch((error: unknown) => {
        console.error(error)
        markFailed(message.id, t('Beim Versand ist etwas Unerwartetes passiert. Prüfe das Protokoll des Postfachs.'), true)
      })
      .finally(() => {
        running.delete(message.id)
        kickOutbox()
      })
  }
}

export function startOutbox() {
  if (timer) return
  stopping = false
  const stuck = db.all<{ id: number }>(
    `SELECT m.id FROM messages m LEFT JOIN mailboxes b ON b.id = m.mailbox_id
     WHERE m.type = 'outbound' AND m.state = 'sending' AND COALESCE(b.demo, 0) = 0`,
  )
  for (const { id } of stuck) {
    markFailed(
      id,
      t(
        'Solva wurde mitten im Versand beendet. Prüfe im Gesendet-Ordner oder beim Empfänger, ob die Mail angekommen ist, bevor du sie erneut sendest.',
      ),
      true,
    )
  }
  timer = setInterval(kickOutbox, TICK)
  kickOutbox()
}

export async function stopOutbox() {
  stopping = true
  if (timer) clearInterval(timer)
  timer = null
  const settled = (async () => {
    while (running.size) await new Promise((done) => setTimeout(done, 50))
    await Promise.allSettled(copies)
  })()
  await Promise.race([settled, new Promise((done) => setTimeout(done, 8000).unref())])
  for (const id of [...lines.keys()]) closeLines(id)
}

export const forgetTransport = closeLines

export async function sendSystemMail(input: { to: Address; subject: string; html: string }): Promise<boolean> {
  const mailbox = db.get<MailboxRow>('SELECT * FROM mailboxes WHERE enabled = 1 AND demo = 0 ORDER BY id LIMIT 1')
  if (!mailbox) return false
  try {
    await submit(mailbox, await composeSystem(mailbox, input))
    journal.log(mailbox.id, t('Systemmail „{subject}“ an {email} verschickt.', { subject: input.subject, email: input.to.email }))
    return true
  } catch (error) {
    const problem = describeError(error, smtpInfo(mailbox))
    journal.log(
      mailbox.id,
      t('Systemmail an {email} nicht verschickt. {problem}', { email: input.to.email, problem: problemText(problem) }),
      'error',
    )
    return false
  }
}
