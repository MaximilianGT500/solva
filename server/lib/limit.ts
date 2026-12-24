import { plural } from '../../shared/text.ts'
import { HttpError } from './http.ts'

interface Bucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()

export function limit(key: string, max: number, windowMs: number) {
  const now = Date.now()
  if (buckets.size > 5000) {
    for (const [name, bucket] of buckets) if (bucket.resetAt < now) buckets.delete(name)
  }
  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return
  }
  bucket.count++
  if (bucket.count > max) {
    const minutes = Math.max(1, Math.ceil((bucket.resetAt - now) / 60_000))
    throw new HttpError(
      429,
      plural(minutes, 'Zu viele Versuche. Probier es in {n} Minute erneut.', 'Zu viele Versuche. Probier es in {n} Minuten erneut.'),
    )
  }
}

export const clearLimit = (key: string) => buckets.delete(key)
