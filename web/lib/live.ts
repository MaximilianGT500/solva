import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { t } from '#shared/text.ts'
import type { LiveEvent, Notification, Presence, Prefs } from '#shared/types.ts'
import { openStream } from './api.ts'
import { stateQuery } from './queries.ts'
import { createStore, useStore } from './store.ts'

const presence = createStore<Record<number, Presence[]>>({})
export const connection = createStore<'online' | 'offline'>('online')
export const usePresence = (ticketId: number) => useStore(presence)[ticketId] ?? []

const waiting = new Map<string, ReturnType<typeof setTimeout>>()

function soon(client: QueryClient, key: unknown[], delay = 250) {
  const name = JSON.stringify(key)
  if (waiting.has(name)) return
  waiting.set(
    name,
    setTimeout(() => {
      waiting.delete(name)
      void client.invalidateQueries({ queryKey: key })
    }, delay),
  )
}

export function chime() {
  try {
    const audio = new AudioContext()
    const gain = audio.createGain()
    gain.connect(audio.destination)
    gain.gain.setValueAtTime(0.0001, audio.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.08, audio.currentTime + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.5)
    for (const [index, pitch] of [659, 880].entries()) {
      const tone = audio.createOscillator()
      tone.type = 'sine'
      tone.frequency.value = pitch
      tone.connect(gain)
      tone.start(audio.currentTime + index * 0.12)
      tone.stop(audio.currentTime + 0.5)
    }
    setTimeout(() => void audio.close(), 800)
  } catch {
    return
  }
}

function announce(notification: Notification, prefs: Prefs, open: (id: number) => void) {
  if (prefs.sound) chime()
  const id = notification.ticketId
  if (document.hidden && prefs.desktop && 'Notification' in window && window.Notification.permission === 'granted') {
    const popup = new window.Notification(notification.title, { body: notification.body, tag: `ticket-${id ?? 'info'}` })
    popup.onclick = () => {
      window.focus()
      if (id) open(id)
      popup.close()
    }
    return
  }
  if (id && location.pathname === `/tickets/${id}`) return
  toast(notification.title, {
    description: notification.body,
    ...(id ? { action: { label: t('Öffnen'), onClick: () => open(id) } } : {}),
  })
}

function react(client: QueryClient, event: LiveEvent, open: (id: number) => void) {
  switch (event.type) {
    case 'ticket':
      soon(client, ['ticket', event.id], 80)
      soon(client, ['tickets'])
      soon(client, ['counts'])
      break
    case 'message-state':
      soon(client, ['ticket', event.ticketId], 80)
      break
    case 'tickets':
      soon(client, ['tickets'])
      soon(client, ['counts'])
      break
    case 'presence':
      presence.set((current) => ({ ...current, [event.id]: event.users }))
      break
    case 'mailbox':
      soon(client, ['bootstrap'])
      soon(client, ['mailbox-logs', event.id])
      break
    case 'notification': {
      soon(client, ['notifications'], 50)
      const me = client.getQueryData(stateQuery.queryKey)?.me
      if (me) announce(event.notification, me.prefs, open)
      break
    }
    case 'refresh':
      soon(client, [event.scope])
      break
  }
}

export function useLive(open: (id: number) => void) {
  const client = useQueryClient()
  useEffect(() => {
    let dropped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const close = openStream(
      (event) => react(client, event, open),
      () => {
        clearTimeout(timer)
        connection.set('online')
        if (dropped) void client.invalidateQueries()
        dropped = false
      },
      () => {
        dropped = true
        clearTimeout(timer)
        timer = setTimeout(() => connection.set('offline'), 4000)
      },
    )
    return () => {
      clearTimeout(timer)
      close()
    }
  }, [client, open])
}
