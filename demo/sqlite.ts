import sqlite3InitModule from '@sqlite.org/sqlite-wasm'
import type { Driver, Value } from '../server/db/index.ts'

export async function memory(): Promise<Driver> {
  const sqlite = await sqlite3InitModule()
  const database = new sqlite.oo1.DB(':memory:', 'c')
  return {
    exec: (sql) => void database.exec(sql),
    prepare(sql) {
      const statement = database.prepare(sql)
      const start = (params: Value[]) => {
        statement.reset(true)
        if (params.length) statement.bind(params as never)
      }
      return {
        run(...params) {
          start(params)
          statement.step()
          statement.reset()
          return { changes: database.changes(), lastInsertRowid: Number(sqlite.capi.sqlite3_last_insert_rowid(database.pointer!)) }
        },
        get(...params) {
          start(params)
          const row = statement.step() ? statement.get({}) : undefined
          statement.reset()
          return row
        },
        all(...params) {
          start(params)
          const rows: unknown[] = []
          while (statement.step()) rows.push(statement.get({}))
          statement.reset()
          return rows
        },
      }
    },
    close: () => database.close(),
  }
}
