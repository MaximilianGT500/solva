import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { config } from './config.ts'
import { db } from './db/index.ts'
import { migrations } from './db/migrations.ts'
import type { UserRow } from './db/rows.ts'
import { sqlite } from './db/sqlite.ts'
import { overridePassword } from './services/auth.ts'

process.umask(0o077)

const databasePath = join(config.dataDir, 'solva.db')
const secretPath = join(config.dataDir, 'secret.key')
const filesPath = join(config.dataDir, 'files')
const LETTERS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'
const ROLES: Record<string, string> = { owner: 'Inhaber', admin: 'Administrator', agent: 'Agent' }

class Problem extends Error {}

const out = (text = '') => process.stdout.write(`${text}\n`)
const note = (text: string) => process.stderr.write(`${text}\n`)

function open() {
  if (!existsSync(databasePath)) throw new Problem(`In ${config.dataDir} liegt noch keine Datenbank. Starte Solva zuerst.`)
  db.open(sqlite(databasePath))
}

function tar(args: string[]): Promise<void> {
  return new Promise((done, failed) => {
    const child = spawn('tar', args, { stdio: 'inherit' })
    child.on('error', () => failed(new Problem('Das Programm „tar“ fehlt auf diesem System.')))
    child.on('close', (code) =>
      code === 0 || (code === 1 && args[0] === '-czf') ? done() : failed(new Problem('Das Archiv ließ sich nicht lesen oder schreiben.')),
    )
  })
}

async function inWorkDir(work: (dir: string) => Promise<void>) {
  mkdirSync(config.dataDir, { recursive: true })
  const dir = mkdtempSync(join(config.dataDir, '.sicherung-'))
  try {
    await work(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function listUsers() {
  open()
  const rows = db.all<UserRow>('SELECT * FROM users ORDER BY id')
  db.close()
  if (!rows.length) return out('Es gibt noch kein Konto. Öffne Solva im Browser und leg das erste an.')
  const width = Math.max(...rows.map((row) => row.email.length))
  for (const row of rows) {
    const state = row.disabled ? 'deaktiviert' : row.totp_enabled ? '2FA an' : '2FA aus'
    out([row.email.padEnd(width), (ROLES[row.role] ?? row.role).padEnd(13), state.padEnd(11), row.name].join('  '))
  }
}

async function resetPassword(address: string | undefined) {
  if (!address) throw new Problem('Nenne die Adresse des Kontos, zum Beispiel: solva password emily@example.com')
  open()
  const row = db.get<UserRow>('SELECT * FROM users WHERE lower(email) = ?', address.trim().toLowerCase())
  if (!row) {
    db.close()
    throw new Problem(`Das Konto „${address}“ gibt es nicht. Alle Konten zeigt: solva users`)
  }
  const block = () => Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
  const next = Array.from({ length: 4 }, block).join('-')
  await overridePassword(row.id, next, false)
  db.close()
  out(`Neues Passwort für ${row.email}: ${next}`)
  out(
    'Alle Sitzungen dieses Kontos sind beendet, der zweite Faktor ist aus. Setz unter Einstellungen, Sicherheit gleich ein eigenes Passwort.',
  )
  if (row.disabled) out('Das Konto ist noch deaktiviert. Ein Administrator kann es unter Einstellungen, Team wieder aktivieren.')
}

async function save() {
  if (process.stdout.isTTY) throw new Problem('Leite die Ausgabe in eine Datei um, zum Beispiel: solva backup > solva.tar.gz')
  await inWorkDir(async (dir) => {
    open()
    db.run('VACUUM INTO ?', join(dir, 'solva.db'))
    db.close()
    const parts = ['-C', dir, 'solva.db']
    if (existsSync(secretPath)) {
      copyFileSync(secretPath, join(dir, 'secret.key'))
      parts.push('secret.key')
    }
    if (existsSync(filesPath)) parts.push('-C', config.dataDir, 'files')
    await tar(['-czf', '-', ...parts])
  })
  if (config.secret)
    note(
      'APP_SECRET steht in deiner .env und nicht in der Sicherung. Heb ihn mit auf, sonst sind die Zugangsdaten der Postfächer verloren.',
    )
}

function inspect(path: string) {
  let version: number
  try {
    const found = new DatabaseSync(path, { readOnly: true })
    const sound = (found.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check === 'ok'
    version = (found.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
    found.close()
    if (!sound || version === 0) throw new Error('beschädigt')
  } catch {
    throw new Problem('Die Datenbank in der Sicherung ist beschädigt. Es wurde nichts verändert.')
  }
  if (version > migrations.length) {
    throw new Problem('Die Sicherung stammt von einer neueren Version. Aktualisiere Solva zuerst. Es wurde nichts verändert.')
  }
}

function setAside(path: string) {
  rmSync(`${path}.vorher`, { recursive: true, force: true })
  if (existsSync(path)) renameSync(path, `${path}.vorher`)
}

async function restore(force: boolean) {
  if (process.stdin.isTTY) throw new Problem('Gib die Sicherung als Eingabe mit, zum Beispiel: solva restore < solva.tar.gz')
  if (existsSync(`${databasePath}-shm`) && !force) {
    throw new Problem('Solva läuft noch. Halte es zuerst an. Ist es abgestürzt, hilft: solva restore --force < solva.tar.gz')
  }
  await inWorkDir(async (dir) => {
    await tar(['-xzf', '-', '--no-same-owner', '-C', dir])
    const found = join(dir, 'solva.db')
    if (!existsSync(found)) throw new Problem('In dem Archiv steckt keine Sicherung von Solva. Es wurde nichts verändert.')
    inspect(found)
    for (const suffix of ['-wal', '-shm', '']) setAside(databasePath + suffix)
    renameSync(found, databasePath)
    setAside(filesPath)
    if (existsSync(join(dir, 'files'))) renameSync(join(dir, 'files'), filesPath)
    if (existsSync(join(dir, 'secret.key'))) {
      setAside(secretPath)
      renameSync(join(dir, 'secret.key'), secretPath)
    }
  })
  out('Die Sicherung ist eingespielt. Der Stand davor liegt daneben, die Namen enden auf .vorher.')
}

const help = () =>
  out(`Solva auf der Kommandozeile

  solva users                      Alle Konten anzeigen
  solva password <mail>            Neues Passwort setzen und den zweiten Faktor ausschalten
  solva backup > datei.tar.gz      Datenbank, Anhänge und Schlüssel sichern, Solva läuft dabei weiter
  solva restore < datei.tar.gz     Sicherung einspielen, Solva muss dafür angehalten sein
  solva version                    Version anzeigen
  solva help                       Diese Hilfe`)

const [command = 'help', ...rest] = process.argv.slice(2)

try {
  switch (command) {
    case 'users':
      listUsers()
      break
    case 'password':
      await resetPassword(rest[0])
      break
    case 'backup':
      await save()
      break
    case 'restore':
      await restore(rest.includes('--force'))
      break
    case 'version':
      out((JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version)
      break
    case 'help':
    case '--help':
    case '-h':
      help()
      break
    default:
      throw new Problem(`Den Befehl „${command}“ gibt es nicht. Alle Befehle zeigt: solva help`)
  }
} catch (error) {
  note(error instanceof Problem ? error.message : `Unerwarteter Fehler: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
