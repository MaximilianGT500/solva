import {
  accessSync,
  constants,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import type { IncomingMessage, Server } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { createApp } from './app.ts'
import { config } from './config.ts'
import { db } from './db/index.ts'
import { sqlite } from './db/sqlite.ts'
import { decrypt, encrypt, randomToken, useSecret } from './lib/crypto.ts'
import { storage } from './lib/storage.ts'
import { engine } from './mail/engine.ts'
import type { Guard } from './routes/context.ts'
import { provideBackup } from './services/data.ts'
import { startScheduler } from './services/scheduler.ts'
import { getInternal, getSettings, setInternal } from './services/settings.ts'

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

function prepareData() {
  try {
    mkdirSync(config.dataDir, { recursive: true })
    accessSync(config.dataDir, constants.W_OK)
  } catch {
    fail(
      `Solva darf nicht in ${config.dataDir} schreiben. Gib dem Ordner den richtigen Besitzer. Solva läuft mit der Benutzernummer ${process.getuid?.() ?? '?'}`,
    )
  }
}

function adoptFormerDatabase() {
  const former = join(config.dataDir, 'schalter.db')
  const current = join(config.dataDir, 'solva.db')
  if (existsSync(current) || !existsSync(former)) return
  for (const ending of ['-wal', '-shm', '']) {
    if (existsSync(former + ending)) renameSync(former + ending, current + ending)
  }
}

function secret() {
  if (config.secret) return config.secret
  const path = join(config.dataDir, 'secret.key')
  if (!existsSync(path)) writeFileSync(path, randomToken(32), { mode: 0o600 })
  const value = readFileSync(path, 'utf8').trim()
  return value || fail(`${path} ist leer. Spiele die Datei aus einer Sicherung zurück oder lösche sie, dann legt Solva eine neue an.`)
}

function checkSecret() {
  const probe = getInternal('secret')
  if (!probe) return setInternal('secret', encrypt('ok'))
  try {
    decrypt(probe)
  } catch {
    console.warn(
      'Der Schlüssel passt nicht zu dieser Datenbank. Gespeicherte Postfach-Passwörter und Zwei-Faktor-Codes sind damit unlesbar. ' +
        'Stelle APP_SECRET oder die Datei secret.key wieder her oder gib die Passwörter in den Einstellungen neu ein.',
    )
  }
}

async function installDemo() {
  const users = db.value<number>('SELECT COUNT(*) FROM users')
  if (users && !getInternal('demo')) {
    fail(`${config.dataDir} enthält schon andere Daten. Die Demo braucht einen eigenen Ordner, lass DATA_DIR dafür weg.`)
  }
  if (users) return
  const path = new URL('./demo/seed.ts', import.meta.url)
  if (!existsSync(path)) fail(`Die Demo-Daten fehlen: ${fileURLToPath(path)}. Starte Solva ohne --demo.`)
  try {
    const seed = (await import(path.href)) as { installDemo: () => unknown }
    await seed.installDemo()
    setInternal('demo', 'yes')
  } catch (error) {
    console.error(error)
    fail(`Die Demo-Daten ließen sich nicht anlegen. Lösche ${config.dataDir} und starte noch einmal.`)
  }
}

const BACKUP = /^sicherung-[\w-]+\.sqlite$/

function clearBackups() {
  for (const name of readdirSync(config.dataDir)) if (BACKUP.test(name)) rmSync(join(config.dataDir, name), { force: true })
}

async function backup() {
  const path = join(config.dataDir, `sicherung-${randomToken(6)}.sqlite`)
  const discard = () => void rm(path, { force: true }).catch(() => {})
  try {
    db.run('VACUUM INTO ?', path)
    const { size } = await stat(path)
    const file = createReadStream(path).once('close', discard)
    return { stream: Readable.toWeb(file) as ReadableStream<Uint8Array>, size }
  } catch (error) {
    discard()
    throw error
  }
}

let warned = false

function clientIp(incoming: IncomingMessage) {
  const chain = incoming.headers['x-forwarded-for']
  if (chain && config.trustProxy) return String(chain).split(',').at(-1)!.trim()
  if (chain && !warned) {
    warned = true
    console.warn('Solva läuft hinter einem Proxy. Setze TRUST_PROXY=true, damit Anmeldesperren pro Besucher zählen.')
  }
  return (incoming.socket.remoteAddress ?? '').replace(/^::ffff:/, '')
}

const UNBUILT = `<!doctype html>
<html lang="de">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Solva</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#000;color:#ededed;font:16px/1.6 system-ui}p{max-width:52ch;color:#a1a1a1}code{color:#ededed}</style>
<h1>Die Oberfläche fehlt noch</h1>
<p>Führe <code>npm run build</code> aus und lade die Seite neu. Beim Entwickeln startest du <code>npm run dev</code> und öffnest <code>http://localhost:5173</code>.</p>
</html>`

function cached(value: string): Guard {
  let files: Guard | undefined
  return (c, next) => {
    if (!existsSync(config.webDir)) return next()
    files ??= serveStatic({ root: config.webDir, onFound: (_path, found) => found.header('Cache-Control', value) })
    return files(c, next)
  }
}

function createWeb() {
  const app = createApp()
  const index = join(config.webDir, 'index.html')
  app.get('/healthz', (c) => c.json({ ok: db.value<number>('SELECT 1') === 1 }))
  app.get('/assets/*', cached('public, max-age=31536000, immutable'), (c) => c.text('Nicht gefunden', 404))
  app.get('/:file{.+\\.(?!html$)\\w+}', cached('public, max-age=3600'))
  app.get('*', (c) => {
    c.header('Cache-Control', 'no-cache')
    return existsSync(index)
      ? c.html(readFileSync(index, 'utf8').replace('lang="de"', `lang="${getSettings().language}"`))
      : c.html(UNBUILT, 503)
  })
  return app
}

process.on('unhandledRejection', (error) => console.error('Unerwarteter Fehler:', error))

prepareData()
clearBackups()
adoptFormerDatabase()
useSecret(secret())
db.open(sqlite(join(config.dataDir, 'solva.db')))
storage.use(join(config.dataDir, 'files'))
provideBackup(backup)
checkSecret()
if (config.demo) await installDemo()

const app = createWeb()
const server = serve({
  port: config.port,
  hostname: config.host,
  fetch: (request, env) => app.fetch(request, { ip: clientIp(env.incoming as IncomingMessage) }),
}) as Server

let stopScheduler = () => {}

server.on('listening', () => {
  console.log(`Solva${config.demo ? '-Demo' : ''} läuft auf ${config.publicUrl || `http://localhost:${config.port}`}`)
  stopScheduler = startScheduler()
  engine.start().catch((error: unknown) => console.error('Der Mailabruf startet nicht:', error))
})

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') fail(`Port ${config.port} ist schon belegt. Setze PORT auf einen freien Port.`)
  if (error.code === 'EACCES') fail(`Port ${config.port} ist nicht erlaubt. Nimm einen Port über 1024.`)
  fail(`Der Server startet nicht: ${error.message}`)
})

let closing = false

async function close() {
  if (closing) return
  closing = true
  setTimeout(() => process.exit(1), 10_000).unref()
  stopScheduler()
  server.close()
  setTimeout(() => server.closeAllConnections(), 1000).unref()
  await engine.stop().catch((error: unknown) => console.error(error))
  server.closeAllConnections()
  db.close()
  process.exit(0)
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void close())
