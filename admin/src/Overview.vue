<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BusFront,
  CalendarClock,
  ArrowUpRight,
  RefreshCw,
  ChevronRight,
  ShieldAlert,
  ClipboardCheck,
  ArrowRight,
} from 'lucide-vue-next'
import { init, use, type ECharts } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { day, clock, dateTime, states, alertLevel, type Task } from '../../shared/model'
import { useStore, notify } from './store'
import BusMap from './BusMap.vue'
use([BarChart, LineChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer])
const store = useStore(),
  router = useRouter()
const emit = defineEmits<{ open: [id: number] }>()
const days = ref(7),
  lane = ref('今日'),
  busy = ref(false)
const today = computed(() => day(store.now))
const live = computed(() => store.tasks.filter((t) => t.status === states[3]))
const planned = (t: Task) => t.status !== states[0] && t.status !== states[5]
const todayList = computed(() => store.tasks.filter((t) => day(t.start) === today.value && planned(t)))
const unhandled = computed(() => store.alerts.filter((a) => !a.handledAt))
const active = computed(() => unhandled.value.filter((a) => !a.ended))
const fleet = computed(() =>
  store.buses.filter(
    (b) => b.active && b.vehicleState === '可用待命' && !live.value.some((t) => t.busId === b.id),
  ),
)
const cards = computed(() => {
  const total = todayList.value.length,
    done = todayList.value.filter((t) => t.status === states[4]).length
  const percent = total ? Math.round((done * 100) / total) : 0
  return [
    {
      title: '今日计划',
      count: total,
      unit: '趟',
      icon: CalendarClock,
      caption:
        '待发车 ' +
        todayList.value.filter((t) => [states[1], states[2]].some((s) => s === t.status)).length +
        ' 趟',
      path: '/tasks?today=1',
      tone: 'jade',
    },
    {
      title: '运行车辆',
      count: new Set(live.value.map((t) => t.busId)).size,
      unit: '辆',
      icon: BusFront,
      caption: '可用待命 ' + fleet.value.length + ' 辆',
      path: '/map',
      tone: 'teal',
    },
    {
      title: '今日完成',
      count: done,
      unit: '趟',
      icon: ClipboardCheck,
      caption: '完成率 ' + (total ? percent + '%' : '—'),
      path: '/tasks?today=1&status=' + states[4],
      tone: 'violet',
    },
    {
      title: '待处置告警',
      count: unhandled.value.length,
      unit: '条',
      icon: ShieldAlert,
      caption: '其中偏离中 ' + active.value.length + ' 条',
      path: '/alerts?pending=1',
      tone: 'coral',
    },
  ]
})
const timeline = computed(() => {
  const from = lane.value === '今日' ? today.value : day(store.now - 86400000)
  const to = lane.value === '今日' ? today.value : day(store.now + 86400000)
  const list = store.tasks.filter((t) => day(t.start) >= from && day(t.start) <= to && planned(t))
  return list.sort((a, b) => a.start - b.start || a.id - b.id)
})
const period = computed(() => {
  const dates = Array.from({ length: days.value }, (_, i) => day(store.now - (days.value - i - 1) * 86400000))
  const range = (d: string) => d >= dates[0] && d <= today.value
  const records = store.tasks.filter((t) => planned(t) && range(day(t.start)))
  const incidents = store.alerts.filter((a) => range(day(a.started)))
  return { dates, records, incidents }
})
const risks = computed(() => {
  const taskIndex = new Map(store.tasks.map((t) => [t.id, t]))
  return [...unhandled.value]
    .sort((a, b) => Number(!!a.ended) - Number(!!b.ended) || b.started - a.started)
    .slice(0, 6)
    .map((a) => ({ ...a, task: taskIndex.get(a.taskId) }))
})
function rankBy(kind: 'driver' | 'line') {
  const groups = new Map<
    number,
    { label: string; code: string; total: number; signed: number; alerts: number; id: number }
  >()
  for (const t of period.value.records) {
    const driver = kind === 'driver'
    const id = driver ? t.driverId : t.routeId
    const entry = groups.get(id) ?? {
      id,
      label: driver ? t.driver : t.line.name,
      code: driver ? store.drivers.find((d) => d.id === id)?.code || '—' : t.line.code,
      total: 0,
      signed: 0,
      alerts: 0,
    }
    entry.total++
    if (driver ? t.signed : t.status === states[4]) entry.signed++
    entry.alerts += t.alerts
    groups.set(id, entry)
  }
  return [...groups.values()]
    .sort((a, b) => b.total - a.total || a.alerts - b.alerts || a.id - b.id)
    .slice(0, 6)
}
const rankings = computed(() => [
  { title: '司机出勤与安全排名', driver: true, rows: rankBy('driver') },
  { title: '路线班次与风险统计', driver: false, rows: rankBy('line') },
])
const el = ref<HTMLElement>()
let chart: ECharts, observer: ResizeObserver
function draw() {
  const { dates, records, incidents } = period.value
  const counts = dates.map((d) => [
    records.filter((t) => day(t.start) === d).length,
    records.filter((t) => t.signed && day(t.start) === d).length,
    incidents.filter((a) => day(a.started) === d).length,
  ])
  const max = Math.max(4, ...counts.flat())
  const cap = Math.ceil(max / 4) * 4
  const color = ['#159479', '#edb55b', '#e26155']
  const axis = {
    type: 'value',
    min: 0,
    max: cap,
    interval: cap / 4,
    axisLabel: { color: '#71837e' },
    splitLine: { lineStyle: { color: '#edf1ee', type: 'dashed' } },
  }
  chart.setOption({
    animationDuration: 540,
    animationDurationUpdate: 340,
    color,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(31,130,104,.06)' } },
      confine: true,
    },
    grid: { left: 34, right: 34, top: 25, bottom: 68 },
    legend: { bottom: 4, itemWidth: 13, itemHeight: 10, itemGap: 22, textStyle: { color: '#536a63' } },
    xAxis: {
      type: 'category',
      data: dates.map((d) => d.slice(5).replace('-', '/')),
      axisLine: { lineStyle: { color: '#e5ece9' } },
      axisTick: { show: false },
      axisLabel: { color: '#6e807b', margin: 14 },
    },
    yAxis: [
      { ...axis, name: '任务数', nameGap: 10 },
      { ...axis, name: '告警数', nameGap: 10, splitLine: { show: false } },
    ],
    series: ['计划任务', '已签名', '偏离告警'].map((name, i) => ({
      name,
      data: counts.map((c) => c[i]),
      ...(i === 2
        ? {
            type: 'line',
            yAxisIndex: 1,
            smooth: false,
            symbol: 'circle',
            symbolSize: 7,
            itemStyle: { color: '#fff', borderColor: color[2], borderWidth: 2 },
            lineStyle: { color: color[2], width: 3 },
          }
        : { type: 'bar', barMaxWidth: 22, barGap: '24%', itemStyle: { borderRadius: [5, 5, 0, 0] } }),
    })),
  })
}
onMounted(() => {
  chart = init(el.value!)
  observer = new ResizeObserver(() => chart.resize())
  observer.observe(el.value!)
  draw()
})
watch(period, draw)
onBeforeUnmount(() => {
  observer?.disconnect()
  chart?.dispose()
})
async function refresh() {
  busy.value = true
  try {
    await Promise.all([store.refresh(), store.catalog()])
    notify('概览已更新')
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="overview">
    <div class="kpi-grid">
      <RouterLink v-for="m in cards" :key="m.title" class="card kpi" :class="m.tone" :to="m.path">
        <div>
          <span>{{ m.title }}</span>
          <div class="figure">
            <strong>{{ m.count }}</strong
            >{{ m.unit }}
          </div>
          <p>{{ m.caption }}</p>
        </div>
        <div class="kpi-mark"><component :is="m.icon" /></div>
      </RouterLink>
    </div>
    <div class="overview-split">
      <section class="card trend-pane">
        <div class="bar">
          <h2>任务执行与偏离告警趋势</h2>
          <div class="period ml-auto">
            <button v-for="n in [7, 14, 30]" @click="days = n" :aria-pressed="days === n">
              近 {{ n }} 天
            </button>
          </div>
          <button class="outlineBtn" aria-label="刷新概览" title="刷新概览" :disabled="busy" @click="refresh">
            <RefreshCw :class="{ 'animate-spin': busy }" />
          </button>
        </div>
        <div class="summary-strip">
          <span
            >计划 <b>{{ period.records.length }}</b> 趟</span
          ><span
            >已签名 <b>{{ period.records.filter((t) => t.signed).length }}</b> 趟</span
          ><span
            >告警 <b>{{ period.incidents.length }}</b> 次</span
          >
        </div>
        <div
          class="trend-plot"
          ref="el"
          role="img"
          :aria-label="'近' + days + '天计划任务、签名和告警数量'"
        ></div>
      </section>
      <section class="card agenda-pane">
        <div class="bar">
          <h2>班次调度时间轴</h2>
          <RouterLink class="link ml-auto" to="/tasks">全部任务<ArrowUpRight /></RouterLink>
        </div>
        <div class="row agenda-tabs">
          <button v-for="s in ['今日', '近三日']" :aria-pressed="s === lane" @click="lane = s">
            {{ s }}
          </button>
          <span class="ml-auto muted">{{ timeline.length }} 趟</span>
        </div>
        <div class="agenda-scroll">
          <button class="agenda-entry" v-for="t in timeline" :key="t.id" @click="emit('open', t.id)">
            <div class="stamp">
              {{ clock(t.start)
              }}<small v-if="day(t.start) !== today">{{ day(t.start) < today ? '昨天' : '明天' }}</small>
            </div>
            <div class="min-w-0">
              <p class="truncate" :title="t.name">{{ t.name }}</p>
              <div class="row">
                <b class="plate shrink-0">{{ t.bus }}</b
                >{{ t.driver }}<span class="truncate">· {{ t.line.name }}</span>
              </div>
            </div>
            <span class="badge" :data-state="t.status">{{ t.status }}</span>
          </button>
          <p class="empty" v-if="!timeline.length">该时段暂无班次</p>
        </div>
      </section>
    </div>
    <div class="overview-split">
      <section class="card">
        <div class="bar">
          <h2>车辆位置</h2>
          <span class="live">{{
            live.length && live.every((t) => t.latest?.source === 'demo')
              ? '模拟位置'
              : live.length
                ? '每 5 秒更新'
                : '计划路线'
          }}</span
          ><RouterLink class="link ml-auto" to="/map">运行监控<ArrowUpRight /></RouterLink>
        </div>
        <BusMap class="fleet-map" :tasks="live.length ? live : todayList" @select="emit('open', $event)" />
        <div class="bar map-key">
          <span>规划路线</span><span v-if="live.length">校车位置</span>
          <small class="ml-auto"
            >{{ live.length ? '运行中 ' + live.length + ' 辆' : '显示今日计划' }} ·
            {{ clock(store.now) }} 更新</small
          >
        </div>
      </section>
      <section class="card">
        <div class="bar">
          <h2>待处置告警</h2>
          <span v-if="unhandled.length" class="incident-count">{{ unhandled.length }}</span
          ><RouterLink class="link ml-auto" to="/alerts?pending=1">去处置<ArrowRight /></RouterLink>
        </div>
        <div class="attention">
          <RouterLink
            v-for="a in risks"
            :key="a.id"
            class="attention-row"
            :to="'/alerts?code=' + a.task?.code"
          >
            <div class="min-w-0">
              <div class="row">
                <b>{{ a.task?.bus }}</b
                ><span class="truncate">{{ a.task?.driver }} · {{ a.task?.line.name }}</span>
              </div>
              <small>{{ dateTime(a.started).slice(5) }} · {{ a.reason || '偏离中' }}</small>
            </div>
            <div class="ml-auto text-right">
              <span class="badge" :data-state="alertLevel(a)">{{ alertLevel(a) }}</span
              ><small>最大 {{ a.peak }} m</small>
            </div>
            <ChevronRight
          /></RouterLink>
          <p v-if="!risks.length" class="empty">全部告警已处理</p>
        </div>
      </section>
    </div>
    <div class="rank-grid">
      <section v-for="r in rankings" class="card" :key="r.title">
        <div class="bar">
          <h2>{{ r.title }}</h2>
          <span class="muted ml-auto">近 {{ days }} 天 · 按趟次排序</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>排名</th>
              <th>{{ r.driver ? '司机姓名' : '路线名称' }}</th>
              <th>{{ r.driver ? '工号' : '编号' }}</th>
              <th>任务</th>
              <th>{{ r.driver ? '已签名' : '已完成' }}</th>
              <th>偏离</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(entry, i) in r.rows" :key="entry.id">
              <td>
                <span class="rank-index">{{ i + 1 }}</span>
              </td>
              <td>
                <button class="link" @click="router.push({ path: '/tasks', query: { text: entry.code } })">
                  {{ entry.label }}
                </button>
              </td>
              <td>{{ entry.code }}</td>
              <td>{{ entry.total }}</td>
              <td class="signed">{{ entry.signed }}</td>
              <td :class="{ red: entry.alerts }">{{ entry.alerts }} 次</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!r.rows.length" class="empty">该时段暂无记录</p>
      </section>
    </div>
  </div>
</template>
