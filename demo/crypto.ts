import { hmac as sign } from '@noble/hashes/hmac.js'
import { sha1 } from '@noble/hashes/legacy.js'
import { sha256 as digest } from '@noble/hashes/sha2.js'
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

const bytes = (value: string | Uint8Array) => (typeof value === 'string' ? utf8ToBytes(value) : value)

export const useSecret = () => {}
export const randomToken = (size = 24) =>
  btoa(String.fromCharCode(...randomBytes(size)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
export const sha256 = (value: string | Uint8Array) => bytesToHex(digest(bytes(value)))
export const hmac = (secret: string, value: string) => bytesToHex(sign(digest, bytes(secret), bytes(value)))
export const encrypt = (plain: string) => `v1.${encodeURIComponent(plain)}`
export const decrypt = (payload: string) => decodeURIComponent(payload.slice(3))
export const hashPassword = async (password: string) => sha256(password)
export const verifyPassword = async (password: string, stored: string | null) => sha256(password) === stored

export function base32(data: Uint8Array) {
  let bits = ''
  for (const byte of data) bits += byte.toString(2).padStart(8, '0')
  return (bits.match(/.{1,5}/g) ?? []).map((part) => ALPHABET[Number.parseInt(part.padEnd(5, '0'), 2)]).join('')
}

function fromBase32(text: string) {
  const bits = Array.from(text, (char) => ALPHABET.indexOf(char).toString(2).padStart(5, '0')).join('')
  return Uint8Array.from(bits.match(/.{8}/g) ?? [], (part) => Number.parseInt(part, 2))
}

export const totpSecret = () => base32(randomBytes(20))

export function totpCode(secret: string, step: number) {
  const counter = new Uint8Array(8)
  new DataView(counter.buffer).setBigUint64(0, BigInt(step))
  const result = sign(sha1, fromBase32(secret), counter)
  const number = new DataView(result.buffer, result.byteOffset).getUint32(result[19]! & 15) & 0x7fffffff
  return String(number % 1_000_000).padStart(6, '0')
}

export function totpVerify(secret: string, code: string, lastStep: number) {
  const now = Math.floor(Date.now() / 30_000)
  const clean = code.replace(/\D/g, '')
  return [now, now - 1, now + 1].find((step) => step > lastStep && totpCode(secret, step) === clean) ?? null
}
