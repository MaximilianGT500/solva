import { useEffect, useLayoutEffect, useRef, useState } from 'react'

export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

export const useWide = () => useMedia('(min-width: 1024px)')

export function useDebounced<T>(value: T, delay = 200) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

const tickers = new Set<() => void>()
let ticker: ReturnType<typeof setInterval> | undefined

export function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const update = () => setNow(Date.now())
    tickers.add(update)
    ticker ??= setInterval(() => {
      for (const listener of tickers) listener()
    }, 30_000)
    return () => {
      tickers.delete(update)
      if (tickers.size) return
      clearInterval(ticker)
      ticker = undefined
    }
  }, [])
  return now
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) &&
  !['checkbox', 'radio', 'button'].includes((target as HTMLInputElement).type)

const describe = (event: KeyboardEvent) => {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  const parts: string[] = []
  if (event.metaKey || event.ctrlKey) parts.push('mod')
  if (event.altKey) parts.push('alt')
  if (event.shiftKey && (event.key.length > 1 || parts.length)) parts.push('shift')
  parts.push(key)
  return parts.join('+')
}

export type Shortcuts = Record<string, (event: KeyboardEvent) => void>

const layers: { current: Shortcuts }[] = []
const pending = { key: '', at: 0 }
const overlay = ['dialog', 'alertdialog', 'menu', 'listbox'].map((role) => `[role="${role}"]:not([data-closed], [data-closed] *)`).join()

function handle(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  const combo = describe(event)
  if (event.repeat && !/^(j|k|ArrowUp|ArrowDown)$/.test(combo)) return
  if (!combo.startsWith('mod+') && (isTyping(event.target) || document.querySelector(overlay))) return
  const find = (name: string) => layers.findLast((layer) => layer.current[name])?.current[name]
  const chained = Date.now() - pending.at < 900 ? find(`${pending.key} ${combo}`) : undefined
  const action = chained ?? find(combo)
  pending.key = action ? '' : combo
  pending.at = Date.now()
  if (!action) return
  event.preventDefault()
  action(event)
}

export function useShortcuts(shortcuts: Shortcuts, enabled = true) {
  const latest = useRef(shortcuts)
  useLayoutEffect(() => {
    latest.current = shortcuts
  })
  useEffect(() => {
    if (!enabled) return
    if (!layers.length) document.addEventListener('keydown', handle)
    layers.push(latest)
    return () => {
      layers.splice(layers.indexOf(latest), 1)
      if (!layers.length) document.removeEventListener('keydown', handle)
    }
  }, [enabled])
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title
  }, [title])
}

export const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent)
