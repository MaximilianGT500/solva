import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const settings = fileURLToPath(new URL('../.env', import.meta.url))
if (existsSync(settings)) process.loadEnvFile(settings)

const env = { ...process.env, API_URL: process.env.API_URL ?? `http://127.0.0.1:${process.env.PORT ?? 3000}` }
const start = (...args: string[]) => spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' })

const children = [
  start('--disable-warning=ExperimentalWarning', '--watch', '--watch-preserve-output', 'server/index.ts', ...process.argv.slice(2)),
  start('node_modules/vite/bin/vite.js'),
]

let stopping = false

function stop(code: number) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) {
    if (child.exitCode !== null || !child.pid) continue
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
    else child.kill('SIGTERM')
  }
}

for (const child of children) {
  child.on('exit', (code) => stop(code ?? 0))
  child.on('error', (error) => {
    console.error(error.message)
    stop(1)
  })
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop(0))
