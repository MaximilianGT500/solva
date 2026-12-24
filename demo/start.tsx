import { t } from '../shared/text.ts'
import { createMemoryHistory } from '@tanstack/react-router'
import { toast } from 'sonner'
import { createApp } from '../server/app.ts'
import { db } from '../server/db/index.ts'
import type { AttachmentRow } from '../server/db/rows.ts'
import { installDemo } from '../server/demo/seed.ts'
import { hub } from '../server/lib/hub.ts'
import { startScheduler } from '../server/services/scheduler.ts'
import { usePlatform } from '@/lib/api.ts'
import { router } from '@/router.tsx'
import { engine } from './mail.ts'
import { memory } from './sqlite.ts'
import { storage } from './storage.ts'

const links = new Map<string, string>()

function fileUrl(id: string) {
  let link = links.get(id)
  if (!link) {
    const file = db.get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', id)
    const data = file && storage.read(file.hash)
    if (!data) return ''
    link = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: file.mime }))
    links.set(id, link)
  }
  return link
}

const unavailable = () =>
  void toast(t('In der Demo nicht möglich'), { description: t('Dateien und neue Fenster öffnen sich in der installierten App.') })

document.addEventListener(
  'click',
  (event) => {
    const link = (event.target as Element).closest?.('a[download], a[target="_blank"][href^="/"], a[target="_blank"][href^="blob:"]')
    if (!link) return
    event.preventDefault()
    event.stopPropagation()
    unavailable()
  },
  true,
)

const progress = document.getElementById('progress')
const say = async (text: string) => {
  if (progress) progress.textContent = text
  await new Promise((done) => setTimeout(done, 30))
}

try {
  await say(t('Datenbank wird geladen'))
  db.open(await memory())
  await say(t('Kunden und Tickets werden angelegt'))
  await installDemo({ days: 90 })
  await say(t('Gleich geht es los'))
  const app = createApp()
  usePlatform({
    fetch: async (path, init) => app.request(path, init, { trustedUser: 1 }),
    fileUrl,
    save: unavailable,
    stream(listener, onOpen) {
      const stop = hub.subscribe(1, listener)
      onOpen()
      return stop
    },
  })
  await engine.start()
  startScheduler()
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: ['/tickets?view=mine'] }) })
  await import('../web/app.tsx')
} catch (error) {
  console.error(error)
  await say(t('Die Demo startet in diesem Browser nicht. Versuch es mit einer aktuellen Version von Chrome, Firefox oder Safari.'))
}
