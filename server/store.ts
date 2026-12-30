import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { planLocal } from './routing.ts'
import { demo, requireThat, off } from './config.ts'
import { resourceCode, prefixes, taskPrefix } from '../shared/model.ts'
import type { Task, Profile, Detail, Line } from '../shared/model.ts'

mkdirSync('data', { recursive: true })
export const db = new DatabaseSync(
  process.env.BUS_TEST === '1' ? ':memory:' : demo ? 'data/demo.sqlite' : 'data/bus.sqlite',
)
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000')
export const run = (sql: string, ...args: SQLInputValue[]) => db.prepare(sql).run(...args)
export const all = <T = any>(sql: string, ...args: SQLInputValue[]) => db.prepare(sql).all(...args) as T[]
export const one = <T = any>(sql: string, ...args: SQLInputValue[]) =>
  db.prepare(sql).get(...args) as T | undefined
export function transaction<T>(fn: () => T) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const data = fn()
    db.exec('COMMIT')
    return data
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
if (!one('PRAGMA user_version')?.user_version)
  transaction(() =>
    db.exec(`
 CREATE TABLE drivers(id INTEGER PRIMARY KEY,name TEXT NOT NULL,code TEXT UNIQUE,phone TEXT,active INTEGER);
 CREATE TABLE buses(id INTEGER PRIMARY KEY,name TEXT UNIQUE,code TEXT UNIQUE,seats INTEGER,active INTEGER,token TEXT UNIQUE);
 CREATE TABLE routes(id INTEGER PRIMARY KEY,name TEXT UNIQUE,points TEXT,active INTEGER);
 CREATE TABLE accounts(id INTEGER PRIMARY KEY,username TEXT UNIQUE,secret TEXT,role TEXT,driverId INTEGER UNIQUE REFERENCES drivers ON DELETE CASCADE);
 CREATE TABLE sessions(token TEXT PRIMARY KEY,userId INTEGER REFERENCES accounts ON DELETE CASCADE,expires INTEGER);
 CREATE TABLE tasks(id INTEGER PRIMARY KEY, driverId INTEGER REFERENCES drivers,busId INTEGER REFERENCES buses,routeId INTEGER REFERENCES routes,
   line TEXT,start INTEGER,end INTEGER,status TEXT,assigned INTEGER,started INTEGER,finished INTEGER,offCount INTEGER DEFAULT 0,backCount INTEGER DEFAULT 0);
 CREATE INDEX assignments ON tasks(driverId,start,end);
 CREATE INDEX schedule ON tasks(busId,start,end);
 CREATE TABLE events(id INTEGER PRIMARY KEY,taskId INTEGER REFERENCES tasks,actor TEXT,action TEXT,time INTEGER);
 CREATE TABLE tracks(id INTEGER PRIMARY KEY, taskId INTEGER REFERENCES tasks, time INTEGER, key TEXT, lat REAL,lng REAL,crs TEXT,accuracy REAL,source TEXT,distance INTEGER,UNIQUE(taskId,key),UNIQUE(taskId,time));
 CREATE TABLE alerts(id INTEGER PRIMARY KEY,taskId INTEGER REFERENCES tasks,started INTEGER,ended INTEGER,peak INTEGER,reason TEXT DEFAULT '');
 CREATE UNIQUE INDEX ongoing ON alerts(taskId) WHERE ended IS NULL;
 CREATE TABLE signatures(taskId INTEGER PRIMARY KEY REFERENCES tasks,ink TEXT,time INTEGER);
 PRAGMA user_version=1;
`),
  )
if (one('PRAGMA user_version')?.user_version === 1)
  transaction(() =>
    db.exec(`
 CREATE INDEX task_events ON events(taskId,id);
 CREATE INDEX task_alerts ON alerts(taskId,started);
 PRAGMA user_version=2;
`),
  )
