import { ImapFlow } from 'imapflow'
import { t } from '../../shared/text.ts'
import type { ConnectionResult, ConnectionTest, MailboxInput, MailboxLog, MailboxStatus } from '../../shared/types.ts'
import { db } from '../db/index.ts'
import type { MailboxRow } from '../db/rows.ts'
import { demoEngine } from './demo.ts'
import { describeError, type ServerInfo } from './errors.ts'
import { forgetTransport, openSmtp, startOutbox, stopOutbox } from './outbox.ts'
import { imapOptions, journal, Worker, workerOf, type Account } from './sync.ts'

const TEST_LIMIT = 12_000
const HEARTBEAT = 10_000
const SLEEP_GAP = 60_000

let heartbeat: NodeJS.Timeout | null = null
let running = false

const wiring = new Map<number, string>()

const find = (id: number) => db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', id)
const demoIds = () => db.all<{ id: number }>('SELECT id FROM mailboxes WHERE demo = 1')

function watchSleep() {
  let last = Date.now()
  heartbeat = setInterval(() => {
    const now = Date.now()
    if (now - last > SLEEP_GAP) {
      for (const { id } of db.all<{ id: number }>('SELECT id FROM mailboxes')) workerOf(id)?.reconnect()
    }
    last = now
  }, HEARTBEAT)
  heartbeat.unref()
}

const wiringOf = (row: MailboxRow) =>
  JSON.stringify([
    row.imap_host,
    row.imap_port,
    row.imap_security,
    row.imap_user,
    row.imap_secret,
    row.smtp_host,
    row.smtp_port,
    row.smtp_security,
    row.smtp_user,
    row.smtp_secret,
    row.allow_self_signed,
    row.folder,
  ])

function launch(row: MailboxRow) {
  wiring.set(row.id, wiringOf(row))
  new Worker(row.id).start()
}

async function restart(id: number) {
  const worker = workerOf(id)
  await worker?.stop()
  forgetTransport(id)
  const row = find(id)
  if (!running || !row || row.demo) return
  if (row.enabled) {
    if (!workerOf(id)) launch(row)
    return
  }
  if (worker) journal.log(id, t('Abruf und Versand pausiert.'))
  journal.set(id, 'paused')
}

const background = (work: Promise<unknown>) => void work.catch((error: unknown) => console.error(error))

export const engine = {
  async start() {
    if (running) return
    running = true
    startOutbox()
    if (demoIds().length) await demoEngine.start()
    for (const row of db.all<MailboxRow>('SELECT * FROM mailboxes WHERE enabled = 1 AND demo = 0')) launch(row)
    watchSleep()
  },
  async stop() {
    running = false
    if (heartbeat) clearInterval(heartbeat)
    await demoEngine.stop()
    await stopOutbox()
    const ids = db.all<{ id: number }>('SELECT id FROM mailboxes').map((row) => row.id)
    await Promise.all(ids.map((id) => workerOf(id)?.stop()))
  },
  reload(mailboxId: number) {
    const row = find(mailboxId)
    if (row?.demo) return demoEngine.reload(mailboxId)
    if (row?.enabled && workerOf(mailboxId)?.online && wiring.get(mailboxId) === wiringOf(row)) return
    background(restart(mailboxId))
  },
  remove(mailboxId: number) {
    const worker = workerOf(mailboxId)
    wiring.delete(mailboxId)
    db.run('DELETE FROM settings WHERE key = ?', `internal:abruf:${mailboxId}`)
    forgetTransport(mailboxId)
    background((worker?.stop() ?? Promise.resolve()).then(() => journal.drop(mailboxId)))
  },
  syncNow(mailboxId: number) {
    if (find(mailboxId)?.demo) return demoEngine.syncNow(mailboxId)
    workerOf(mailboxId)?.syncNow()
  },
  status(mailboxId: number): { status: MailboxStatus; detail: string | null; progress?: number | null } {
    const row = find(mailboxId)
    if (!row?.enabled) return { status: 'paused', detail: null }
    if (row.demo) return demoEngine.status(mailboxId)
    const state = journal.read(mailboxId)
    return state ? { status: state.status, detail: state.detail, progress: state.progress } : { status: 'connecting', detail: null }
  },
  logs(mailboxId: number): MailboxLog[] {
    if (find(mailboxId)?.demo) return demoEngine.logs(mailboxId)
    return journal.read(mailboxId)?.logs ?? []
  },
}

function withLimit<T>(work: Promise<T>) {
  let timer: NodeJS.Timeout
  const limit = new Promise<never>((_done, fail) => {
    timer = setTimeout(() => fail(Object.assign(new Error(t('Zeitüberschreitung')), { code: 'ETIMEDOUT' })), TEST_LIMIT)
  })
  return Promise.race([work, limit]).finally(() => clearTimeout(timer))
}

async function measure<T>(
  server: ServerInfo,
  success: string,
  work: () => Promise<T>,
): Promise<{ result: ConnectionResult; value: T | null }> {
  const began = performance.now()
  const ms = () => Math.round(performance.now() - began)
  try {
    const value = await withLimit(work())
    return { value, result: { ok: true, title: success, hint: null, certificate: false, ms: ms() } }
  } catch (error) {
    const { title, hint, certificate } = describeError(error, server)
    return { value: null, result: { ok: false, title, hint, certificate, ms: ms() } }
  }
}

const LIMITS = { connectionTimeout: 10_000, greetingTimeout: 8000, socketTimeout: 11_000 }

async function listFolders(account: Account) {
  const client = new ImapFlow({ ...imapOptions(account), ...LIMITS })
  client.on('error', () => {})
  try {
    await client.connect()
    const folders = await client.list()
    return folders.filter((folder) => !folder.flags.has('\\Noselect')).map((folder) => folder.path)
  } finally {
    client.close()
  }
}

async function checkSmtp(account: Account) {
  const connection = await openSmtp(account, LIMITS)
  connection.quit()
}

export async function testConnection(input: MailboxInput): Promise<ConnectionTest> {
  const { imap, smtp, allowSelfSigned } = input
  const reading: Account = { ...imap, password: imap.password ?? '', allowSelfSigned }
  const sending: Account = { ...smtp, password: smtp.password ?? imap.password ?? '', allowSelfSigned }
  const [incoming, outgoing] = await Promise.all([
    measure({ kind: 'imap', ...reading }, t('Empfang funktioniert'), () => listFolders(reading)),
    measure({ kind: 'smtp', ...sending }, t('Versand funktioniert'), () => checkSmtp(sending)),
  ])
  return { imap: { ...incoming.result, folders: incoming.value ?? [] }, smtp: outgoing.result }
}
