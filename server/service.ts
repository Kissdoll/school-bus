import { newTaskCode, run, one, event, getLine, hash, token, tasks, getTask } from './store.ts'
import { planLocal, validatePoints } from './routing.ts'
import { back, off, samples, requireThat, str, demo } from './config.ts'
import {
  type Task,
  type RoadPlan,
  roadPath,
  type Profile,
  type Point,
  type Fix,
  nearest,
  validInk,
  dateTime,
  day,
  licenses,
  duties,
  directions,
  vehicleStates,
  prefixes,
  taskPrefix,
  meters,
} from '../shared/model.ts'

type Body = Record<string, any>
function coords(p: Point) {
  return (
    p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
  )
}
export const resources = { drivers: 'driverId', buses: 'busId', routes: 'routeId' }
export type Resource = keyof typeof resources
function optional(value: unknown, label: string, max = 200) {
  return value == null || (typeof value === 'string' && !value.trim()) ? '' : str(value, label, max)
}
function choice(value: unknown, choices: string[], label: string) {
  requireThat(typeof value === 'string' && choices.includes(value), label + '无效')
  return value
}
function numberIn(value: number, min: number, max: number, label: string) {
  requireThat(
    Number.isInteger(value) && value >= min && value <= max,
    label + '应为 ' + min + ' 至 ' + max + ' 的整数',
  )
  return value
}
function checkAssignments(ref: string, id: number) {
  requireThat(
    !one('SELECT id FROM tasks WHERE ' + ref + "=? AND status IN ('已分派','已认定','进行中')", id),
    '仍有已分派的任务，请先调整关联任务',
    409,
  )
}
function revokeDriver(id: number) {
  run('DELETE FROM sessions WHERE userId IN(SELECT id FROM accounts WHERE driverId=?)', id)
}
export function setDriverActive(id: number, active: number) {
  requireThat(active === 1 || active === 0, '账号状态无效')
  requireThat(one('SELECT id FROM drivers WHERE id=?', id), '司机不存在', 404)
  if (!active) {
    checkAssignments('driverId', id)
    revokeDriver(id)
  }
  run('UPDATE drivers SET active=? WHERE id=?', active, id)
}
export function saveResource(table: Resource, id: number, b: Body | null, fitted?: RoadPlan) {
  if (id) requireThat(one('SELECT id FROM ' + table + ' WHERE id=?', id), '资料不存在', 404)
  const ref = resources[table]
  if (!b) {
    requireThat(!one('SELECT id FROM tasks WHERE ' + ref + '=?', id), '已有任务引用，请改用停用', 409)
    run('DELETE FROM ' + table + ' WHERE id=?', id)
    return
  }
  const vehicleState = table === 'buses' ? choice(b.vehicleState, vehicleStates, '车辆状态') : ''
  const active = table === 'buses' ? Number(vehicleState === vehicleStates[0]) : b.active === 0 ? 0 : 1
  if (id) {
    const executing = one('SELECT id FROM tasks WHERE ' + ref + "=? AND status='进行中'", id)
    if (executing && table === 'drivers') requireThat(b.duty === duties[1], '司机正在执行任务', 409)
    if (executing && table === 'buses') requireThat(vehicleState === vehicleStates[1], '车辆正在运行', 409)
    if (!active || (table === 'drivers' && b.duty === duties[2])) checkAssignments(ref, id)
  }
  const name = str(b.name, '名称', 36)
  const code = str(b.code, '编号', 12)
  const prefix = prefixes[table]
  requireThat(
    new RegExp('^' + prefix + '-[0-9]{3}$').test(code) && code === b.code && !code.endsWith('000'),
    '编号格式应为 ' + prefix + '-001 至 ' + prefix + '-999',
  )
  const values: Record<string, string | number> = { name, active, code, notes: optional(b.notes, '备注') }
  if (table === 'routes') {
    const pts = validatePoints(b.points)
    const points = pts.map((p, i) => {
      if (i) requireThat(meters(pts[i - 1], p) > 1, '相邻路线点太近')
      return { lat: p.lat, lng: p.lng, name: p.name ? str(p.name, '站名', 30) : '' }
    })
    requireThat(points[0].name && points.at(-1)?.name, '请填写起点和终点站名')
    const road = fitted ?? planLocal(points)
    requireThat(road, '未能生成驾车路线，请检查点位是否靠近可通行道路', 422)
    values.road = JSON.stringify(road)
    values.points = JSON.stringify(points)
    values.direction = choice(b.direction, directions, '班次方向')
    values.duration = numberIn(b.duration, 1, 1440, '预计耗时')
    values.threshold = numberIn(b.threshold, 1, 10000, '偏离阈值')
  } else {
    if (table === 'drivers') {
      values.phone = str(b.phone, '手机号', 11)
      requireThat(/^1[3-9]\d{9}$/.test(values.phone), '请填写 11 位手机号')
      values.license = str(b.license, '驾驶证号', 18)
      requireThat(/^\d{17}[0-9X]$/.test(values.license), '驾驶证号须为 18 位，末位可为 X')
      values.licenseType = choice(b.licenseType, licenses, '准驾车型')
      values.expiresOn = str(b.expiresOn, '证件有效期', 10)
      const expiry = Date.parse(values.expiresOn + 'T00:00:00Z')
      requireThat(
        Number.isFinite(expiry) && new Date(expiry).toISOString().slice(0, 10) === values.expiresOn,
        '证件有效期无效',
      )
      values.duty = choice(b.duty, duties, '执勤状态')
      values.emergency = optional(b.emergency, '紧急联系人', 36)
      values.emergencyPhone = optional(b.emergencyPhone, '紧急电话', 20)
      requireThat(
        !values.emergencyPhone || /^\+?[\d -]{6,20}$/.test(values.emergencyPhone),
        '紧急电话格式有误',
      )
    } else {
      requireThat(Number.isInteger(b.seats) && b.seats > 0 && b.seats <= 100, '座位数应为 1 至 100')
      values.seats = b.seats
      values.vehicleModel = str(b.vehicleModel, '车辆型号', 64)
      values.terminal = optional(b.terminal, 'GPS 终端号', 48)
      values.vehicleState = vehicleState
      if (!id) values.token = token()
    }
  }
  const cols = Object.keys(values)
  if (id)
    run(
      'UPDATE ' + table + ' SET ' + cols.map((k) => k + '=?').join(',') + ' WHERE id=?',
      ...Object.values(values),
      id,
    )
  else
    id = Number(
      run(
        'INSERT INTO ' + table + ' (' + cols.join(',') + ') VALUES (' + cols.map(() => '?').join(',') + ')',
        ...Object.values(values),
      ).lastInsertRowid,
    )
  if (table === 'drivers') {
    if (!one('SELECT id FROM accounts WHERE driverId=?', id)) {
      const username = str(b.username, '登录用户名', 32)
      const password = str(b.password, '初始密码', 100)
      requireThat(password.length >= 6, '密码至少 6 位')
      run(
        "INSERT INTO accounts(username,secret,role,driverId) VALUES(?,?,'driver',?)",
        username,
        hash(password),
        id,
      )
    }
    if (!active) revokeDriver(id)
  }
  return id
}
export function schedule(id: number, b: Body, user: Profile, dispatch: boolean) {
  const old = id ? getTask(id, user) : null
  requireThat(!old || old.status === '草稿' || old.status === '已分派', '已认定或已结束的任务不可修改', 409)
  const { driverId, busId, routeId, start, end } = b
  requireThat(
    [driverId, busId, routeId, start, end].every(Number.isSafeInteger) &&
      start > 0 &&
      end > start &&
      end < 8640000000000000,
    '请检查司机、车辆、路线及起止时间',
  )
  for (const table of Object.keys(resources) as Resource[]) {
    requireThat(
      one('SELECT id FROM ' + table + ' WHERE id=? AND active=1', b[resources[table]]),
      '司机、车辆或路线不可用',
      409,
    )
  }
  const driver = one('SELECT duty,expiresOn FROM drivers WHERE id=?', driverId)
  requireThat(driver.duty !== duties[2], '司机休假中，无法安排任务', 409)
  requireThat(!driver.expiresOn || driver.expiresOn >= day(end - 1), '驾驶证在该时段已过期', 409)
  const name = str(b.name, '任务名称', 64)
  const notes = optional(b.notes, '任务备注', 500)
  const code = old?.code.startsWith(taskPrefix(start)) ? old.code : newTaskCode(start)
  const selectedLine = getLine(routeId)
  requireThat(selectedLine.road, '所选路线还未完成沿路规划，请先在路线管理中保存', 409)
  const line = JSON.stringify(selectedLine)
  const assign = dispatch || old?.status === '已分派'
  if (assign) {
    const conflict = one(
      `SELECT * FROM tasks WHERE id<>? AND (driverId=? OR busId=?) AND status IN ('已分派','已认定','进行中') AND start<? AND end>?`,
      id,
      driverId,
      busId,
      end,
      start,
    )
    if (conflict)
      requireThat(
        false,
        (conflict.driverId === driverId ? '司机' : '车辆') +
          '与 ' +
          conflict.code +
          ' 时段冲突 ' +
          dateTime(conflict.start) +
          ' 至 ' +
          dateTime(conflict.end),
        409,
      )
  }
  const status = assign ? '已分派' : '草稿'
  const values = [
    code,
    name,
    notes,
    driverId,
    busId,
    routeId,
    line,
    start,
    end,
    status,
    assign ? Date.now() : null,
  ]
  if (old)
    run(
      'UPDATE tasks SET code=?,name=?,notes=?,driverId=?,busId=?,routeId=?,line=?,start=?,end=?,status=?,assigned=? WHERE id=? AND status=?',
      ...values,
      id,
      old.status,
    )
  else
    id = Number(
      run(
        'INSERT INTO tasks(code,name,notes,driverId,busId,routeId,line,start,end,status,assigned) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        ...values,
      ).lastInsertRowid,
    )
  const action =
    old?.status === '已分派'
      ? '调整分派（原司机 ' + old.driver + '，' + old.bus + '）'
      : assign
        ? '分派任务'
        : old
          ? '修改计划'
          : '创建计划'
  event(id, user.name, action + ' · ' + getLine(routeId).name)
  return id
}
function transition(t: Task, from: string, to: string) {
  requireThat(
    t.status === from && run('UPDATE tasks SET status=? WHERE id=? AND status=?', to, t.id, from).changes,
    '状态已更新，请刷新后重试',
    409,
  )
}
export function operate(t: Task, action: string, b: Body, user: Profile) {
  const now = Date.now()
  if (action === 'cancel') {
    requireThat(user.role === 'admin', '需要管理员权限', 403)
    requireThat(['草稿', '已分派'].includes(t.status), '该任务无法取消', 409)
    transition(t, t.status, '已取消')
    event(t.id, user.name, '取消任务 · ' + str(b.reason, '取消原因'))
    return
  }
  requireThat(user.role === 'driver', '需要司机身份', 403)
  if (action === 'claim') {
    requireThat(
      typeof b.code === 'string' && one('SELECT id FROM buses WHERE token=? AND id=?', b.code, t.busId),
      '车辆与任务不匹配',
      409,
    )
    requireThat(t.assigned === b.assigned, '分派已调整，请重新扫码', 409)
    transition(t, '已分派', '已认定')
    event(t.id, user.name, '扫码认定 · ' + t.bus)
  } else if (action === 'start') {
    requireThat(
      !one("SELECT id FROM tasks WHERE (driverId=? OR busId=?) AND status='进行中'", t.driverId, t.busId),
      '司机或车辆已有进行中的任务',
      409,
    )
    transition(t, '已认定', '进行中')
    run('UPDATE drivers SET duty=? WHERE id=?', duties[1], t.driverId)
    run('UPDATE buses SET vehicleState=? WHERE id=?', vehicleStates[1], t.busId)
    run('UPDATE tasks SET started=? WHERE id=?', now, t.id)
    event(t.id, user.name, '发车', now)
  } else if (action === 'finish') {
    requireThat(validInk(b.ink), '请在签名区手写完整签名')
    transition(t, '进行中', '已完成')
    run('UPDATE drivers SET duty=? WHERE id=?', duties[0], t.driverId)
    run('UPDATE buses SET vehicleState=? WHERE id=?', vehicleStates[0], t.busId)
    run('INSERT INTO signatures VALUES(?,?,?)', t.id, JSON.stringify(b.ink), now)
    run('UPDATE tasks SET finished=? WHERE id=?', now, t.id)
    run("UPDATE alerts SET ended=?,reason='任务结束' WHERE taskId=? AND ended IS NULL", now, t.id)
    event(t.id, user.name, '签名完成', now)
  } else requireThat(false, '操作不存在', 404)
}
export function handleAlert(id: number, body: Body, user: Profile) {
  requireThat(user.role === 'admin', '无权处置告警', 403)
  const alert = one('SELECT handledAt FROM alerts WHERE id=?', id)
  requireThat(alert, '告警不存在', 404)
  const note = optional(body.note, '处置备注', 500)
  if (alert.handledAt) {
    run('UPDATE alerts SET note=? WHERE id=?', note, id)
  } else {
    run('UPDATE alerts SET note=?,handledAt=?,handledBy=? WHERE id=?', note, Date.now(), user.name, id)
  }
}
export function match(user: Profile, code: string) {
  const bus = one('SELECT id FROM buses WHERE token=? AND active=1', str(code, '车码'))
  requireThat(bus, '二维码无效或车辆已停用', 404)
  return tasks("t.driverId=? AND t.busId=? AND t.status='已分派'", user.driverId, bus.id).reverse()
}
export function upload(t: Task, points: Fix[]) {
  requireThat(t.status === '进行中', '该任务未在运行中', 409)
  requireThat(Array.isArray(points) && points.length > 0 && points.length <= 500, '定位批次无效')
  const threshold = t.line.threshold ?? off
  const recovery = Math.min(back, threshold / 2)
  let accepted = 0
  for (const p of points.sort((a, b) => a?.time - b?.time)) {
    requireThat(
      coords(p) &&
        p.crs === 'WGS84' &&
        (p.source === 'gps' || (demo && p.source === 'demo')) &&
        Number.isSafeInteger(p.time) &&
        Number.isFinite(p.accuracy) &&
        p.accuracy >= 0,
      '定位数据格式错误',
    )
    const key = str(p.key, '采样标识')
    const previous = one('SELECT time,source FROM tracks WHERE taskId=? ORDER BY time DESC LIMIT 1', t.id)
    if (
      p.accuracy > 50 ||
      p.time < t.started! ||
      p.time > Date.now() + 10000 ||
      p.time < Date.now() - 3600000 ||
      (previous && p.time <= previous.time)
    )
      continue
    const { distance } = nearest(p, roadPath(t.line))
    if (
      !run(
        'INSERT OR IGNORE INTO tracks(taskId,time,key,lat,lng,crs,accuracy,source,distance) VALUES(?,?,?,?,?,?,?,?,?)',
        t.id,
        p.time,
        key,
        p.lat,
        p.lng,
        p.crs,
        p.accuracy,
        p.source,
        distance,
      ).changes
    )
      continue
    accepted++
    const gap = previous && (p.time - previous.time > 30000 || previous.source !== p.source)
    const counts = one('SELECT offCount,backCount FROM tasks WHERE id=?', t.id)
    const out = distance > threshold ? (gap ? 1 : counts.offCount + 1) : 0
    const inside = distance <= recovery ? (gap ? 1 : counts.backCount + 1) : 0
    run('UPDATE tasks SET offCount=?,backCount=? WHERE id=?', out, inside, t.id)
    const active = one('SELECT id FROM alerts WHERE taskId=? AND ended IS NULL', t.id)
    if (active) {
      run('UPDATE alerts SET peak=MAX(peak,?) WHERE id=?', distance, active.id)
      if (inside >= samples) {
        run("UPDATE alerts SET ended=?,reason='已恢复' WHERE id=?", p.time, active.id)
        event(t.id, '系统', '已回到计划路线', p.time)
      }
    } else if (out >= samples) {
      const peak = one(
        'SELECT MAX(distance) peak FROM (SELECT distance FROM tracks WHERE taskId=? ORDER BY time DESC LIMIT ?)',
        t.id,
        samples,
      ).peak
      const first = one(
        'SELECT distance FROM tracks WHERE taskId=? ORDER BY time DESC LIMIT 1 OFFSET ?',
        t.id,
        samples - 1,
      )
      run(
        'INSERT INTO alerts(taskId,started,peak,threshold,first) VALUES(?,?,?,?,?)',
        t.id,
        p.time,
        peak,
        threshold,
        first?.distance ?? distance,
      )
      event(t.id, '系统', '偏离路线 · ' + distance + ' 米', p.time)
    }
  }
  return accepted
}
