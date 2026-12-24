import type { LiveEvent } from '../../shared/types.ts'
import { hub } from '../lib/hub.ts'
import { isSignedIn } from '../services/auth.ts'
import { router } from './context.ts'

export const stream = router()

const PING = 25_000
const BACKLOG = -500

stream.get('/', (c) => {
  const user = c.get('user')
  const encoder = new TextEncoder()
  let stop = () => {}
  const events = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true
      const write = (text: string) => {
        if (!open) return
        if ((controller.desiredSize ?? 0) < BACKLOG) stop()
        else controller.enqueue(encoder.encode(text))
      }
      const send = (event: LiveEvent) => write(`data: ${JSON.stringify(event)}\n\n`)
      const unsubscribe = hub.subscribe(user.id, send)
      const timer = setInterval(() => (isSignedIn(user) ? write(': ping\n\n') : stop()), PING)
      stop = () => {
        if (!open) return
        open = false
        clearInterval(timer)
        unsubscribe()
        try {
          controller.close()
        } catch {
          return
        }
      }
      write('retry: 3000\n\n')
      send({ type: 'hello' })
    },
    cancel: () => stop(),
  })
  c.req.raw.signal.addEventListener('abort', () => stop())
  c.header('Content-Type', 'text/event-stream; charset=utf-8')
  c.header('Cache-Control', 'no-cache, no-transform')
  c.header('X-Accel-Buffering', 'no')
  return c.body(events)
})
