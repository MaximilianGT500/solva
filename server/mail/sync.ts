import { ImapFlow, type FetchMessageObject, type FetchQueryObject, type ImapFlowOptions, type MailboxObject } from 'imapflow'
import { count, locale, t } from '../../shared/text.ts'
import type { MailboxLog, MailboxStatus, Security } from '../../shared/types.ts'
import { db, marks } from '../db/index.ts'
import type { MailboxRow } from '../db/rows.ts'
import { decrypt, sha256 } from '../lib/crypto.ts'
import { hub } from '../lib/hub.ts'
import { receiveMail, type InboundMail } from '../services/inbound.ts'
import { markBounced } from '../services/messages.ts'
import { notify } from '../services/notifications.ts'
import { getInternal, setInternal } from '../services/settings.ts'
import { describeError, problemText, type MailProblem } from './errors.ts'
import { escapeHtml } from './html.ts'
import { parseMail, UNKNOWN_SENDER } from './parse.ts'

const SECOND = 1000
const MINUTE = 60 * SECOND
const DAY = 24 * 60 * MINUTE
const FULL_EVERY = 5 * MINUTE
const SENT_EVERY = 3 * MINUTE
const STABLE_AFTER = 30 * SECOND
const MAX_TRIES = 5
const HUGE = 64 * 1024 * 1024
const PARTIAL = 4 * 1024 * 1024
const LOG_LENGTH = 100
const RETRY = [3, 10, 30, 60, 120, 300, 600].map((seconds) => seconds * SECOND)
const RETRY_BLOCKED = [60, 300, 900, 1800].map((seconds) => seconds * SECOND)
const META: FetchQueryObject = { uid: true, size: true, internalDate: true, flags: true, envelope: true }
const SENT_META: FetchQueryObject = { ...META, headers: ['in-reply-to', 'references', 'subject', 'x-solva-ticket'] }

interface State {
  status: MailboxStatus
  detail: string | null
  progress: number | null
  logs: MailboxLog[]
}

const states = new Map<number, State>()

const stateOf = (id: number) => {
  let state = states.get(id)
  if (!state) states.set(id, (state = { status: 'connecting', detail: null, progress: null, logs: [] }))
  return state
}

export const journal = {
  read: (id: number) => states.get(id),
  log(id: number, text: string, level: MailboxLog['level'] = 'info') {
    const { logs } = stateOf(id)
    logs.unshift({ at: Date.now(), level, text })
    logs.length = Math.min(logs.length, LOG_LENGTH)
  },
  set(id: number, status: MailboxStatus, detail: string | null = null, progress: number | null = null) {
    const state = stateOf(id)
    if (state.status === status && state.detail === detail) return
    state.status = status
    state.detail = detail
    state.progress = progress
    hub.send({ type: 'mailbox', id })
  },
  drop: (id: number) => states.delete(id),
}

export interface Account {
  host: string
  port: number
  security: Security
  user: string
  password: string
  allowSelfSigned: boolean
}

export function accountOf(row: MailboxRow, kind: 'imap' | 'smtp'): Account {
  let password: string
  try {
    password = decrypt(row[`${kind}_secret`])
  } catch {
    throw Object.assign(new Error(t('Passwort unlesbar')), { code: 'SECRET_LOST' })
  }
  return {
    host: row[`${kind}_host`],
    port: row[`${kind}_port`],
    security: row[`${kind}_security`],
    user: row[`${kind}_user`],
    password,
    allowSelfSigned: Boolean(row.allow_self_signed),
  }
}

export const imapOptions = (account: Account): ImapFlowOptions => ({
  host: account.host,
  port: account.port,
  secure: account.security === 'tls',
  ...(account.security === 'tls' ? {} : { doSTARTTLS: account.security === 'starttls' }),
  auth: { user: account.user, pass: account.password },
  tls: { rejectUnauthorized: !account.allowSelfSigned, minVersion: 'TLSv1.2' },
  clientInfo: { name: 'Solva' },
  logger: false,
  uidOnly: 'auto',
  disableAutoIdle: true,
  maxIdleTime: 4 * MINUTE,
  connectionTimeout: 20 * SECOND,
  greetingTimeout: 15 * SECOND,
  socketTimeout: MINUTE,
})

const isVisible = (flags: Set<string> | undefined) => !flags?.has('\\Deleted') && !flags?.has('\\Draft')
const timeOf = (item: FetchMessageObject) => {
  const at = new Date(item.internalDate ?? Number.NaN).getTime()
  return Number.isFinite(at) ? at : Date.now()
}

