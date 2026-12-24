import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

const COST = { N: 32768, r: 8, p: 3, maxmem: 96 * 1024 * 1024 }
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

let key: Buffer = randomBytes(32)

export function useSecret(secret: string) {
  key = createHash('sha256').update(secret).digest()
}

export const randomToken = (bytes = 24) => randomBytes(bytes).toString('base64url')
export const sha256 = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
export const hmac = (secret: string, value: string) => createHmac('sha256', secret).update(value).digest('hex')

export function encrypt(plain: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url')}`
}

export function decrypt(payload: string) {
  const raw = Buffer.from(payload.slice(3), 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
  decipher.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
}

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((done, fail) =>
    scrypt(password.normalize('NFKC'), salt, 32, COST, (error, result) => (error ? fail(error) : done(result))),
  )

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  const hash = await derive(password, salt)
  return `scrypt.${salt.toString('base64url')}.${hash.toString('base64url')}`
}

export async function verifyPassword(password: string, stored: string | null) {
  const [, salt = '', hash = ''] = (stored ?? '').split('.')
  const actual = await derive(password, Buffer.from(salt || 'leer', 'base64url'))
  const expected = Buffer.from(hash, 'base64url')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

function sameText(left: string, right: string) {
  const a = Buffer.from(sha256(left))
  const b = Buffer.from(sha256(right))
  return timingSafeEqual(a, b)
}

export function base32(data: Uint8Array) {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of data) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits) output += ALPHABET[(value << (5 - bits)) & 31]
  return output
}

function fromBase32(text: string) {
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const char of text) {
    const index = ALPHABET.indexOf(char)
    if (index < 0) continue
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

export const totpSecret = () => base32(randomBytes(20))

export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', fromBase32(secret)).update(counter).digest()
  const offset = digest[19]! & 15
  const number = digest.readUInt32BE(offset) & 0x7fffffff
  return String(number % 1_000_000).padStart(6, '0')
}

export function totpVerify(secret: string, code: string, lastStep: number) {
  const now = Math.floor(Date.now() / 30_000)
  const clean = code.replace(/\D/g, '')
  for (const step of [now, now - 1, now + 1]) {
    if (step > lastStep && sameText(totpCode(secret, step), clean)) return step
  }
  return null
}
