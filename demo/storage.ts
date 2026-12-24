import { sha256 } from './crypto.ts'

const files = new Map<string, Uint8Array>()

export const storage = {
  use() {},
  async put(data: Uint8Array) {
    const hash = sha256(data)
    files.set(hash, data)
    return hash
  },
  async get(hash: string) {
    const data = files.get(hash)
    if (!data) throw new Error('Datei fehlt')
    return data
  },
  async remove(hash: string) {
    files.delete(hash)
  },
  read: (hash: string) => files.get(hash),
}
