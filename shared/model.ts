export type Point = { lat: number; lng: number; name?: string }
export type Fix = Point & {
  time: number
  accuracy: number
  source: 'gps' | 'demo'
  key: string
  crs: 'WGS84'
}
export type Track = Fix & { id: number; distance: number; taskId: number }
export type Alert = {
  id: number
  taskId: number
  started: number
  ended: number | null
  peak: number
  first: number | null
  threshold: number
  handledBy: string
  handledAt: number | null
  note: string
  reason: string
}
export type Profile = {
  id: number
  role: 'admin' | 'driver'
  name: string
  username: string
  driverId: number | null
}
export const prefixes = { drivers: 'DRV', buses: 'BUS', routes: 'RT' }
export const duties = ['空闲待命', '执行任务中', '休假中']
export const vehicleStates = ['可用待命', '运行中', '维修中', '已停用']
export const directions = ['早班接学', '晚班送学']
export const licenses = [
  'A1（大型客车）',
  'A2（重型牵引挂车）',
  'A3（城市公交车）',
  'B1（中型客车）',
  'B2（大型货车）',
  'C1（小型汽车）',
  'C2（小型自动挡汽车）',
]
export const resourceCode = (prefix: string, n: number) => prefix + '-' + String(n).padStart(3, '0')
export const taskPrefix = (start: number) => 'TSK-' + day(start).replaceAll('-', '') + '-'
export type Person = {
  license: string
  licenseType: string
  expiresOn: string
  duty: string
  emergency: string
  emergencyPhone: string
  notes: string
  id: number
  name: string
  phone: string
  code: string
  active: number
  username: string
}
export type Bus = {
  id: number
  name: string
  code: string
  seats: number
  active: number
  vehicleModel: string
  terminal: string
  vehicleState: string
  notes: string
}
export type RoadPlan = {
  path: Point[]
  stops: number[]
  meters: number
  source: 'osm' | 'osrm'
}
export type Line = {
  road?: RoadPlan | null
  id: number
  name: string
  points: Point[]
  active: number
  code: string
  direction: string
  threshold: number
  duration: number
  notes: string
}
export const states = ['草稿', '已分派', '已认定', '进行中', '已完成', '已取消'] as const
export type Status = (typeof states)[number]
export type Task = {
  code: string
  name: string
  notes: string
  phone: string
  signed: boolean
  id: number
  status: Status
  start: number
  end: number
  started: number | null
  finished: number | null
  driverId: number
  busId: number
  routeId: number
  line: Line
  driver: string
  bus: string
  assigned: number | null
  latest: Track | null
  alarm: Alert | null
  alerts: number
}
export type Ink = number[][][]
export type Detail = Task & {
  track: Track[]
  events: { time: number; actor: string; action: string }[]
  incidents: Alert[]
  signature: Ink | null
}
export type Answer = { answer: string; tasks: Task[]; filters?: Record<string, unknown> }
export const day = (t = Date.now()) => new Date(t + 28800000).toISOString().slice(0, 10)
export const dateTime = (t: number) => new Date(t + 28800000).toISOString().slice(0, 16).replace('T', ' ')
export const clock = (t: number) => dateTime(t).slice(11)
export const midnight = (d: string) => Date.parse(d + 'T00:00:00+08:00')
export const stops = (line: Line) => line.points.filter((p) => p.name)
export const validInk = (ink: Ink) =>
  Array.isArray(ink) &&
  ink.length <= 150 &&
  ink.every(
    (s) =>
      Array.isArray(s) &&
      s.every(
        (p) => Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
      ),
  ) &&
  ink.some((s) => s.length >= 4 && s.some(([x, y]) => Math.hypot(x - s[0][0], y - s[0][1]) > 0.045))
export function meters(a: Point, b: Point) {
  return 111195 * Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos((a.lat * Math.PI) / 180))
}
export function nearest(p: Point, path: Point[]) {
  let distance = Infinity,
    segment = 0
  const factor = Math.cos((p.lat * Math.PI) / 180)
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    const x = (a.lng - p.lng) * factor,
      y = a.lat - p.lat
    const dx = (b.lng - a.lng) * factor,
      dy = b.lat - a.lat
    const k = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
    const d = 111195 * Math.hypot(x + k * dx, y + k * dy)
    if (d < distance) {
      distance = d
      segment = i
    }
  }
  return { distance: Math.round(distance), segment }
}
export const roadPath = (line: Line) => line.road?.path ?? line.points
export const alertLevel = (alert: Alert) => (alert.peak >= 2 * alert.threshold ? '严重偏离' : '一般偏离')
export const alertStatus = (alert: Alert) => (alert.handledAt ? '已完结' : '未处理')
export function demoPath(line: Line) {
  const pts = roadPath(line)
  const path: Point[] = []
  const cumulative = [0]
  for (let i = 1; i < pts.length; i++) cumulative.push(cumulative[i - 1] + meters(pts[i - 1], pts[i]))
  const length = cumulative.at(-1)!
  let segment = 1
  for (let i = 0; i < 24; i++) {
    const distance = (i * length) / 24
    while (segment < pts.length - 1 && cumulative[segment] < distance) segment++
    const a = pts[segment - 1],
      b = pts[segment]
    const ratio =
      (distance - cumulative[segment - 1]) / Math.max(0.001, cumulative[segment] - cumulative[segment - 1])
    path.push({ lat: a.lat + (b.lat - a.lat) * ratio, lng: a.lng + (b.lng - a.lng) * ratio })
  }
  const mid = Math.floor(path.length / 2)
  const p = path[mid]
  const offset = Math.max(0.002, (1.6 * line.threshold) / 111195)
  const options = [
    { lat: p.lat + offset, lng: p.lng },
    { lat: p.lat - offset, lng: p.lng },
    { lat: p.lat, lng: p.lng + offset * 1.3 },
    { lat: p.lat, lng: p.lng - offset * 1.3 },
  ]
  options.sort((a, b) => nearest(b, pts).distance - nearest(a, pts).distance)
  path.splice(
    mid,
    0,
    ...Array.from({ length: 5 }, (_, i) => ({ lat: options[0].lat + i * 0.00005, lng: options[0].lng })),
  )
  return [...path, pts.at(-1)!]
}
