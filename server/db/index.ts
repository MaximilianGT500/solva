import { migrations } from './migrations.ts'

export type Value = string | number | bigint | null | Uint8Array
export type Input = Value | boolean | undefined | object

interface Statement {
  run(...params: Value[]): { changes: number | bigint; lastInsertRowid: number | bigint }
  get(...params: Value[]): unknown
  all(...params: Value[]): unknown[]
}

export interface Driver {
  exec(sql: string): void
  prepare(sql: string): Statement
  close(): void
}

let driver: Driver | null = null
let depth = 0
const cache = new Map<string, Statement>()

const encode = (value: Input): Value => {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'object' && !(value instanceof Uint8Array)) return JSON.stringify(value)
  return value as Value
}

function statement(sql: string) {
  if (!driver) throw new Error('Datenbank ist nicht geöffnet')
  let found = cache.get(sql)
  if (!found) {
    found = driver.prepare(sql)
    cache.set(sql, found)
  }
  return found
}

export type Row = Record<string, Input>

export const db = {
  get ready() {
    return driver !== null
  },
  open(next: Driver) {
    cache.clear()
    depth = 0
    driver = next
    driver.exec('PRAGMA foreign_keys = ON')
    const version = Number((driver.prepare('PRAGMA user_version').get() as { user_version: number }).user_version)
    for (let index = version; index < migrations.length; index++) {
      driver.exec('BEGIN')
      try {
        driver.exec(migrations[index]!)
        driver.exec(`PRAGMA user_version = ${index + 1}`)
        driver.exec('COMMIT')
      } catch (error) {
        driver.exec('ROLLBACK')
        throw error
      }
    }
  },
  close() {
    cache.clear()
    driver?.close()
    driver = null
  },
  exec(sql: string) {
    driver?.exec(sql)
  },
  get<T>(sql: string, ...params: Input[]) {
    return (statement(sql).get(...params.map(encode)) ?? undefined) as T | undefined
  },
  all<T>(sql: string, ...params: Input[]) {
    return statement(sql).all(...params.map(encode)) as T[]
  },
  value<T>(sql: string, ...params: Input[]) {
    const row = statement(sql).get(...params.map(encode)) as Record<string, T> | undefined
    return row ? (Object.values(row)[0] as T) : undefined
  },
  run(sql: string, ...params: Input[]) {
    const result = statement(sql).run(...params.map(encode))
    return { changes: Number(result.changes), id: Number(result.lastInsertRowid) }
  },
  insert(table: string, row: Row) {
    const keys = Object.keys(row)
    const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`
    return this.run(sql, ...keys.map((key) => row[key])).id
  },
  update(table: string, id: number | string, patch: Row) {
    const keys = Object.keys(patch).filter((key) => patch[key] !== undefined)
    if (!keys.length) return
    const sql = `UPDATE ${table} SET ${keys.map((key) => `${key} = ?`).join(', ')} WHERE id = ?`
    this.run(sql, ...keys.map((key) => patch[key]), id)
  },
  tx<T>(work: () => T): T {
    const name = `s${depth}`
    driver!.exec(depth ? `SAVEPOINT ${name}` : 'BEGIN IMMEDIATE')
    depth++
    try {
      const result = work()
      depth--
      driver!.exec(depth ? `RELEASE ${name}` : 'COMMIT')
      return result
    } catch (error) {
      depth--
      driver!.exec(depth ? `ROLLBACK TO ${name}` : 'ROLLBACK')
      if (depth) driver!.exec(`RELEASE ${name}`)
      throw error
    }
  },
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || !value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export const marks = (list: readonly unknown[]) => list.map(() => '?').join(', ')
