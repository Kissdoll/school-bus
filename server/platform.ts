import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { mkdirSync, existsSync, readFileSync } from 'node:fs'
if (existsSync('.env')) process.loadEnvFile('.env')

export const env = process.env
export function roads() {
  return JSON.parse(readFileSync(new URL('./wuhan-roads.json', import.meta.url), 'utf8'))
}

export function connect(demo: boolean) {
  mkdirSync('data', { recursive: true })
  const db = new DatabaseSync(
    process.env.BUS_TEST === '1' ? ':memory:' : demo ? 'data/demo.sqlite' : 'data/bus.sqlite',
  )
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000')
  return db
}

export const token = () => randomBytes(24).toString('hex')
export function hash(password: string, salt = token()) {
  return salt + ':' + scryptSync(password, salt, 32).toString('hex')
}
export function correct(pass: string, stored: string) {
  return timingSafeEqual(Buffer.from(hash(pass, stored.split(':')[0])), Buffer.from(stored))
}