const isLocalFailure = (error: unknown) => {
  const { code = '', message = '' } = error as { code?: string; message?: string }
  return (
    /^(ENOSPC|EDQUOT|EROFS|EACCES|EPERM|EMFILE|ENFILE|EIO|ENOMEM)$/.test(code) ||
    (code === 'ERR_SQLITE_ERROR' && /full|locked|busy|I\/O|readonly|malformed/i.test(message))
  )
}

const mayAnswerTicket = (item: FetchMessageObject) => {
  const headers = item.headers?.toString('latin1') ?? ''
  if (/^x-solva-ticket:/im.test(headers)) return false
  return /^(in-reply-to|references):\s*\S/im.test(headers) || /\[#\d+\]/.test(item.envelope?.subject ?? '')
}

async function findSent(client: ImapFlow) {
  const folders = await client.list()
  return folders.find((folder) => folder.specialUse === '\\Sent' && !folder.flags.has('\\Noselect'))?.path ?? null
}

async function storeSent(client: ImapFlow, raw: Buffer, messageId: string, known: string | null) {
  const path = known ?? (await findSent(client)) ?? (await client.mailboxCreate('Sent')).path
  const lock = await client.getMailboxLock(path)
  try {
    const present = await client.search({ header: { 'message-id': messageId } }, { uid: true })
    if (!Array.isArray(present) || !present.length) await client.append(path, raw, ['\\Seen'])
  } finally {
    lock.release()
  }
  return path
}

interface Errand {
  raw: Buffer
  messageId: string
  done: () => void
  fail: (error: unknown) => void
}

interface Entry {
  folder: string
  outgoing: boolean
  item: FetchMessageObject
  at: number
}

const workers = new Map<number, Worker>()

export class Worker {
  readonly id: number
  #client: ImapFlow | null = null
  #stopped = false
  #failures = 0
  #reported = false
  #readyAt = 0
  #forced = false
  #hurry = false
  #fresh = false
  #sentPath: string | null = null
  #errands: Errand[] = []
  #idling: Promise<unknown> | null = null
  #signal = Promise.withResolvers<void>()
  #finished: Promise<void> = Promise.resolve()

  constructor(id: number) {
    this.id = id
  }

  start() {
    workers.set(this.id, this)
    journal.set(this.id, 'connecting')
    this.#finished = this.#run()
  }

  async stop() {
    this.#stopped = true
    if (workers.get(this.id) === this) workers.delete(this.id)
    this.#client?.close()
    this.#wake()
    await this.#finished
  }

  syncNow() {
    this.#forced = true
    this.#wake()
  }

  reconnect() {
    this.#hurry = true
    this.#client?.close()
    this.#wake()
  }

  get online() {
    return this.#readyAt > 0 && this.#client?.usable === true
  }

  storeSent(raw: Buffer, messageId: string) {
    return new Promise<void>((done, fail) => {
      this.#errands.push({ raw, messageId, done, fail })
      this.#wake()
    })
  }

  #row() {
    return db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', this.id)
  }

  #wake() {
    this.#signal.resolve()
  }

  async #wait(ms: number) {
    const timer = setTimeout(() => this.#wake(), Math.max(0, ms))
    await this.#signal.promise
    clearTimeout(timer)
    this.#signal = Promise.withResolvers<void>()
  }

  async #run() {
    while (!this.#stopped) {
      const row = this.#row()
      if (!row) return
      this.#readyAt = 0
      let failure: unknown
      try {
        await this.#session(row)
      } catch (error) {
        failure = error
      }
      for (const errand of this.#errands.splice(0)) errand.fail(failure)
      if (this.#stopped) return
      await this.#wait(this.#recover(row, failure))
    }
  }

  #recover(row: MailboxRow, failure: unknown) {
    if (this.#hurry) {
      this.#hurry = false
      return 0
    }
    if (this.#readyAt && Date.now() - this.#readyAt > STABLE_AFTER) {
      this.#failures = 0
      this.#reported = false
    }
    const problem = describeError(failure, { kind: 'imap', host: row.imap_host, port: row.imap_port, security: row.imap_security })
    const steps = problem.permanent ? RETRY_BLOCKED : RETRY
    const base = steps[Math.min(this.#failures, steps.length - 1)]!
    const delay = Math.round(base * (0.8 + Math.random() * 0.4))
    this.#failures++
    const wait =
      delay < MINUTE ? t('{round} Sekunden', { round: Math.round(delay / SECOND) }) : count(Math.round(delay / MINUTE), 'Minute', 'Minuten')
    journal.log(this.id, t('{problem} Neuer Versuch in {wait}.', { problem: problemText(problem), wait }), 'error')
    if (problem.permanent || this.#failures > 1) journal.set(this.id, 'error', problemText(problem))
    else journal.set(this.id, 'connecting', t('Die Verbindung wird neu aufgebaut.'))
    if (this.#failures >= 3 && !this.#reported) this.#report(row, problem)
    return delay
  }

  #report(row: MailboxRow, problem: MailProblem) {
    this.#reported = true
    const admins = db.all<{ id: number }>("SELECT id FROM users WHERE role IN ('owner', 'admin') AND disabled = 0")
    notify(
      admins.map((user) => user.id),
      () => ({ type: 'mailbox', title: t('Postfach „{name}“ ist nicht verbunden', { name: row.name }), body: problemText(problem) }),
    )
  }

  async #session(row: MailboxRow) {
    const client = new ImapFlow(imapOptions(accountOf(row, 'imap')))
    let failure: unknown
    client.on('error', (error) => (failure ??= error))
    client.on('close', () => this.#wake())
    client.on('exists', ({ count, prevCount }) => {
      if (count <= prevCount) return
      this.#fresh = true
      this.#wake()
    })
    this.#client = client
    try {
      await client.connect()
      if (!client.capabilities.has('IDLE')) client.maxIdleTime = 45 * SECOND
      this.#sentPath = await findSent(client)
      journal.log(this.id, t('Verbunden mit {imap_host}.', { imap_host: row.imap_host }))
      if (!row.import_done) await this.#firstRun(client)
      await this.#watch(client)
    } catch (error) {
      throw failure ?? error
    } finally {
      client.close()
      this.#idling = null
      if (this.#client === client) this.#client = null
    }
  }

  async #watch(client: ImapFlow) {
    let nextFull = 0
    let nextSent = 0
    while (!this.#stopped) {
      if (!client.usable) throw Object.assign(new Error(t('Verbindung beendet')), { code: 'ECONNRESET', reason: client.byeReason })
      const forced = this.#forced
      this.#forced = false
      const began = Date.now()
      if (forced || began >= nextSent) {
        await this.#pullSent(client)
        nextSent = Date.now() + SENT_EVERY
        this.#fresh = true
      }
      if (this.#errands.length) {
        await this.#runErrands(client)
        this.#fresh = true
      }
      if (this.#fresh || Date.now() >= nextFull) {
        this.#fresh = false
        await this.#pullInbox(client)
        nextFull = Date.now() + FULL_EVERY
      }
      this.#ready()
      await this.#idle(client, Math.min(nextFull, nextSent) - Date.now())
    }
  }

  #ready() {
    if (!this.#readyAt) this.#readyAt = Date.now()
    journal.set(this.id, 'connected')
  }

  async #idle(client: ImapFlow, ms: number) {
    const began = Date.now()
    this.#idling ??= client
      .idle()
      .catch(() => undefined)
      .finally(() => (this.#idling = null))
    await Promise.race([this.#idling, this.#wait(ms)])
    if (Date.now() - began < 100 && !this.#fresh && !this.#forced && !this.#errands.length) await this.#wait(500)
  }

  async #runErrands(client: ImapFlow) {
    for (const errand of this.#errands.splice(0)) {
      try {
        this.#sentPath = await storeSent(client, errand.raw, errand.messageId, this.#sentPath)
        errand.done()
      } catch (error) {
        errand.fail(error)
        if (!client.usable) throw error
      }
    }
  }

  async #inFolder<T>(client: ImapFlow, path: string, work: (box: MailboxObject) => Promise<T>) {
    const lock = await client.getMailboxLock(path)
    try {
      if (!client.mailbox) throw Object.assign(new Error(t('Ordner nicht geöffnet')), { mailboxMissing: true, path })
      return await work(client.mailbox)
    } finally {
      lock.release()
    }
  }

  async #newest(client: ImapFlow, box: MailboxObject) {
    if (box.uidNext) return box.uidNext - 1
    const all = await client.search({ all: true }, { uid: true })
    return Array.isArray(all) ? (all.at(-1) ?? 0) : 0
  }

  async #list(client: ImapFlow, uids: number[], meta: FetchQueryObject) {
    const items: FetchMessageObject[] = []
    for (let at = 0; at < uids.length; at += 400) {
      items.push(...(await client.fetchAll(uids.slice(at, at + 400).join(','), meta, { uid: true })))
    }
    const wanted = new Set(uids)
    return items.filter((item) => wanted.has(item.uid)).sort((a, b) => a.uid - b.uid)
  }

  async #missed(client: ImapFlow, box: MailboxObject, row: MailboxRow, outgoing: boolean) {
    const newest = await this.#newest(client, box)
    if (row.last_sync_at === null) return { items: [], newest }
    const since = row.last_sync_at - 60 * MINUTE
    const uids = await client.search({ since: new Date(since - DAY) }, { uid: true })
    const items = await this.#list(client, Array.isArray(uids) ? uids : [], outgoing ? SENT_META : META)
    return { items: items.filter((item) => timeOf(item) >= since), newest }
  }

  async #pullInbox(client: ImapFlow) {
    const row = this.#row()
    if (!row) return
    const received = await this.#inFolder(client, row.folder, async (box) => {
      const validity = String(box.uidValidity)
      let count = 0
      if (row.uid_validity !== validity) {
        const { items, newest } = await this.#missed(client, box, row, false)
        if (row.uid_validity && items.length)
          journal.log(this.id, t('Der Server hat das Postfach neu nummeriert. Die letzten Mails werden abgeglichen.'))
        for (const item of items) if (await this.#take(client, row, item, row.folder)) count++
        db.update('mailboxes', this.id, { uid_validity: validity, last_uid: Math.max(newest, items.at(-1)?.uid ?? 0) })
        return count
      }
      const items = await client.fetchAll(`${row.last_uid + 1}:*`, META, { uid: true })
      for (const item of items.filter(({ uid }) => uid > row.last_uid).sort((a, b) => a.uid - b.uid)) {
        if (await this.#take(client, row, item, row.folder)) count++
        db.update('mailboxes', this.id, { last_uid: item.uid })
      }
      return count
    })
    if (received) journal.log(this.id, count(received, 'neue Mail empfangen.', 'neue Mails empfangen.'))
    db.update('mailboxes', this.id, { last_sync_at: Date.now() })
    hub.send({ type: 'mailbox', id: this.id })
  }

  async #pullSent(client: ImapFlow) {
    const row = this.#row()
    if (!row?.track_sent || !this.#sentPath || this.#sentPath === row.folder) return
    const path = this.#sentPath
    const found = await this.#inFolder(client, path, async (box) => {
      const validity = String(box.uidValidity)
      const renumbered = row.sent_validity !== validity
      const { items, newest } = renumbered
        ? await this.#missed(client, box, row, true)
        : { items: await client.fetchAll(`${row.sent_uid + 1}:*`, SENT_META, { uid: true }), newest: 0 }
      let count = 0
      for (const item of items.filter(({ uid }) => renumbered || uid > row.sent_uid).sort((a, b) => a.uid - b.uid)) {
        if (mayAnswerTicket(item) && (await this.#take(client, row, item, path, { outgoing: true }))) count++
        if (!renumbered) db.update('mailboxes', this.id, { sent_uid: item.uid })
      }
      if (renumbered) db.update('mailboxes', this.id, { sent_validity: validity, sent_uid: Math.max(newest, items.at(-1)?.uid ?? 0) })
      return count
    })
    if (found)
      journal.log(
        this.id,
        count(found, 'Antwort aus einem anderen Mailprogramm übernommen.', 'Antworten aus einem anderen Mailprogramm übernommen.'),
      )
  }

  #tries(folder: string, uid: number) {
    const key = `abruf:${this.id}`
    const mark = `${folder}:${uid}:`
    const known = getInternal(key) ?? ''
    const count = known.startsWith(mark) ? Number(known.slice(mark.length)) + 1 : 1
    setInternal(key, `${mark}${count}`)
    return count
  }

  async #take(
    client: ImapFlow,
    row: MailboxRow,
    item: FetchMessageObject,
    folder: string,
    { imported = false, outgoing = false }: { imported?: boolean; outgoing?: boolean } = {},
  ) {
    if (!isVisible(item.flags)) return null
    const title = item.envelope?.subject?.slice(0, 80) || t('ohne Betreff')
    let result: ReturnType<typeof receiveMail>
    if (this.#tries(folder, item.uid) > MAX_TRIES) {
      journal.log(this.id, t('Die Mail „{title}“ ließ sich mehrfach nicht abrufen und wurde nur als Hinweis angelegt.', { title }), 'error')
      result = outgoing ? null : this.#receive(row, this.#stub(item, t('ließ sich nicht abrufen')), { imported })
    } else {
      const huge = (item.size ?? 0) > HUGE
      const message = await client.fetchOne(String(item.uid), { source: huge ? { maxLength: PARTIAL } : true }, { uid: true })
      if (!message || !message.source) return null
      try {
        result = await this.#process(row, message.source, { receivedAt: timeOf(item), truncated: huge, imported, outgoing })
      } catch (error) {
        if (isLocalFailure(error)) throw error
        console.error(error)
        journal.log(
          this.id,
          t('Die Mail „{title}“ ließ sich nicht verarbeiten: {message}', { title, message: (error as Error).message }),
          'error',
        )
        result = outgoing ? null : this.#receive(row, this.#stub(item, t('ließ sich nicht lesen')), { imported })
      }
    }
    if (row.mark_seen && !outgoing && !imported && !item.flags?.has('\\Seen')) {
      await client.messageFlagsAdd(String(item.uid), ['\\Seen'], { uid: true, silent: true })
    }
    return result
  }

  async #process(
    row: MailboxRow,
    source: Buffer,
    { imported, outgoing, ...options }: { receivedAt: number; truncated: boolean; imported: boolean; outgoing: boolean },
  ) {
    const { mail, bounce } = await parseMail(source, options)
    if (!imported) mail.date = Math.min(options.receivedAt, Date.now())
    if (bounce) {
      if (imported) return null
      if (markBounced(bounce.messageId, bounce.recipient, bounce.reason)) {
        journal.log(
          this.id,
          t('Zustellung an {recipient} ist gescheitert: {reason}', {
            recipient: bounce.recipient || t('einen Empfänger'),
            reason: bounce.reason,
          }),
          'error',
        )
        return null
      }
    }
    if (outgoing) return this.#receive(row, mail, { imported, outgoing })
    const own = row.email.toLowerCase()
    if (mail.from.email !== own) return this.#receive(row, mail, { imported })
    if (/^x-solva-ticket:/im.test(mail.headers)) return null
    const toSelf = [...mail.to, ...mail.cc].some(({ email }) => email === own)
    return this.#receive(row, mail, { imported, outgoing: !toSelf })
  }

  #receive(row: MailboxRow, mail: InboundMail, options: { imported?: boolean; outgoing?: boolean }) {
    return receiveMail(mail, { mailbox: row, ...options })
  }

  #stub(item: FetchMessageObject, why: string): InboundMail {
    const { envelope } = item
    const sender = envelope?.from?.[0]
    const email = sender?.address?.toLowerCase() ?? ''
    const text = t('Diese Nachricht {why}. Öffne sie direkt in deinem Postfach.', { why })
    return {
      messageId: envelope?.messageId ?? `<${sha256(`${this.id}:${item.uid}:${timeOf(item)}`).slice(0, 40)}@ohne-id.solva>`,
      inReplyTo: envelope?.inReplyTo ?? null,
      references: [],
      from: { name: sender?.name ?? '', email: /^[^\s@]+@[^\s@]+$/.test(email) ? email : UNKNOWN_SENDER },
      replyTo: null,
      to: [],
      cc: [],
      subject: envelope?.subject ?? t('Ohne Betreff'),
      date: timeOf(item),
      html: `<p><em>${escapeHtml(text)}</em></p>`,
      quoted: null,
      original: null,
      remoteImages: 0,
      text,
      headers: '',
      files: [],
      automatic: false,
      bulk: true,
      spam: false,
      urgent: false,
    }
  }

  async #firstRun(client: ImapFlow) {
    const row = this.#row()!
    if (row.uid_validity === null) {
      const inbox = await this.#inFolder(client, row.folder, async (box) => ({
        uid_validity: String(box.uidValidity),
        last_uid: await this.#newest(client, box),
      }))
      const sent = this.#sentPath
        ? await this.#inFolder(client, this.#sentPath, async (box) => ({
            sent_validity: String(box.uidValidity),
            sent_uid: await this.#newest(client, box),
          }))
        : {}
      db.update('mailboxes', this.id, { ...inbox, ...sent })
    }
    if (row.import_days > 0) await this.#import(client, this.#row()!)
    if (this.#stopped) return
    db.update('mailboxes', this.id, { import_done: 1, last_sync_at: Date.now() })
    if (!row.import_days) journal.log(this.id, t('Ab jetzt wird jede neue Mail zu einem Ticket.'))
  }

  async #survey(client: ImapFlow, folder: string, since: Date, last: number, outgoing: boolean): Promise<Entry[]> {
    if (!last) return []
    return this.#inFolder(client, folder, async () => {
      const uids = await client.search({ since, uid: `1:${last}` }, { uid: true })
      const items = await this.#list(client, Array.isArray(uids) ? uids : [], outgoing ? SENT_META : META)
      return items
        .filter((item) => isVisible(item.flags) && (!outgoing || mayAnswerTicket(item)))
        .map((item) => ({ folder, outgoing, item, at: timeOf(item) }))
    })
  }

  #known(entries: Entry[]) {
    const ids = entries.map(({ item }) => item.envelope?.messageId).filter((id) => id !== undefined)
    const known = new Set<string>()
    for (let at = 0; at < ids.length; at += 500) {
      const part = ids.slice(at, at + 500)
      for (const row of db.all<{ message_id: string }>(`SELECT message_id FROM messages WHERE message_id IN (${marks(part)})`, ...part)) {
        known.add(row.message_id)
      }
    }
    return known
  }

  async #import(client: ImapFlow, row: MailboxRow) {
    journal.set(this.id, 'syncing', t('Vorhandene Mails werden gesucht.'))
    const since = new Date(Date.now() - row.import_days * DAY)
    const inbox = await this.#survey(client, row.folder, since, row.last_uid, false)
    const sent = this.#sentPath ? await this.#survey(client, this.#sentPath, since, row.sent_uid, true) : []
    const all = [...inbox, ...sent].sort((a, b) => a.at - b.at || a.item.uid - b.item.uid)
    const known = this.#known(all)
    const entries = all.filter(({ item }) => !known.has(item.envelope?.messageId ?? ''))
    const total = entries.length
    journal.log(
      this.id,
      t('Import der letzten {days} Tage: {mails} gefunden.', { days: row.import_days, mails: count(total, 'Mail', 'Mails') }),
    )
    let tickets = 0
    let shownAt = 0
    let checkedAt = Date.now()
    for (const [index, { folder, outgoing, item }] of entries.entries()) {
      if (this.#stopped) return
      if (Date.now() - shownAt > SECOND) {
        shownAt = Date.now()
        journal.set(
          this.id,
          'syncing',
          t('{done} von {mails} übernommen.', { done: index.toLocaleString(locale()), mails: count(total, 'Mail', 'Mails') }),
          Math.round((index / total) * 100),
        )
        hub.send({ type: 'tickets' })
      }
      if (index && index % 250 === 0)
        journal.log(
          this.id,
          t('Import: {done} von {mails} übernommen.', { done: index.toLocaleString(locale()), mails: count(total, 'Mail', 'Mails') }),
        )
      if (this.#errands.length) await this.#runErrands(client)
      if (Date.now() - checkedAt > MINUTE) {
        await this.#pullInbox(client)
        checkedAt = Date.now()
      }
      const result = await this.#inFolder(client, folder, () => this.#take(client, row, item, folder, { imported: true, outgoing }))
      if (result?.created) tickets++
    }
    journal.log(
      this.id,
      t('Import abgeschlossen: {mails} gelesen, {tickets} angelegt.', {
        mails: count(total, 'Mail', 'Mails'),
        tickets: count(tickets, 'Ticket', 'Tickets'),
      }),
    )
    hub.send({ type: 'tickets' })
  }
}

export const workerOf = (id: number) => workers.get(id)

export async function fileSentCopy(mailbox: MailboxRow, raw: Buffer, messageId: string) {
  const worker = workers.get(mailbox.id)
  if (worker?.online) {
    try {
      return await worker.storeSent(raw, messageId)
    } catch {
      journal.log(mailbox.id, t('Die Kopie für den Gesendet-Ordner wird über eine neue Verbindung abgelegt.'))
    }
  }
  const client = new ImapFlow(imapOptions(accountOf(mailbox, 'imap')))
  client.on('error', () => {})
  try {
    await client.connect()
    await storeSent(client, raw, messageId, null)
  } finally {
    client.close()
  }
}
