<script setup lang="ts">
import { pageRows } from './pagination'
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { init, use, type ECharts } from 'echarts/core'
import { BarChart, PieChart } from 'echarts/charts'
import { TooltipComponent, GridComponent, LegendComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { useStore } from './store'
import { states, day, dateTime } from '../../shared/model'
use([BarChart, PieChart, TooltipComponent, GridComponent, LegendComponent, CanvasRenderer])
import Pager from './Pager.vue'
const store = useStore()
const page = ref(1)
const from = ref(day(Date.now() - 6 * 86400000)),
  to = ref(day()),
  driver = ref(0),
  bus = ref(0),
  route = ref(0)
const rows = computed(() =>
  store.tasks.filter(
    (t) =>
      (!from.value || day(t.start) >= from.value) &&
      (!to.value || day(t.start) <= to.value) &&
      (!driver.value || driver.value === t.driverId) &&
      (!bus.value || bus.value === t.busId) &&
      (!route.value || route.value === t.routeId),
  ),
)
watch([from, to, driver, bus, route], () => (page.value = 1))
const valid = computed(() => rows.value.filter((t) => t.assigned && t.status !== '已取消'))
const rate = computed(() =>
  valid.value.length
    ? ((valid.value.filter((t) => t.status === '已完成').length * 100) / valid.value.length).toFixed(1) + '%'
    : '暂无数据',
)
const plot = ref<HTMLElement>()
let chart: ECharts, observer: ResizeObserver
function draw() {
  const daily = new Map<string, number>()
  for (const t of rows.value) daily.set(day(t.start), (daily.get(day(t.start)) || 0) + 1)
  const days = [...daily.keys()].sort()
  chart.setOption({
    color: ['#14866c', '#30b7a0', '#8c77dc', '#ffb644', '#6b88aa', '#eb7676'],
    tooltip: { trigger: 'item' },
    grid: { right: '42%', bottom: 40, top: 36, left: 42 },
    xAxis: { type: 'category', data: days.map((d) => d.slice(5)) },
    yAxis: { type: 'value', minInterval: 1 },
    legend: { bottom: 0, right: 8, data: states },
    series: [
      {
        type: 'bar',
        name: '计划数',
        barMaxWidth: 36,
        itemStyle: { borderRadius: [6, 6, 0, 0] },
        data: days.map((d) => daily.get(d)),
      },
      {
        type: 'pie',
        center: ['80%', '44%'],
        radius: ['40%', '62%'],
        label: { show: false },
        data: states
          .map((name) => ({ name, value: rows.value.filter((t) => t.status === name).length }))
          .filter((x) => x.value),
      },
    ],
  })
}
onMounted(() => {
  chart = init(plot.value!)
  observer = new ResizeObserver(() => chart.resize())
  observer.observe(plot.value!)
  draw()
})
watch(rows, draw)
onBeforeUnmount(() => {
  observer.disconnect()
  chart.dispose()
})
function clearFilters() {
  from.value = to.value = ''
  driver.value = bus.value = route.value = 0
}
</script>
<template>
  <section class="card">
    <div class="bar filters">
      <input type="date" aria-label="开始日期" v-model="from" />至<input
        type="date"
        aria-label="结束日期"
        v-model="to"
      />
      <select v-model="driver">
        <option :value="0">全部司机</option>
        <option v-for="x in store.drivers" :value="x.id">{{ x.name }}</option>
      </select>
      <select v-model="bus">
        <option :value="0">全部车辆</option>
        <option v-for="x in store.buses" :value="x.id">{{ x.name }}</option>
      </select>
      <select v-model="route">
        <option :value="0">全部路线</option>
        <option v-for="x in store.routes" :value="x.id">{{ x.name }}</option>
      </select>
      <button class="link" @click="clearFilters">清空</button>
    </div>
    <div class="bar flex-wrap">
      <h2>任务量与状态</h2>
      共 {{ rows.length }} 趟　完成率 {{ rate }}　偏离 {{ rows.reduce((n, t) => n + t.alerts, 0) }} 次
    </div>
    <p class="muted px-5">按计划开始日统计。完成率 = 已完成任务数 ÷ 已分派且未取消任务数</p>
    <div ref="plot" class="h-72"></div>
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th>计划时间</th>
            <th>路线</th>
            <th>司机</th>
            <th>车牌</th>
            <th>状态</th>
            <th>偏离次数</th>
            <th>任务</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in pageRows(rows, page)" :key="t.id">
            <td>{{ dateTime(t.start) }}</td>
            <td>{{ t.line.name }}</td>
            <td>{{ t.driver }}</td>
            <td>{{ t.bus }}</td>
            <td>{{ t.status }}</td>
            <td>{{ t.alerts }}</td>
            <td>
              <RouterLink :to="'/tasks/' + t.id" class="link">{{ t.code }}</RouterLink>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="!rows.length" class="empty">暂无数据</p>
    <Pager v-model:page="page" :total="rows.length" />
  </section>
</template>
