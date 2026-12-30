import initSqlJs from 'sql.js'
import wasm from 'sql.js/dist/sql-wasm.wasm?url'
import { get, set } from 'idb-keyval'
import { bytesToHex } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'
import roadsData from '../../server/wuhan-roads.json?raw'
import { day } from '../../shared/model'

// The public preview contains only generated demo records, scoped to this browser and day.
export const env: Record<string, string | undefined> = { DEMO: 'true' }
export const roads = () => JSON.parse(roadsData)
export const token = () => bytesToHex(crypto.getRandomValues(new Uint8Array(24)))
export function hash(password: string, salt = token()) {
  return salt + ':' + bytesToHex(sha256(new TextEncoder().encode(salt + password)))
}
export const correct = (password: string, stored: string) => hash(password, stored.split(':')[0]) === stored

const SQL = await initSqlJs({ locateFile: () => wasm })
const key = 'school-bus:preview:db:v4'
type Snapshot = { date: string; version: string; bytes: Uint8Array }
let snapshot: Snapshot | undefined
let database = new SQL.Database()
database.run('PRAGMA foreign_keys=ON')

function query(sql: string, args: any[], single: boolean) {
  const stmt = database.prepare(sql)
  try {
    stmt.bind(args)
    const rows = []
    while (stmt.step()) {
      rows.push(stmt.getAsObject())
      if (single) break
    }
    return rows
  } finally {
    stmt.free()
  }
}
export function connect() {
  return {
    location: () => null,
    exec: (sql: string) => database.exec(sql),
    prepare: (sql: string) => ({
      get: (...args: any[]) => query(sql, args, true)[0],
      all: (...args: any[]) => query(sql, args, false),
      run: (...args: any[]) => {
        database.run(sql, args)
        return {
          changes: database.getRowsModified(),
          lastInsertRowid: database.exec('SELECT last_insert_rowid()')[0].values[0][0],
        }
      },
    }),
  }
}

// Coordinate the monitor and the driver tab, including simultaneous writes.
let memoryOnly = false
export async function withDemo<T>(seed: () => void, write: boolean, fn: () => T) {
  const access = async () => {
    if (!memoryOnly) {
      try {
        const saved = await get<Snapshot>(key)
        if (saved?.date === day() && saved.version !== snapshot?.version) {
          database.close()
          database = new SQL.Database(saved.bytes)
          database.run('PRAGMA foreign_keys=ON')
          snapshot = saved
        }
      } catch {
        memoryOnly = true
      }
    }
    if (!snapshot) seed()
    const response = fn()
    if (!memoryOnly && (write || !snapshot)) {
      const bytes = database.export()
      database.run('PRAGMA foreign_keys=ON')
      snapshot = { date: day(), version: token(), bytes }
      try {
        await set(key, snapshot)
      } catch {
        memoryOnly = true
      }
    }
    return response
  }
  return navigator.locks ? navigator.locks.request(key, access) : access()
}
