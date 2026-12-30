<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  BusFront,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  ScanLine,
  Sparkles,
  UserRound,
  Send,
  RotateCcw,
  ImageUp,
  Navigation,
  TriangleAlert,
  X,
  LogOut,
} from 'lucide-vue-next'
import { api, useStore, pages, notify, loadDetail } from './store'
import {
  type Task,
  type Detail,
  type Ink,
  type Fix,
  type Answer,
  day,
  dateTime,
  clock,
  states,
  stops,
  validInk,
  demoPath,
  nearest,
  roadPath,
} from '../../shared/model'
import BusMap from './BusMap.vue'
import InkPad from './InkPad.vue'
const bridge = window.uni
const store = useStore(),
  router = useRouter(),
  route = useRoute()
const native = new URLSearchParams(location.search).has('native')
const page = computed(() => route.params.page || 'home')
const trip = ref<Detail>(),
  busy = ref(false),
  scanning = ref(false),
  video = ref<HTMLVideoElement>()
const code = ref(''),
  matches = ref<Task[]>([]),
  scanError = ref(''),
  signing = ref(false),
  ink = ref<Ink>([])
const status = ref(''),
  date = ref(''),
  search = ref('')
const entries = computed(() =>
  store.tasks
    .filter(
      (t) =>
        (!date.value || day(t.start) === date.value) &&
        (!status.value || status.value === t.status) &&
        [t.code, t.name, t.line.name].join(' ').toLowerCase().includes(search.value.trim().toLowerCase()),
    )
    .sort((a, b) => {
      const rank = (t: Task) =>
        t.status === '进行中' ? 0 : t.status === '已认定' ? 1 : t.status === '已分派' ? 2 : 3
      return rank(a) - rank(b) || (rank(a) === 3 ? b.start - a.start : a.start - b.start)
    }),
)
const nextStop = computed(() => {
  const t = trip.value
  if (!t) return ''
  const idx = t.latest ? nearest(t.latest, roadPath(t.line)).segment : 0
  return t.line.points.find((p, i) => p.name && (t.line.road?.stops[i] ?? i) >= idx)?.name ?? '已到终点'
})
const question = ref(''),
  history = ref<Array<Answer & { q: string }>>([])
const prompts = ['今天我还有几趟车？', '明天第一趟几点发车？', '本周完成了哪些任务？']
let reader: { stop: () => void } | undefined
function closeScan() {
  reader?.stop()
  scanning.value = false
}
async function scan() {
  if (pages) {
    await resolveScan('demo-bus')
    return
  }
  matches.value = []
  scanError.value = ''
  if (native) {
    bridge.postMessage({ data: { action: 'scan' } })
    return
  }
  scanning.value = true
  await nextTick()
  try {
    const { BrowserQRCodeReader } = await import('@zxing/browser')
    const controls = await new BrowserQRCodeReader().decodeFromVideoDevice(
      undefined,
      video.value!,
      (result) => {
        if (result && scanning.value) resolveScan(result.getText())
      },
    )
    reader = controls
    if (!scanning.value) controls.stop()
  } catch {
    if (!scanError.value) scanError.value = '摄像头不可用，请授权后重试，或选择校车二维码图片。'
  }
}
async function imageScan(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const { default: decode } = await import('jsqr')
    const bitmap = await createImageBitmap(file)
    const canvas = document.createElement('canvas')
    const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.round(bitmap.width * ratio)
    canvas.height = Math.round(bitmap.height * ratio)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
    const result = decode(pixels.data, pixels.width, pixels.height)
    if (!result) throw Error('无法识别二维码')
    await resolveScan(result.data)
  } catch {
    scanError.value = '无法识别，请选择完整清晰的二维码'
  } finally {
    input.value = ''
  }
}
async function resolveScan(value: string) {
  closeScan()
  code.value = value
  scanError.value = ''
  try {
    const response = await api.post('/scan', { code: value, ...(pages && {taskId:trip.value?.id}) })
    if (pages && response.data.demoCode) {
      code.value = response.data.demoCode
      matches.value = response.data.matches
    } else matches.value = response.data
    if (!matches.value.length) notify('该车没有分派给你的待认定任务')
    else if (trip.value && !matches.value.some((t) => t.id === trip.value?.id)) {
      matches.value = []
      notify('扫码车辆与当前班次不匹配')
    }
  } catch {
    matches.value = []
  }
}
async function claim(t: Task) {
  if (busy.value) return
  busy.value = true
  try {
    await api.post('/tasks/' + t.id + '/claim', { code: code.value, assigned: t.assigned })
    matches.value = []
    notify('扫码认定成功')
    await store.refresh()
    await router.push('/trip/' + t.id)
    await reload()
  } finally {
    busy.value = false
  }
}
const gps = ref(false),
  sim = ref(false),
  msg = ref(''),
  queued = ref(0)
