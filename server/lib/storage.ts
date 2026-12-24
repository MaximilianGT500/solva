import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomToken, sha256 } from './crypto.ts'

let root = 'data/files'

const locate = (hash: string) => join(root, hash.slice(0, 2), hash)

export const storage = {
  use(directory: string) {
    root = directory
  },
  async put(data: Uint8Array) {
    const hash = sha256(data)
    const path = locate(hash)
    const known = await stat(path).catch(() => null)
    if (known?.size === data.byteLength) return hash
    await mkdir(dirname(path), { recursive: true })
    const temporary = `${path}.${randomToken(4)}`
    await writeFile(temporary, data)
    await rename(temporary, path)
    return hash
  },
  get: (hash: string): Promise<Uint8Array> => readFile(locate(hash)),
  remove: (hash: string) => rm(locate(hash), { force: true }),
}