// Upgrade existing local databases in place, retaining IDs and route snapshots.
if (one('PRAGMA user_version')?.user_version === 2)
  transaction(() => {
    db.exec(`
   ALTER TABLE drivers ADD COLUMN license TEXT NOT NULL DEFAULT '';
   ALTER TABLE drivers ADD COLUMN licenseType TEXT NOT NULL DEFAULT '';
   ALTER TABLE drivers ADD COLUMN expiresOn TEXT NOT NULL DEFAULT '';
   ALTER TABLE drivers ADD COLUMN duty TEXT NOT NULL DEFAULT '空闲待命';
   ALTER TABLE drivers ADD COLUMN emergency TEXT NOT NULL DEFAULT '';
   ALTER TABLE drivers ADD COLUMN emergencyPhone TEXT NOT NULL DEFAULT '';
   ALTER TABLE buses ADD COLUMN vehicleModel TEXT NOT NULL DEFAULT '';
   ALTER TABLE buses ADD COLUMN terminal TEXT NOT NULL DEFAULT '';
   ALTER TABLE buses ADD COLUMN vehicleState TEXT NOT NULL DEFAULT '可用待命';
   UPDATE buses SET vehicleState='已停用' WHERE active=0;
   UPDATE drivers SET duty='执行任务中' WHERE id IN(SELECT driverId FROM tasks WHERE status='进行中');
   UPDATE buses SET vehicleState='运行中' WHERE id IN(SELECT busId FROM tasks WHERE status='进行中');
   ALTER TABLE routes ADD COLUMN code TEXT;
   ALTER TABLE routes ADD COLUMN direction TEXT NOT NULL DEFAULT '早班接学';
   ALTER TABLE routes ADD COLUMN threshold INTEGER NOT NULL DEFAULT ${off};
   ALTER TABLE routes ADD COLUMN duration INTEGER NOT NULL DEFAULT 30;
   ALTER TABLE tasks ADD COLUMN notes TEXT NOT NULL DEFAULT '';
   ALTER TABLE tasks ADD COLUMN name TEXT NOT NULL DEFAULT '';
   ALTER TABLE tasks ADD COLUMN code TEXT;
   CREATE UNIQUE INDEX route_codes ON routes(code);
   CREATE UNIQUE INDEX task_codes ON tasks(code);
   CREATE UNIQUE INDEX license_numbers ON drivers(license) WHERE license<>'';
   CREATE UNIQUE INDEX gps_terminals ON buses(terminal) WHERE terminal<>'';
 `)
    for (const table of Object.keys(prefixes) as (keyof typeof prefixes)[]) {
      db.exec('ALTER TABLE ' + table + " ADD COLUMN notes TEXT NOT NULL DEFAULT ''")
      const prefix = prefixes[table]
      const rows = all('SELECT id,code FROM ' + table + ' ORDER BY id')
      const used = new Set(rows.map((r) => r.code))
      let n = 1
      for (const row of rows) {
        if (new RegExp('^' + prefix + '-[0-9]{3}$').test(row.code) && !row.code.endsWith('000')) continue
        while (used.has(resourceCode(prefix, n))) n++
        requireThat(n <= 999, '编号已满')
        run('UPDATE ' + table + ' SET code=? WHERE id=?', resourceCode(prefix, n++), row.id)
      }
    }
    for (const task of all('SELECT id,routeId,line,start FROM tasks ORDER BY id')) {
      const line = JSON.parse(task.line)
      const snapshot = { ...getLine(task.routeId), ...line }
      run(
        'UPDATE tasks SET code=?,name=?,line=? WHERE id=?',
        newTaskCode(task.start),
        line.name,
        JSON.stringify(snapshot),
        task.id,
      )
    }
    db.exec('PRAGMA user_version=3')
  })
