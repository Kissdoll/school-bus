import express, { type ErrorRequestHandler, type Request, type Response, type NextFunction } from 'express'
import cors from 'cors'
import QRCode from 'qrcode'
import { type Profile } from '../shared/model.ts'
import { demo, Problem, requireThat, str, off, back, samples } from './config.ts'
import { planDrive, validatePoints } from './routing.ts'
import { seed } from './seed.ts'
import {
  activeSQL,
  correct,
  profileSQL,
  one,
  all,
  run,
  transaction,
  token,
  getTask,
  detail,
  tasks,
  unpackLine,
} from './store.ts'
import {
  resources,
  type Resource,
  setDriverActive,
  saveResource,
  schedule,
  operate,
  match,
  upload,
  handleAlert,
} from './service.ts'
import { ask } from './agent.ts'

seed()
export const app = express()
const api = express.Router()
app.disable('x-powered-by')
app.use('/api', api)
api.use(cors({ origin: /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/ }), express.json({ limit: '1mb' }))
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
api.get('/health', (_, res) => res.json({ ok: true, demo, off, back, samples }))
api.post('/login', (req, res) => {
  const name = str(req.body?.username, '账号', 32)
  const pass = str(req.body.password, '密码', 100)
  const user = one<Profile>(profileSQL + ' WHERE a.username=? AND ' + activeSQL, name)
  requireThat(
    user && correct(pass, one('SELECT secret FROM accounts WHERE id=?', user.id).secret),
    '账号或密码有误，或账号已停用',
    401,
  )
  const key = token()
  run('DELETE FROM sessions WHERE expires<=?', Date.now())
  run('INSERT INTO sessions VALUES(?,?,?)', key, user.id, Date.now() + 43200000)
  res.json({ token: key, user })
})
api.use((req, res, next) => {
  const key = req.get('Authorization')?.replace(/^Bearer /, '') || ''
  const user = one<Profile>(
    profileSQL + ' JOIN sessions s ON s.userId=a.id WHERE s.token=? AND s.expires>? AND ' + activeSQL,
    key,
    Date.now(),
  )
  requireThat(user, '请重新登录', 401)
  res.locals = { user, key }
  next()
})
const role = (role: string) => (_req: Request, res: Response, next: NextFunction) => {
  requireThat(res.locals.user.role === role, '权限不足', 403)
  next()
}
const admin = role('admin'),
  driver = role('driver')
api.get('/me', (_, res) => res.json(res.locals.user))
api.post('/logout', (_, res) => {
  run('DELETE FROM sessions WHERE token=?', res.locals.key)
  res.json({ ok: true })
})
api.get('/catalog', admin, (_, res) =>
  res.json({
    drivers: all('SELECT d.*,a.username FROM drivers d JOIN accounts a ON a.driverId=d.id ORDER BY d.id'),
    buses: all(
      'SELECT id,name,code,seats,active,vehicleModel,terminal,vehicleState,notes FROM buses ORDER BY id',
    ),
    routes: all('SELECT * FROM routes ORDER BY id').map(unpackLine),
  }),
)
function id(v: unknown) {
  const n = Number(v)
  requireThat(Number.isSafeInteger(n) && n > 0, '编号无效')
  return n
}
api.put('/drivers/:id/active', admin, (req, res) => {
  transaction(() => setDriverActive(id(req.params.id), req.body.active))
  res.json({ ok: true })
})
api.get('/buses/:id/qr', admin, async (req, res) => {
  const bus = one('SELECT token FROM buses WHERE id=?', id(req.params.id))
  requireThat(bus, '车辆不存在', 404)
  res.json({ image: await QRCode.toDataURL(bus.token, { width: 420, margin: 3 }), code: bus.token })
})
api.post('/routes/plan', admin, async (req, res) =>
  res.json(await planDrive(validatePoints(req.body.points))),
)
for (const key of Object.keys(resources) as Resource[]) {
  api.post('/' + key, admin, async (req, res) => {
    const plan = key === 'routes' ? await planDrive(validatePoints(req.body.points)) : undefined
    res.json({ id: transaction(() => saveResource(key, 0, req.body, plan)) })
  })
  api.put('/' + key + '/:id', admin, async (req, res) => {
    const plan = key === 'routes' ? await planDrive(validatePoints(req.body.points)) : undefined
    res.json({ id: transaction(() => saveResource(key, id(req.params.id), req.body, plan)) })
  })
  api.delete('/' + key + '/:id', admin, (req, res) => {
    transaction(() => saveResource(key, id(req.params.id), null))
    res.json({ ok: true })
  })
}
api.get('/tasks', (_, res) => {
  const user = res.locals.user
  res.json(user.role === 'admin' ? tasks() : tasks("t.driverId=? AND t.status<>'草稿'", user.driverId))
})
api.get('/tasks/:id', (req, res) =>
  res.json(detail(getTask(id(req.params.id), res.locals.user), Number(req.query.after) || 0)),
)
api.get('/alerts', admin, (_, res) => res.json(all('SELECT * FROM alerts ORDER BY started DESC,id DESC')))
api.put('/alerts/:id', admin, (req, res) => {
  const alertId = id(req.params.id)
  transaction(() => handleAlert(alertId, req.body, res.locals.user))
  res.json(one('SELECT * FROM alerts WHERE id=?', alertId))
})
api.post('/tasks', admin, (req, res) => {
  const value = transaction(() => schedule(0, req.body, res.locals.user, req.body.dispatch === true))
  res.json({ id: value })
})
api.put('/tasks/:id', admin, (req, res) => {
  const value = transaction(() =>
    schedule(id(req.params.id), req.body, res.locals.user, req.body.dispatch === true),
  )
  res.json({ id: value })
})
api.post('/scan', driver, (req, res) => res.json(match(res.locals.user, req.body.code)))
api.post('/tasks/:id/points', driver, (req, res) => {
  const accepted = transaction(() => upload(getTask(id(req.params.id), res.locals.user), req.body.points))
  res.json({ accepted })
})
api.post('/tasks/:id/:action', (req, res) => {
  const user = res.locals.user
  const value = transaction(() => {
    const task = getTask(id(req.params.id), user)
    operate(task, req.params.action, req.body, user)
    return getTask(task.id, user)
  })
  res.json(value)
})
api.post('/ask', driver, async (req, res) => res.json(await ask(res.locals.user, req.body.question)))
api.use((_, res) => {
  res.status(404).json({ message: '接口不存在' })
})
const errors: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof Problem) res.status(err.status).json({ message: err.message })
  else if (err instanceof SyntaxError || err instanceof TypeError)
    res.status(400).json({ message: '请求格式有误' })
  else if (err.errcode === 2067) res.status(409).json({ message: '名称、账号、编号、驾驶证或终端号已存在' })
  else if (err.status === 413) res.status(413).json({ message: '数据过大，请简化后重试' })
  else {
    console.error(err.message)
    res.status(500).json({ message: '服务异常，请稍后重试' })
  }
}
app.use(errors)
app.use(express.static('admin/dist'))
app.get('/driver', (_, res) => res.sendFile('admin/dist/index.html', { root: process.cwd() }))
