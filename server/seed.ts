import { db, run, one, transaction, hash, tasks, event } from './store.ts'
import { saveResource, schedule, upload } from './service.ts'
import {
  prefixes,
  licenses,
  directions,
  resourceCode,
  duties,
  vehicleStates,
  day,
  midnight,
  demoPath,
  roadPath,
  nearest,
  type Point,
  type Profile,
} from '../shared/model.ts'
import { demo } from './config.ts'
import { env } from './platform.ts'

const admin: Profile = { id: 1, name: '调度管理员', role: 'admin', username: 'admin', driverId: null }
export function seed() {
  if (!one('SELECT id FROM accounts')) transaction(populate)
}
function populate() {
  const pass = demo ? 'Bus@2027' : env.ADMIN_PASSWORD
  if (!pass || pass.length < 8) throw Error('请在 .env 中设置 ADMIN_PASSWORD，至少 8 位')
  run("INSERT INTO accounts(username,secret,role) VALUES('admin',?,'admin')", hash(pass))
  if (!demo) return
  const names = [
    '周明远',
    '林晓峰',
    '陈建国',
    '朱倩',
    '彭亮',
    '徐勇',
    '宋小平',
    '杜江',
    '许春梅',
    '何志勇',
    '马云帆',
    '叶晓东',
    '王芳',
    '郭庆辉',
    '徐向阳',
    '马莉',
  ]
  const models = [
    '宇通 ZK6729DX 专用校车',
    '金龙 XMQ6730ASD 专用校车',
    '中通 LCK6750D 校车',
    '安凯 HFF6700 校车',
  ]
  for (const [i, name] of names.entries()) {
    const seq = String(i + 1).padStart(3, '0')
    saveResource('drivers', 0, {
      name,
      code: resourceCode(prefixes.drivers, i + 1),
      license: '42010019800' + ((i % 9) + 1) + '15' + seq + 'X',
      licenseType: licenses[i % 5 === 3 ? 3 : 0],
      expiresOn: Number(day().slice(0, 4)) + 4 + (i % 5) + '-06-30',
      duty: i === 14 ? duties[2] : duties[0],
      active: i === 15 ? 0 : 1,
      emergency: ['杨雨', '周宁', '李欣', '孙杰'][i % 4],
      emergencyPhone: '13900000' + seq,
      notes: '校车驾驶经验 ' + (4 + (i % 8)) + ' 年',
      phone: '13800000' + seq,
      username: 'driver' + (i + 1),
      password: pass,
    })
    saveResource('buses', 0, {
      name: ['鄂A·X1028', '鄂A·X6036', '鄂A·X2871'][i] ?? '鄂A·X5' + seq,
      code: resourceCode(prefixes.buses, i + 1),
      seats: [38, 42, 36, 32][i % 4],
      vehicleModel: models[i % 4],
      terminal: 'GPS-' + day().slice(0, 4) + '-' + seq,
      vehicleState: i === 15 ? vehicleStates[3] : i === 14 ? vehicleStates[2] : vehicleStates[0],
      notes: ['东校区主力校车', '西校区通勤车', '南校区接送车', '机动备用车'][i % 4],
    })
  }
  const lines = [
    [
      '东湖晨光线',
      [
        [30.5465, 114.351, '东湖小区'],
        [30.5459, 114.354],
        [30.545, 114.358, '图书馆路口'],
        [30.542, 114.3574],
        [30.5405, 114.362, '学校东门'],
      ],
    ],
    [
      '珞珈学府线',
      [
        [30.531, 114.349, '珞珈广场'],
        [30.535, 114.351],
        [30.536, 114.356, '樱花路'],
        [30.54, 114.356],
        [30.5405, 114.362, '学校东门'],
      ],
    ],
    [
      '湖滨日落线',
      [
        [30.5405, 114.362, '学校东门'],
        [30.543, 114.367],
        [30.545, 114.368, '凌波门'],
        [30.542, 114.374, '湖滨社区'],
      ],
    ],
  ] as const
  const plans: { name: string; points: Point[]; direction: string }[] = lines.map(([name, points]) => ({
    name,
    points: points.map(([lat, lng, name]) => ({ lat, lng, name })),
    direction: directions[0],
  }))
  plans[2].points.reverse()
  for (const [i, origin] of [
    '光谷广场',
    '水果湖社区',
    '广埠屯',
    '卓刀泉',
    '街道口',
    '岳家嘴',
    '洪山广场',
  ].entries()) {
    const lat = 30.519 + i * 0.006
    const lng = 114.391 - i * 0.009
    plans.push({
      name: origin + '接学线',
      direction: directions[0],
      points: [
        { lat, lng, name: origin + '站' },
        { lat: lat + 0.002, lng: lng + 0.001, name: undefined },
        { lat: (lat + 30.5405) / 2, lng: (lng + 114.362) / 2, name: '文苑路口' },
        { lat: 30.539, lng: 114.364, name: undefined },
        { lat: 30.5405, lng: 114.362, name: '学校东门' },
      ],
    })
  }
  for (const [i, plan] of plans.entries()) {
    saveResource('routes', 0, {
      ...plan,
      code: resourceCode(prefixes.routes, i + 1),
      threshold: [80, 120, 200][i % 3],
      duration: 30 + (i % 4) * 5,
      notes: plan.name + ' · 工作日常规接送',
    })
  }
  for (const [i, p] of plans.slice(0, 6).entries()) {
    saveResource('routes', 0, {
      name: p.name.replace('接学', '') + '返程',
      code: resourceCode(prefixes.routes, 11 + i),
      direction: directions[1],
      threshold: 200,
      duration: 35,
      active: i === 5 ? 0 : 1,
      points: p.points.slice().reverse(),
      notes: '放学后按站点顺序送达',
    })
  }
  const today = midnight(day())
  for (let d = -6; d <= 1; d++) {
    for (let i = 1; i <= 8; i++) {
      const start = today + d * 86400000 + (7 * 60 + i * 15) * 60000
      const id = schedule(
        0,
        {
          name: day(start).slice(5) + ' ' + plans[i - 1].name + '接送任务',
          start,
          end: start + 2400000,
          busId: i,
          driverId: i,
          routeId: i,
        },
        admin,
        true,
      )
      run('UPDATE tasks SET assigned=? WHERE id=?', start - 3600000, id)
      run('UPDATE events SET time=? WHERE taskId=?', start - 3600000, id)
      if (d < 0) {
        run("UPDATE tasks SET status='已完成',started=?,finished=? WHERE id=?", start, start + 2100000, id)
        const t = tasks('t.id=?', id)[0]
        event(id, t.driver, '扫码认定', start - 120000)
        event(id, t.driver, '发车', start)
        const path = demoPath(t.line)
        const withAlarm =
          (i + d) % 3 === 0 &&
          path.filter((p) => nearest(p, roadPath(t.line)).distance > t.line.threshold).length >= 3
        const mid = Math.floor((path.length - 6) / 2)
        if (!withAlarm) path.splice(mid, 5)
        path.forEach((p, j) => {
          const time = start + j * 50000
          const dist = nearest(p, roadPath(t.line)).distance
          run(
            "INSERT INTO tracks(taskId,time,key,lat,lng,crs,accuracy,source,distance) VALUES(?,?,?,?,?,'WGS84',5,'demo',?)",
            id,
            time,
            String(j),
            p.lat,
            p.lng,
            dist,
          )
        })
        if (withAlarm) {
          const peak = Math.max(...path.map((p) => nearest(p, roadPath(t.line)).distance))
          run(
            "INSERT INTO alerts(taskId,started,ended,peak,reason,first,threshold,handledAt,handledBy,note) VALUES(?,?,?,?,'已恢复',?,?,?,?,?)",
            id,
            start + (mid + 2) * 50000,
            start + (mid + 7) * 50000,
            peak,
            nearest(path[mid], roadPath(t.line)).distance,
            t.line.threshold,
            (i + d) % 2 === 0 ? start + (mid + 8) * 50000 : null,
            (i + d) % 2 === 0 ? admin.name : '',
            (i + d) % 2 === 0 ? '已核实，车辆归队后继续执行任务。' : '',
          )
          event(id, '系统', '偏离路线', start + (mid + 2) * 50000)
          event(id, '系统', '已回到计划路线', start + (mid + 7) * 50000)
        }
        run(
          "INSERT INTO signatures VALUES(?, '[[[0.23,0.65],[0.4,0.22],[0.37,0.72],[0.5,0.4],[0.58,0.52],[0.8,0.48]]]',?)",
          id,
          start + 2100000,
        )
        event(id, t.driver, '签名完成（示例）', start + 2100000)
      } else if (d === 0 && i === 2) {
        run('UPDATE drivers SET duty=? WHERE id=?', duties[1], i)
        run('UPDATE buses SET vehicleState=? WHERE id=?', vehicleStates[1], i)
        const now = Date.now()
        run("UPDATE tasks SET status='进行中',started=?,assigned=? WHERE id=?", now - 60000, now - 90000, id)
        run('UPDATE events SET time=? WHERE taskId=?', now - 90000, id)
        event(id, names[i - 1], '扫码认定', now - 70000)
        event(id, names[i - 1], '发车', now - 60000)
        const t = tasks('t.id=?', id)[0]
        upload(
          t,
          demoPath(t.line)
            .slice(0, 8)
            .map((p, j) => ({
              ...p,
              time: now - 60000 + j * 5000,
              key: String(j),
              source: 'demo',
              crs: 'WGS84',
              accuracy: 5,
            })),
        )
      }
    }
  }
  for (let i = 1; i <= 5; i++) {
    const start = today + (16 * 60 + i * 10) * 60000
    const routeId = i + 10
    const id = schedule(
      0,
      {
        name: plans[i - 1].name + '晚班送学',
        notes: '请按站点清点人数',
        start,
        end: start + 2100000,
        busId: i,
        driverId: i,
        routeId,
      },
      admin,
      true,
    )
    if (i === 5) {
      run("UPDATE tasks SET status='已取消' WHERE id=?", id)
      event(id, admin.name, '取消任务 · 合并班次')
    }
    if (i === 4) {
      run("UPDATE tasks SET status='已认定' WHERE id=?", id)
      event(id, names[i - 1], '扫码认定')
    }
  }
  schedule(
    0,
    {
      name: '湖滨晚班补充接送',
      start: today + 61200000,
      end: today + 64200000,
      busId: 1,
      driverId: 1,
      routeId: 3,
    },
    admin,
    false,
  )
}
export function reset() {
  if (!demo || !db.location()?.endsWith('demo.sqlite')) throw Error('仅允许重置演示库')
  transaction(() => {
    for (const table of [
      'signatures',
      'alerts',
      'tracks',
      'events',
      'tasks',
      'sessions',
      'accounts',
      'drivers',
      'buses',
      'routes',
    ])
      db.exec('DELETE FROM ' + table)
    populate()
  })
}