let waitingForFix = false
let locTimer = 0,
  simulation = 0,
  refreshTimer = 0,
  sending = false,
  serial = 0
const queueKey = (id: number) => (pages ? 'school-bus:demo:' + day() : '') + 'pending:' + store.user?.id + ':' + id
function buffer(id: number): Fix[] {
  return JSON.parse(localStorage.getItem(queueKey(id)) || '[]')
}
function stop() {
  waitingForFix = false
  clearInterval(locTimer)
  clearInterval(simulation)
  sim.value = gps.value = false
}
async function flush(id: number) {
  if (sending) return
  const list = buffer(id).slice(0, 500)
  queued.value = list.length
  if (!list.length) return
  sending = true
  try {
    const { data } = await api.post('/tasks/' + id + '/points', { points: list })
    const left = buffer(id).slice(list.length)
    localStorage.setItem(queueKey(id), JSON.stringify(left))
    queued.value = left.length
    if (!data.accepted) msg.value = '采样点已过期、重复或定位精度不足'
    await reload()
  } catch {
    msg.value = '定位上传失败，恢复连接后自动补传'
  } finally {
    sending = false
  }
}
function addPoint(lat: number, lng: number, accuracy: number, source: 'gps' | 'demo') {
  const t = trip.value
  if (!t || t.status !== '进行中' || (source === 'gps' && !gps.value)) return
  const time = Date.now()
  const points = buffer(t.id).filter((point) => point.time >= time - 3600000)
  points.push({ lat, lng, accuracy, time, key: time + '-' + Math.random(), source, crs: 'WGS84' })
  localStorage.setItem(queueKey(t.id), JSON.stringify(points))
  queued.value = points.length
  msg.value = ''
  flush(t.id)
}
function locate() {
  if (native) {
    bridge.postMessage({ data: { action: 'locate' } })
    return
  }
  if (!navigator.geolocation) {
    msg.value = '定位需要安全连接和位置权限'
    return
  }
  navigator.geolocation.getCurrentPosition(
    (p) => addPoint(p.coords.latitude, p.coords.longitude, p.coords.accuracy, 'gps'),
    () => (msg.value = '无法定位，请检查系统与应用位置权限'),
    { enableHighAccuracy: true, timeout: 9000, maximumAge: 0 },
  )
}
function startGps() {
  stop()
  gps.value = true
  locate()
  locTimer = window.setInterval(locate, 5000)
}
function simulate() {
  stop()
  sim.value = true
  const path = demoPath(trip.value!.line)
  let index = 0
  simulation = window.setInterval(() => {
    const p = path[index++]
    addPoint(p.lat, p.lng, 5, 'demo')
    if (index >= path.length) {
      stop()
      msg.value = '模拟轨迹已结束'
    }
  }, 1000)
}
async function start(demo: boolean, fix?: { lat: number; lng: number; accuracy: number }) {
  if (busy.value || !trip.value) return
  if (!demo && !fix) {
    msg.value = '正在请求位置权限并获取首个定位点…'
    if (native) {
      waitingForFix = true
      bridge.postMessage({ data: { action: 'locate' } })
    } else if (navigator.geolocation) {
      const id = trip.value.id
      navigator.geolocation.getCurrentPosition(
        (p) => {
          if (trip.value?.id === id)
            start(false, { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy })
        },
        () => (msg.value = '定位失败，请允许位置权限后重试'),
        { enableHighAccuracy: true, timeout: 10000 },
      )
    } else msg.value = '请使用安全连接或安卓客户端定位'
    return
  }
  busy.value = true
  try {
    await api.post('/tasks/' + trip.value.id + '/start')
    await reload()
    if (demo) simulate()
    else if (fix) {
      stop()
      gps.value = true
      addPoint(fix.lat, fix.lng, fix.accuracy, 'gps')
      locTimer = window.setInterval(locate, 5000)
    }
  } finally {
    busy.value = false
  }
}
async function finish() {
  const t = trip.value
  if (!t || busy.value) return
  if (!validInk(ink.value)) {
    notify('请先手写有效签名')
    return
  }
  if (sending || buffer(t.id).length) {
    notify('正在同步定位，请稍后再试')
    flush(t.id)
    return
  }
  busy.value = true
  try {
    await api.post('/tasks/' + t.id + '/finish', { ink: ink.value })
    signing.value = false
    stop()
    ink.value = []
    msg.value = ''
    await reload()
    notify('签名已保存，任务已完成')
  } finally {
    busy.value = false
  }
}
async function reload() {
  const id = Number(route.params.id)
  if (!id) {
    await store.refresh()
    return
  }
  const version = ++serial
  const current = await loadDetail(id, trip.value)
  if (version !== serial || Number(route.params.id) !== id) return
  if (current.alarm && current.alarm.id !== trip.value?.alarm?.id) {
    if (native) bridge.postMessage({ data: { action: 'vibrate' } })
    else navigator.vibrate?.([300, 120, 300])
  }
  trip.value = current
  if (current.status !== '进行中') stop()
}
async function ask(q: string) {
  if (!q.trim() || busy.value) return
  busy.value = true
  question.value = ''
  try {
    const { data } = await api.post<Answer>('/ask', { question: q })
    history.value.unshift({ ...data, q })
  } catch (e) {
    history.value.unshift({ q, answer: (e as Error).message, tasks: [] })
  } finally {
    busy.value = false
  }
}
async function leave() {
  await store.logout()
  if (native) bridge.postMessage({ data: { action: 'logout' } })
}
function reset() {
  stop()
  closeScan()
  serial++
  trip.value = undefined
  signing.value = false
  ink.value = []
  msg.value = ''
  queued.value = 0
  window.scrollTo(0, 0)
  reload().catch(() => {})
}
watch(() => route.fullPath, reset)
function receive(e: Event) {
  const data = (e as CustomEvent).detail
  if (data.code) resolveScan(data.code)
  else if (data.error) {
    waitingForFix = false
    msg.value = data.error
  } else if (waitingForFix) {
    waitingForFix = false
    start(false, data)
  } else addPoint(data.lat, data.lng, data.accuracy, 'gps')
}
onMounted(() => {
  window.addEventListener('busNative', receive)
  reset()
  refreshTimer = window.setInterval(() => {
    if (trip.value?.status === '进行中' && buffer(trip.value.id).length) flush(trip.value.id)
    else if (['home', 'trip'].includes(String(page.value))) reload().catch(() => {})
  }, 5000)
})
onBeforeUnmount(() => {
  stop()
  closeScan()
  clearInterval(refreshTimer)
  window.removeEventListener('busNative', receive)
})
</script>
<template>
  <div class="mobile">
    <div class="phoneTop">
      <button v-if="trip" aria-label="返回任务" @click="router.push('/')"><ChevronLeft /></button>
      <div v-else class="brand">
        <span><BusFront /></span>校途
      </div>
      <b>{{ trip ? trip.code : '司机端' }}</b><span class="ml-auto">{{ store.user?.name }}</span>
    </div>
    <main v-if="page === 'home'">
      <div class="row mb-4">
        <h1>我的任务</h1>
        <button class="primary ml-auto" @click="scan"><ScanLine />{{pages?'模拟扫码认定':'扫码认定'}}</button>
      </div>
      <div class="row mb-3">
        <input type="date" aria-label="计划日期" v-model="date" /><select v-model="status">
          <option value="">所有状态</option>
          <option v-for="s in states.slice(1)">{{ s }}</option></select
        ><button aria-label="清除筛选" @click="date = status = search = ''"><RotateCcw /></button>
      </div>
      <input v-model="search" class="mb-4" placeholder="搜索任务编号、名称或路线" />
      <RouterLink
        v-for="(t, i) in entries"
        :to="'/trip/' + t.id"
        class="card ticket"
        :class="{ first: i === 0 && !t.finished }"
        :key="t.id"
      >
        <div class="row">
          <small>{{ day(t.start) === day() ? '今天' : day(t.start) }} · {{ t.code }}</small
          ><span class="badge ml-auto" :data-state="t.status">{{ t.status }}</span>
        </div>
        <h1>{{ clock(t.start) }} – {{ clock(t.end) }}</h1>
        <div class="row">
          <strong>{{ t.name }}</strong> {{ t.bus }} <ChevronRight class="ml-auto" />
        </div>
        <p class="mt-3 text-sm">{{ stops(t.line)[0].name }} → {{ stops(t.line).at(-1)?.name }}</p>
      </RouterLink>
      <p v-if="!entries.length" class="empty">暂无符合条件的任务</p>
    </main>
    <main v-else-if="page === 'trip' && trip">
      <section class="card p-4 mb-3">
        <div class="row">
          <h2>{{ trip.name }}</h2>
          <span class="badge ml-auto" :data-state="trip.status">{{ trip.status }}</span>
        </div>
        <p class="mt-2">{{ trip.line.name }} · 偏离阈值 {{ trip.line.threshold }} 米</p>
        <p v-if="trip.notes" class="mt-2">备注　{{ trip.notes }}</p>
        <div class="row mt-3"><BusFront />{{ trip.bus }} · {{ dateTime(trip.start) }} 发车</div>
        <p class="muted mt-3">
          {{
            stops(trip.line)
              .map((p) => p.name)
              .join(' → ')
          }}
        </p>
      </section>
      <p class="warning mb-2" v-if="trip.alarm">
        <TriangleAlert />路线偏离 · 当前 {{ trip.latest?.distance }} 米
      </p>
      <BusMap
        :key="trip.id"
        class="mobileMap"
        :points="trip.line.points"
        :road="trip.line.road"
        :track="trip.track"
        follow
      />
      <p v-if="trip.status === '进行中'" class="my-3">
        下一站 {{ nextStop }}　{{ sim ? '模拟轨迹' : gps ? '前台定位中' : '定位已暂停' }}
        <small v-if="queued">待传 {{ queued }}</small>
      </p>
      <p v-if="msg" class="muted mt-2">{{ msg }}</p>
      <button v-if="trip.status === '已分派'" class="primary w-full mt-4" @click="scan">
        <ScanLine />{{pages?'模拟扫车码认定':'扫描车码认定'}}
      </button>
      <div v-if="trip.status === '已认定'" class="my-4 grid gap-3">
        <button class="primary" :disabled="busy" @click="start(false)"><Navigation />定位并发车</button>
        <button v-if="store.demo" class="outlineBtn" :disabled="busy" @click="start(true)">
          模拟发车 · 包含偏离与恢复
        </button>
      </div>
      <div v-if="trip.status === '进行中'" class="grid gap-3">
        <button class="primary" @click="signing = true">结束任务并签名</button>
        <button v-if="!gps" class="outlineBtn" @click="startGps">开启 GPS 定位</button>
        <button v-if="store.demo && !sim" class="outlineBtn" @click="simulate">播放模拟轨迹</button>
        <button v-if="sim" @click="stop">暂停模拟</button>
        <small>请保持运行页面在前台，离开后需重新开启定位。</small>
      </div>
      <section v-if="trip.finished" class="card p-4 mt-4">
        <h2>完成凭证</h2>
        <p class="my-3">{{ trip.driver }} · {{ dateTime(trip.finished) }}</p>
        <InkPad v-if="trip.signature" readonly v-model="trip.signature" />
      </section>
    </main>
    <main v-else-if="page === 'ai'">
      <h1>AI 查询</h1>
      <p class="muted my-3">{{pages?'本地演示 · 按日期和状态查询本人的示例班次':'查询你本人的接送任务'}}</p>
      <div class="grid gap-2">
        <button v-for="p in prompts" @click="ask(p)" class="outlineBtn">{{ p }}</button>
      </div>
      <form class="row my-4" @submit.prevent="ask(question)">
        <input v-model="question" placeholder="输入任务问题" maxlength="240" required /><button
          class="primary"
          :disabled="busy"
          aria-label="发送"
        >
          <Send />
        </button>
      </form>
      <p v-if="busy">正在查询班次…</p>
      <section v-for="h in history" class="card p-4 mb-4">
        <b>{{ h.q }}</b>
        <p class="my-3">{{ h.answer }}</p>
        <RouterLink v-for="t in h.tasks" class="answer" :to="'/trip/' + t.id"
          >{{ dateTime(t.start) }} · {{ t.line.name }}<br />{{ t.code }} · {{ t.bus }} ·
          {{ t.status }}</RouterLink
        >
        <RouterLink class="link mt-2" to="/">按条件筛选任务</RouterLink>
      </section>
    </main>
    <main v-else-if="page === 'me'">
      <section class="card p-5">
        <h1>{{ store.user?.name }}</h1>
        <p class="my-4">司机账号 · {{ store.user?.username }}</p>
        <button class="outlineBtn" @click="leave"><LogOut />退出登录</button>
      </section>
    </main>
    <nav>
      <RouterLink to="/" :class="{ current: page === 'home' || page === 'trip' }"
        ><ClipboardList />任务</RouterLink
      ><RouterLink to="/ai" :class="{ current: page === 'ai' }"><Sparkles />AI 查询</RouterLink
      ><RouterLink to="/me" :class="{ current: page === 'me' }"><UserRound />我的</RouterLink>
    </nav>
    <div class="overlay" v-if="scanning">
      <div class="dialog">
        <div class="row">
          <h2>扫描校车二维码</h2>
          <button class="ml-auto" @click="closeScan"><X /></button>
        </div>
        <video v-show="!scanError" ref="video" playsinline muted class="w-full max-h-60 mt-3"></video>
        <p class="muted mt-4">{{ scanError }}</p>
        <label class="outlineBtn"
          ><ImageUp />选择二维码图片<input type="file" accept="image/*" hidden @change="imageScan"
        /></label>
      </div>
    </div>
    <div class="overlay" v-if="matches.length">
      <div class="dialog">
        <div class="row">
          <h2>核对车辆并认定班次</h2>
          <button class="ml-auto" @click="matches = []"><X /></button>
        </div>
        <button v-for="m in matches" :disabled="busy" class="answer w-full text-left" @click="claim(m)">
          {{ dateTime(m.start) }} · {{ m.bus }}<br />{{ m.line.name }}　确认认定 →
        </button>
      </div>
    </div>
    <div class="overlay" v-if="signing">
      <div class="dialog">
        <div class="row mb-4">
          <h2>司机手写签名</h2>
          <button class="ml-auto" @click="signing = false"><X /></button>
        </div>
        <InkPad v-model="ink" />
        <div class="row mt-4">
          <button class="outlineBtn" @click="ink = []">清空重签</button
          ><button class="primary ml-auto" :disabled="busy" @click="finish">确认签名并完成</button>
        </div>
      </div>
    </div>
  </div>
</template>
