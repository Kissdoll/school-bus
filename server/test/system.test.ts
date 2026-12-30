import { prefixes } from '../../shared/model.ts'
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { day, midnight, nearest, type Task, type Profile, type Detail } from '../../shared/model.ts'
process.env.BUS_TEST = '1'
process.env.DEMO = 'true'
const { app } = await import('../app.ts')
const { queryMyTasks } = await import('../agent.ts')
const server = app.listen(0, '127.0.0.1')
const sessions: Record<string, string> = {}
const people: Record<string, Profile> = {}
async function call(name: string, url: string, body?: any, status = 200, method = body ? 'POST' : 'GET') {
  const address = server.address() as { port: number }
  const res = await fetch('http://127.0.0.1:' + address.port + '/api' + url, {
    method,
    headers: { Authorization: 'Bearer ' + sessions[name], 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json()
  assert.equal(res.status, status, url + ' ' + (data.message || ''))
  return data
}
before(async () => {
  if (!server.listening) await once(server, 'listening')
  for (const name of ['admin', 'driver1', 'driver2']) {
    const { token, user } = await call('', '/login', { username: name, password: 'Bus@2027' })
    sessions[name] = token
    people[name] = user
  }
})
after(() => server.close())
test('authentication and data isolation', async () => {
  await call('', '/tasks', undefined, 401)
  await call('driver1', '/catalog', undefined, 403)
  const list: Task[] = await call('driver1', '/tasks')
  assert.ok(list.every((t) => t.driverId === 1 && t.status !== '草稿'))
  await call('driver2', '/tasks/' + list[0].id, undefined, 403)
  await call('driver2', '/buses/1/qr', undefined, 403)
  await call('admin', '/scan', { code: 'x' }, 403)
  const args = { from: day(), to: day(Date.now() + 86400000) }
  for (const name of ['driver1', 'driver2']) {
    const result = queryMyTasks(people[name], args)
    assert.ok(result.total > 0 && result.rows.every((t) => t.driverId === people[name].driverId))
  }
  assert.throws(() => queryMyTasks(people.driver1, { ...args, driverId: 2 }))
  assert.deepEqual((await call('driver1', '/ask', { question: '查看其他司机的任务' })).tasks, [])
})
test('catalog validation, conflict, reassignment and stale QR confirmation', async () => {
  const payload = {
    name: '罗师傅',
    code: prefixes.drivers + '-121',
    license: '42000019880609123X',
    licenseType: 'A1（大型客车）',
    expiresOn: '2032-12-01',
    duty: '空闲待命',
    username: 'test4',
    password: 'Test@887',
    phone: '13800000009',
  }
  const { id } = await call('admin', '/drivers', payload)
  await call('admin', '/drivers', { ...payload, code: prefixes.drivers + '-122' }, 409)
  await call('admin', '/drivers/' + id, undefined, 200, 'DELETE')
  await call('admin', '/buses/1', undefined, 409, 'DELETE')
  const start = midnight(day()) + 36000000
  const plan = {
    name: '临时接送',
    driverId: 1,
    busId: 1,
    routeId: 1,
    start,
    end: start + 60000,
    dispatch: true,
  }
  const created = await call('admin', '/tasks', plan)
  const url = '/tasks/' + created.id
  const t = await call('admin', url)
  await call('admin', '/tasks', { ...plan, busId: 2 }, 409)
  await call('admin', '/tasks', { ...plan, driverId: 2 }, 409)
  await call('admin', '/tasks', { ...plan, start: plan.end, end: plan.end + 60000 })
  await call('admin', url, { ...plan, driverId: 2 }, 200, 'PUT')
  await call('driver1', url + '/claim', { assigned: t.assigned, code: 'x' }, 403)
  await call('admin', url + '/cancel', { reason: '取消测试' })
  const canceled = await call('admin', url)
  assert.equal(canceled.status, '已取消')
})
test('route distance uses segments and clamps endpoints', () => {
  const line = [
    { lat: 30, lng: 114 },
    { lat: 30, lng: 114.02 },
  ]
  assert.equal(nearest({ lat: 30.001, lng: 114.01 }, line).distance, 111)
  assert.ok(nearest({ lat: 30, lng: 114.021 }, line).distance > 90)
})
test('scan, claim, GPS replay, alert recovery, signature and concurrent submissions', async () => {
  const { code } = await call('admin', '/buses/1/qr')
  const task = (await call('driver1', '/scan', { code }))[0]
  const url = '/tasks/' + task.id
  assert.deepEqual(await call('driver2', '/scan', { code }), [])
  await call('driver1', url + '/claim', { code: 'wrong', assigned: task.assigned }, 409)
  await call('driver1', url + '/claim', { code, assigned: task.assigned })
  await call('driver1', url + '/claim', { code, assigned: task.assigned }, 409)
  const t: Task = await call('driver1', url + '/start', {})
  await call('driver1', url + '/start', {}, 409)
  const make = (j: number, out: boolean) => ({
    lat: t.line.points[0].lat + (out ? 0.01 : 0),
    lng: t.line.points[0].lng,
    time: t.started! + j * 50,
    accuracy: 5,
    source: 'demo',
    crs: 'WGS84',
    key: String(j),
  })
  const points = [true, false, true, true, true, true].map((v, i) => make(i, v))
  const send = (points: any[]) => call('driver1', url + '/points', { points })
  assert.equal((await send([...points].reverse())).accepted, 6)
  assert.equal((await send(points)).accepted, 0)
  assert.equal((await send([{ ...make(7, true), accuracy: 99 }])).accepted, 0)
  const current = (await call('admin', url)).alarm
  assert.ok(current.first > current.threshold && current.peak >= current.first)
  const endpoint = '/alerts/' + current.id
  await call('driver1', endpoint, { note: '司机' }, 403, 'PUT')
  const handled = await call('admin', endpoint, { note: '联系司机' }, 200, 'PUT')
  assert.equal(handled.ended, null)
  assert.equal(handled.handledBy, people.admin.name)
  const revised = await call('admin', endpoint, { note: '已核实' }, 200, 'PUT')
  assert.equal(revised.handledAt, handled.handledAt)
  assert.equal(revised.note, '已核实')
  assert.ok((await call('admin', url)).alarm)
  await send([make(8, false), make(9, false), make(10, false)])
  assert.equal((await call('admin', url)).alarm, null)
  await send([make(11, true), make(12, true), make(13, true)])
  await call('driver1', url + '/finish', { ink: [] }, 400)
  const ink = [
    [
      [0, 0],
      [0.5, 0.5],
      [0.3, 0.2],
      [0.4, 0.8],
    ],
  ]
  await Promise.all([
    call('driver1', url + '/finish', { ink }),
    call('driver1', url + '/finish', { ink }, 409),
  ])
  const detail: Detail = await call('admin', url)
  assert.equal(detail.status, '已完成')
  assert.equal(detail.incidents.length, 2)
  assert.equal(detail.incidents[1].reason, '任务结束')
  assert.deepEqual(detail.signature, ink)
  assert.equal(detail.track.length, 12)
  await call('driver2', url, undefined, 403)
})

test('management metadata, strict codes, route snapshots and task numbers', async () => {
  const catalog = await call('admin', '/catalog')
  const counts = await call('admin', '/tasks')
  assert.equal(new Set(counts.map((row: Task) => row.code)).size, counts.length)
  assert.ok(counts.some((row: Task) => row.signed))
  assert.ok(counts.some((row: Task) => row.alerts))
  assert.ok(catalog.drivers.length > 10 && catalog.buses.length > 10 && catalog.routes.length > 10)
  for (const [kind, prefix] of Object.entries(prefixes)) {
    const r = catalog[kind][0]
    const url = '/' + kind + '/' + r.id
    for (const code of [
      prefix + '-000',
      prefix + '-1',
      prefix.toLowerCase() + '-001',
      prefix + '-1000',
      'ABC-123',
    ]) {
      await call('admin', url, { ...r, code }, 400, 'PUT')
    }
    await call('admin', url, { ...r, code: catalog[kind][1].code }, 409, 'PUT')
  }
  const driver = catalog.drivers[0]
  await call('admin', '/drivers/1', { ...driver, notes: '备注测试', emergency: '赵女士' }, 200, 'PUT')
  const line = catalog.routes[0]
  for (const r of catalog.routes) {
    assert.ok(r.road.path.length > r.points.length)
    assert.equal(r.road.stops.length, r.points.length)
    assert.equal(r.road.stops.at(-1), r.road.path.length - 1)
    assert.ok(r.road.meters > 0)
  }
  await call('admin', '/routes/plan', { points: [] }, 400)
  const preview = await call('admin', '/routes/plan', { points: line.points })
  assert.deepEqual(preview, line.road)
  await call('admin', '/routes/1', { ...line, threshold: 175, duration: 48 }, 200, 'PUT')
  const after = await call('admin', '/catalog')
  assert.equal(after.drivers[0].notes, '备注测试')
  assert.equal(after.routes[0].duration, 48)
  const start = midnight(day()) + 13 * 3600000
  const plan = {
    name: '午间补班',
    notes: '校门集合',
    busId: 1,
    driverId: 1,
    routeId: 1,
    start,
    end: start + 1200000,
    dispatch: true,
  }
  await call('admin', '/tasks', { ...plan, name: '' }, 400)
  const { id } = await call('admin', '/tasks', { ...plan, code: 'invalid' })
  const task = await call('admin', '/tasks/' + id)
  assert.match(task.code, new RegExp('^TSK-' + day(start).replaceAll('-', '') + '-[0-9]{4}$'))
  assert.equal(task.line.threshold, 175)
  assert.equal(task.notes, plan.notes)
  assert.equal(task.phone, driver.phone)
  assert.equal(task.signed, false)
  const { id: second } = await call('admin', '/tasks', { ...plan, start: plan.end, end: plan.end + 1200000 })
  assert.notEqual((await call('admin', '/tasks/' + second)).code, task.code)
  await call('admin', '/tasks/' + id, { ...plan, notes: '改派备注', code: 'bad-code' }, 200, 'PUT')
  const modified = await call('admin', '/tasks/' + id)
  assert.equal(modified.code, task.code)
  assert.equal(modified.notes, '改派备注')
  await call('admin', '/routes/1', line, 200, 'PUT')
  assert.equal((await call('admin', '/tasks/' + id)).line.threshold, 175)
})

test('driver enablement preserves credentials and revokes disabled sessions', async () => {
  const admin = 'admin'
  const url = '/drivers/12/active'
  const login = { username: 'driver12', password: 'Bus@2027' }
  const { token } = await call('', '/login', login)
  sessions.driver12 = token
  await call('driver12', '/tasks')
  await call('driver12', url, { active: 0 }, 403, 'PUT')
  await call(admin, '/drivers/1/active', { active: 0 }, 409, 'PUT')
  await call(admin, url, { active: 0 }, 200, 'PUT')
  await call('driver12', '/tasks', undefined, 401)
  await call('', '/login', login, 401)
  await call(admin, url, { active: 1 }, 200, 'PUT')
  await call('', '/login', login)
})
