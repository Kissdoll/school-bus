import { readFileSync } from 'node:fs'
import { meters, nearest, type Point, type RoadPlan } from '../shared/model.ts'
import { Problem, requireThat } from './config.ts'

type Roads = { area: number[]; nodes: [number, number][]; links: number[][] }
type Edge = { to: number; cost: number }
const data: Roads = JSON.parse(readFileSync(new URL('./wuhan-roads.json', import.meta.url), 'utf8'))
const vertices = data.nodes.map(([lat, lng]) => ({ lat, lng }))
const graph: Edge[][] = vertices.map(() => [])
for (const [direction, weight, ...way] of data.links) {
  for (let i = 1; i < way.length; i++) {
    const from = way[i - 1],
      to = way[i],
      cost = meters(vertices[from], vertices[to]) * weight
    if (direction >= 0) graph[from].push({ to, cost })
    if (direction <= 0) graph[to].push({ to: from, cost })
  }
}
const [south, west, north, east] = data.area
const cache = new Map<string, RoadPlan>()
const keyFor = (points: Point[]) => points.map((p) => p.lat + ',' + p.lng).join(';')
function remember(key: string, plan: RoadPlan) {
  if (cache.size >= 192) cache.delete(cache.keys().next().value!)
  cache.set(key, plan)
  return plan
}
function snap(point: Point) {
  let id = -1,
    closest = 450
  for (let i = 0; i < vertices.length; i++) {
    if (!graph[i].length) continue
    const diff = meters(point, vertices[i])
    if (diff < closest) {
      id = i
      closest = diff
    }
  }
  return id
}
function pathBetween(start: number, end: number) {
  const costs = new Float64Array(graph.length).fill(Infinity)
  const parents = new Int32Array(graph.length).fill(-1)
  type Candidate = { id: number; cost: number; priority: number }
  const queue: Candidate[] = [{ id: start, cost: 0, priority: 0 }]
  costs[start] = 0
  while (queue.length) {
    const current = queue.pop()!
    if (current.cost !== costs[current.id]) continue
    if (current.id === end) {
      const path = []
      for (let at = end; at !== -1; at = parents[at]) path.push(vertices[at])
      return path.reverse()
    }
    for (const edge of graph[current.id]) {
      const cost = current.cost + edge.cost
      if (cost >= costs[edge.to]) continue
      costs[edge.to] = cost
      parents[edge.to] = current.id
      const priority = cost + meters(vertices[edge.to], vertices[end])
      let low = 0,
        high = queue.length
      while (low < high) {
        const mid = (low + high) >> 1
        if (queue[mid].priority > priority) low = mid + 1
        else high = mid
      }
      queue.splice(low, 0, { id: edge.to, cost, priority })
    }
  }
  return null
}
export function validatePoints(value: unknown): Point[] {
  requireThat(
    Array.isArray(value) &&
      value.length >= 2 &&
      value.length <= 500 &&
      value.every(
        (p) =>
          p &&
          Number.isFinite(p.lat) &&
          Number.isFinite(p.lng) &&
          Math.abs(p.lat) <= 90 &&
          Math.abs(p.lng) <= 180,
      ),
    '请选择 2 至 500 个有效站点或途经点',
  )
  return value
}
export function planLocal(points: Point[]): RoadPlan | null {
  const key = keyFor(points)
  if (cache.has(key)) return cache.get(key)!
  if (!points.every((p) => p.lat >= south && p.lat <= north && p.lng >= west && p.lng <= east)) return null
  const ids = points.map(snap)
  if (ids.some((id) => id < 0)) return null
  const path = [vertices[ids[0]]],
    stops = [0]
  let length = 0
  for (let i = 1; i < ids.length; i++) {
    const leg = pathBetween(ids[i - 1], ids[i])
    if (!leg) return null
    for (let j = 1; j < leg.length; j++) {
      length += meters(leg[j - 1], leg[j])
      path.push(leg[j])
    }
    stops.push(path.length - 1)
  }
  return path.length >= 2 ? remember(key, { path, stops, meters: Math.round(length), source: 'osm' }) : null
}
export async function planDrive(points: Point[]): Promise<RoadPlan> {
  const local = planLocal(points)
  if (local) return local
  const base = process.env.ROUTER_URL?.replace(/\/$/, '') || 'https://routing.openstreetmap.de/routed-car'
  requireThat(points.length <= 60, '在线道路规划最多支持 60 个站点和途经点')
  try {
    const coords = points.map((p) => p.lng.toFixed(6) + ',' + p.lat.toFixed(6)).join(';')
    const response = await fetch(
      base + '/route/v1/driving/' + coords + '?overview=full&geometries=geojson&steps=false',
      {
        headers: { 'User-Agent': 'Xiaotu-Fleet/1.0' },
        signal: AbortSignal.timeout(8000),
      },
    )
    if (!response.ok) throw new Error('router')
    const result = await response.json()
    const route = result.routes?.[0]
    requireThat(
      route && result.waypoints?.every((p: { distance: number }) => p.distance <= 450),
      '有途经点距离可通行道路过远，请调整点位',
      422,
    )
    const path: Point[] = route.geometry.coordinates.map(([lng, lat]: number[]) => ({ lng, lat }))
    requireThat(path.length >= 2 && path.length <= 12000, '规划线路过长，请分段设置', 422)
    const stops = [0]
    for (const pin of result.waypoints.slice(1, -1)) {
      const index = stops.at(-1)!
      stops.push(
        path.length - index > 1
          ? index + nearest({ lat: pin.location[1], lng: pin.location[0] }, path.slice(index)).segment
          : index,
      )
    }
    stops.push(path.length - 1)
    return remember(keyFor(points), { path, stops, meters: Math.round(route.distance), source: 'osrm' })
  } catch (e) {
    if (e instanceof Problem) throw e
    throw new Problem('在线驾车规划暂不可用，请检查网络或将点位移到道路附近后重试', 503)
  }
}
