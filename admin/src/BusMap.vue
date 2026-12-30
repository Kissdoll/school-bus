<script setup lang="ts">
import L from 'leaflet'
import { ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { nearest } from '../../shared/model'
import type { Point, Task, Track, RoadPlan } from '../../shared/model'
const props = defineProps<{
  points?: Point[]
  road?: RoadPlan | null
  track?: Track[]
  tasks?: Task[]
  edit?: boolean
  follow?: boolean
}>()
const emit = defineEmits<{ pick: [p: Point]; select: [id: number] }>()
const el = ref<HTMLElement>(),
  offline = ref(false)
let map: L.Map,
  layer: L.LayerGroup,
  observer: ResizeObserver,
  last = ''
let pendingFit = false
const pos = (p: Point): L.LatLngTuple => [p.lat, p.lng]
const marker = (p: Point, html: string, cls: string, size: number) =>
  L.marker(pos(p), { icon: L.divIcon({ className: 'pin ' + cls, html, iconSize: [size, size] }) }).addTo(
    layer,
  )
const escape = (s: string) => {
  const node = document.createElement('span')
  node.textContent = s
  return node
}
// Fill in road bends between exact simulation samples. GPS fixes and deviations stay raw.
function trail(track: Track[], road?: RoadPlan | null) {
  if (!road || track.length < 2 || track.some((p) => p.source !== 'demo')) return track
  const result: Point[] = []
  let previous = 0
  for (const fix of track) {
    const match = nearest(fix, road.path)
    const current = match.distance <= 2 ? match.segment : 0
    if (previous && current > previous) result.push(...road.path.slice(previous, current))
    result.push(fix)
    previous = current
  }
  return result
}
function draw() {
  if (!map) return
  layer.clearLayers()
  const bounds: L.LatLngTuple[] = []
  const render = (pts: Point[], track: Track[], road?: RoadPlan | null, t?: Task) => {
    const coords = road?.path.map(pos) ?? []
    bounds.push(...(coords.length ? coords : pts.map(pos)))
    if (coords.length > 1) {
      L.polyline(coords, { interactive: false, weight: 10, color: '#ffffff', opacity: 0.96 }).addTo(layer)
      const route = L.polyline(coords, { weight: 5, color: '#078267', className: 'driving-route' }).addTo(
        layer,
      )
      if (t) route.bindTooltip(escape(t.line.name + ' · ' + t.bus)).on('click', () => emit('select', t.id))
    }
    let index = 0
    pts.forEach((p, j) => {
      if (!p.name && !props.edit) return
      const stop = marker(
        road?.path[road.stops[j]] ?? p,
        p.name ? String(++index) : '',
        'station ' + (p.name ? '' : 'via'),
        p.name ? 22 : 11,
      )
      if (p.name)
        stop.bindTooltip(escape(p.name), {
          permanent:
            (!props.tasks || props.tasks.length === 1) && (pts.length < 7 || j === 0 || j === pts.length - 1),
          direction: j ? 'top' : 'bottom',
          offset: [0, j ? -10 : 10],
        })
    })
    if (track.length) {
      L.polyline(trail(track, road).map(pos), { weight: 5, color: '#d98426', dashArray: '8 6' }).addTo(layer)
      const p = track.at(-1)!
      bounds.push(pos(p))
      const bus = marker(
        p,
        '<svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" stroke-width="2" fill="none"><rect x="4" y="3" width="16" height="17" rx="4"/><path d="M4 12h16M4 6h16M7 20v2M17 20v2M7 16h2M15 16h2"/></svg>',
        t?.alarm ? 'vehicle danger' : 'vehicle',
        34,
      )
      if (t)
        bus
          .bindTooltip(escape(t.bus), { permanent: true, direction: 'right', offset: [19, 0] })
          .on('click', () => emit('select', t.id))
    }
  }
  if (props.tasks)
    props.tasks.forEach((t) => render(t.line.points, t.latest ? [t.latest] : [], t.line.road, t))
  else render(props.points || [], props.track || [], props.road)
  const hash = JSON.stringify(
    props.tasks?.map((t) => t.id) ?? [props.points?.map((p) => [p.lat, p.lng]), Boolean(props.road)],
  )
  if (props.edit && !props.road && hash !== last) pendingFit = true
  const autoFit = !props.edit || !last || (pendingFit && !!props.road)
  if (bounds.length && last !== hash && autoFit) {
    pendingFit = !props.road
    map.fitBounds(bounds, { padding: [48, 45], maxZoom: 16, animate: false })
  }
  if (props.follow && props.track?.length) map.panInside(pos(props.track.at(-1)!), { padding: [44, 44] })
  last = hash
}
onMounted(() => {
  map = L.map(el.value!, { zoomControl: false, attributionControl: true }).setView([30.541, 114.36], 14)
  map.attributionControl.setPrefix(false)
  L.control.zoom({ position: 'bottomright' }).addTo(map)
  const tiles = L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '© <a href="https://openstreetmap.org/copyright">OpenStreetMap</a> · HOT / OpenStreetMap France',
  }).addTo(map)
  tiles.on('tileerror', () => (offline.value = true)).on('tileload', () => (offline.value = false))
  map.on('click', (e) => emit('pick', { lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }))
  layer = L.layerGroup().addTo(map)
  observer = new ResizeObserver(() => map.invalidateSize())
  observer.observe(el.value!)
  draw()
})
watch(() => [props.points, props.track, props.tasks, props.road], draw, { deep: true })
onBeforeUnmount(() => {
  observer?.disconnect()
  map?.remove()
})
</script>
<template>
  <div class="map">
    <div ref="el" class="h-full w-full"></div>
    <span v-if="offline" class="offline">底图暂不可用 · 已规划路线仍可查看</span>
  </div>
</template>
