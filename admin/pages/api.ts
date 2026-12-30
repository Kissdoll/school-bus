import type { AxiosAdapter } from 'axios'
import QRCode from 'qrcode'
import { day, midnight, clock, states, type Profile } from '../../shared/model'
import { seed } from '../../server/seed'
import { Problem, off, back, samples, requireThat } from '../../server/config'
import { planLocal, validatePoints } from '../../server/routing'
import { queryMyTasks } from '../../server/agent'
import {
  profileSQL,
  activeSQL,
  one,
  all,
  correct,
  detail,
  tasks,
  transaction,
  unpackLine,
  getTask,
} from '../../server/store'
import {
  handleAlert,
  match,
  operate,
  upload,
  saveResource,
  setDriverActive,
  schedule,
} from '../../server/service'
import { withDemo } from './platform'
import { phone, key } from '../src/store'

// No credentials or server sessions: the selected profile scopes a local sample dataset.
function profile(name: string) {
  return one<Profile>(profileSQL + ' WHERE a.username=? AND ' + activeSQL, name)
}
function query(user: Profile, q: string) {
  const start = midnight(day())
  const monday = start - ((new Date(start + 28800000).getUTCDay() + 6) % 7) * 86400000
  const from = /本周|这周/.test(q)
    ? monday
    : start + (/明天/.test(q) ? 1 : /昨天/.test(q) ? -1 : 0) * 86400000
  const to = from + (/本周|这周/.test(q) ? 6 : 0) * 86400000
  const status = /还有|未完成/.test(q)
    ? '未完成'
    : states.slice(1).find((s) => q.includes(s.replace(/^已/, '')))
  const filters = { from: day(from), to: day(to), ...(status ? { status } : {}) }
  const { total, rows } = queryMyTasks(user, filters)
  const first = rows[0]
  return {
    answer:
      '本地示例 · ' +
      filters.from +
      (from === to ? '' : ' 至 ' + filters.to) +
      ' 共 ' +
      total +
      ' 趟' +
      (status || '') +
      '任务。' +
      (first ? '首班计划 ' + clock(first.start) + ' 发车。' : ''),
    tasks: rows,
    filters,
  }
}
function dispatch(method: string, path: string, body: any, after: number) {
  if (path === '/health') return { demo: true, off, back, samples }
  if (path === '/logout') {
    sessionStorage.setItem(key + ':logout', '1')
    return { ok: true }
  }
  if (path === '/login') {
    const user = profile(body.username)
    requireThat(
      user && correct(body.password, one('SELECT secret FROM accounts WHERE id=?', user.id).secret),
      '演示账号或密码错误',
      401,
    )
    sessionStorage.removeItem(key + ':logout')
    return { user, token: user.username }
  }
  const user = profile(localStorage.getItem(key) || '')
  requireThat(user && user.role === (phone ? 'driver' : 'admin'), '请选择演示账号', 401)
  const [, kind, num, action] = path.split('/')
  const id = Number(num) || 0
  switch (kind) {
    case 'me':
      return user
    case 'catalog':
      return {
        drivers: all('SELECT d.*,a.username FROM drivers d JOIN accounts a ON a.driverId=d.id ORDER BY d.id'),
        buses: all(
          'SELECT id,name,code,seats,active,vehicleModel,terminal,vehicleState,notes FROM buses ORDER BY id',
        ),
        routes: all('SELECT * FROM routes ORDER BY id').map(unpackLine),
      }
    case 'tasks': {
      if (method === 'get') {
        if (id) return detail(getTask(id, user), after)
        return phone ? tasks("t.driverId=? AND t.status!='草稿'", user.driverId) : tasks()
      }
      if (action) {
        const task = getTask(id, user)
        if (action === 'points') return { accepted: upload(task, body.points) }
        operate(task, action, body, user)
        return getTask(id, user)
      }
      return { id: schedule(id, body, user, body.dispatch === true) }
    }
    case 'alerts':
      if (!id) return all('SELECT * FROM alerts ORDER BY started DESC,id DESC')
      handleAlert(id, body, user)
      return one('SELECT * FROM alerts WHERE id=?', id)
    case 'drivers':
    case 'buses':
    case 'routes': {
      if (action === 'active') {
        setDriverActive(id, body.active)
        return { ok: true }
      }
      if (action === 'qr') {
        const code = one('SELECT token FROM buses WHERE id=?', id).token
        return QRCode.toDataURL(code, { width: 420, margin: 3 }).then((image) => ({ image, code }))
      }
      if (num === 'plan') {
        const plan = planLocal(validatePoints(body.points))
        requireThat(plan, '演示版支持武汉示例区域的本地道路，请调整站点。')
        return plan
      }
      return { id: saveResource(kind, id, method === 'delete' ? null : body) }
    }
    case 'scan': {
      if (body.code !== 'demo-bus') return match(user, body.code)
      const list = tasks("t.driverId=? AND t.status='已分派'", user.driverId).reverse()
      const task =
        list.find((t) => t.id === body.taskId) || list.find((t) => day(t.start) === day()) || list[0]
      requireThat(task, '暂无待认定的示例班次')
      const demoCode = one('SELECT token FROM buses WHERE id=?', task.busId).token
      return { demoCode, matches: match(user, demoCode) }
    }
    case 'ask':
      return query(user, body.question)
    default:
      throw new Problem('演示版暂不支持此操作')
  }
}

export const adapter: AxiosAdapter = async (config) => {
  const method = config.method || 'get'
  const url = config.url || '/'
  try {
    const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
    const write = method !== 'get' && !['/login', '/logout', '/scan', '/ask', '/routes/plan'].includes(url)
    const perform = () => dispatch(method, url, body, Number(config.params?.after) || 0)
    const data = await withDemo(seed, write, () => (write ? transaction(perform) : perform()))
    return { data, status: 200, statusText: 'OK', headers: {}, config }
  } catch (err) {
    const message =
      err instanceof Problem
        ? err.message
        : String(err).includes('UNIQUE')
          ? '资料编号或名称已存在'
          : '本地演示数据处理失败，请刷新后重试'
    if (!(err instanceof Problem)) console.error(err)
    throw { config, response: { status: err instanceof Problem ? err.status : 500, data: { message } } }
  }
}