if (one('PRAGMA user_version')?.user_version === 3)
  transaction(() => {
    db.exec(`
     ALTER TABLE routes ADD COLUMN road TEXT;
     ALTER TABLE alerts ADD COLUMN first REAL;
     ALTER TABLE alerts ADD COLUMN threshold REAL NOT NULL DEFAULT ${off};
     ALTER TABLE alerts ADD COLUMN handledAt INTEGER;
     ALTER TABLE alerts ADD COLUMN handledBy TEXT NOT NULL DEFAULT '';
     ALTER TABLE alerts ADD COLUMN note TEXT NOT NULL DEFAULT '';
     UPDATE alerts SET
        threshold=COALESCE((SELECT json_extract(line,'$.threshold') FROM tasks WHERE id=alerts.taskId),${off}),
        first=(SELECT distance FROM tracks WHERE taskId=alerts.taskId AND time=alerts.started);
    `)
    for (const route of all('SELECT id,points FROM routes')) {
      const road = planLocal(JSON.parse(route.points))
      if (road) run('UPDATE routes SET road=? WHERE id=?', JSON.stringify(road), route.id)
    }
    for (const task of all('SELECT id,line FROM tasks')) {
      const line = JSON.parse(task.line) as Line
      const road = planLocal(line.points)
      if (road)
        run(
          'UPDATE tasks SET line=?,offCount=0,backCount=0 WHERE id=?',
          JSON.stringify({ ...line, road }),
          task.id,
        )
    }
    db.exec('PRAGMA user_version=4')
  })
export function newTaskCode(start: number) {
  const prefix = taskPrefix(start)
  const last = one('SELECT code FROM tasks WHERE code GLOB ? ORDER BY code DESC LIMIT 1', prefix + '*')
  const seq = last ? Number(last.code.slice(-4)) + 1 : 1
  requireThat(seq <= 9999, '当日任务编号已满')
  return prefix + String(seq).padStart(4, '0')
}
export const token = () => randomBytes(24).toString('hex')
export function hash(password: string, salt = token()) {
  return salt + ':' + scryptSync(password, salt, 32).toString('hex')
}
export function correct(pass: string, stored: string) {
  return timingSafeEqual(Buffer.from(hash(pass, stored.split(':')[0])), Buffer.from(stored))
}
export const profileSQL = `SELECT a.id,a.username,a.role,a.driverId,COALESCE(d.name,'调度管理员') name FROM accounts a LEFT JOIN drivers d ON a.driverId=d.id`
export const activeSQL = "(a.role='admin' OR d.active=1)"
export function unpackLine(row: any): Line {
  return { ...row, points: JSON.parse(row.points), road: row.road ? JSON.parse(row.road) : null }
}
export function getLine(id: number) {
  const row = one('SELECT * FROM routes WHERE id=?', id)
  requireThat(row, '路线不存在', 404)
  return unpackLine(row)
}
export function event(id: number, actor: string, action: string, time = Date.now()) {
  run('INSERT INTO events(taskId,actor,action,time) VALUES(?,?,?,?)', id, actor, action, time)
}
export function tasks(filter = '1', ...args: SQLInputValue[]): Task[] {
  const rows = all(
    `SELECT t.*,d.name driver,d.phone phone,b.name bus,EXISTS(SELECT 1 FROM signatures WHERE taskId=t.id) signed FROM tasks t JOIN drivers d ON t.driverId=d.id JOIN buses b ON b.id=t.busId WHERE ${filter} ORDER BY t.start DESC,t.id DESC`,
    ...args,
  )
  return rows.map((r) => ({
    ...r,
    signed: Boolean(r.signed),
    line: JSON.parse(r.line),
    latest: one('SELECT * FROM tracks WHERE taskId=? ORDER BY time DESC LIMIT 1', r.id) ?? null,
    alarm: one('SELECT * FROM alerts WHERE taskId=? AND ended IS NULL', r.id) ?? null,
    alerts: one('SELECT COUNT(*) n FROM alerts WHERE taskId=?', r.id).n,
  }))
}
export function getTask(id: number, user: Profile) {
  const task = tasks('t.id=?', id)[0]
  requireThat(task, '任务不存在', 404)
  requireThat(
    user.role === 'admin' || (task.driverId === user.driverId && task.status !== '草稿'),
    '无权访问此任务',
    403,
  )
  return task
}
export function detail(task: Task, after = 0): Detail {
  return {
    ...task,
    track: all('SELECT * FROM tracks WHERE taskId=? AND id>? ORDER BY time', task.id, after),
    events: all('SELECT * FROM events WHERE taskId=? ORDER BY id', task.id),
    incidents: all('SELECT * FROM alerts WHERE taskId=? ORDER BY id', task.id),
    signature: JSON.parse(one('SELECT ink FROM signatures WHERE taskId=?', task.id)?.ink ?? 'null'),
  }
}
