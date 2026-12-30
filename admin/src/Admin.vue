<script setup lang="ts">
import { PAGE_SIZE, pageRows } from './pagination'
import { ref, computed, onMounted, onBeforeUnmount, watch, defineAsyncComponent } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  LayoutDashboard,
  ClipboardList,
  BusFront,
  UsersRound,
  Route,
  ChartNoAxesCombined,
  MapPinned,
  LogOut,
  Plus,
  Bell,
  CalendarDays,
  ChevronRight,
  Smartphone,
  Search,
  RotateCcw,
  X,
} from 'lucide-vue-next'
import { useStore, driverLink, pages, notify, api } from './store'
import { duties, day, dateTime, clock, states, type Task } from '../../shared/model'
import BusMap from './BusMap.vue'
import Pager from './Pager.vue'
import Overview from './Overview.vue'
import AlertList from './AlertList.vue'
import Catalog from './Catalog.vue'
import Trip from './Trip.vue'
const Reports = defineAsyncComponent(() => import('./Reports.vue'))
const store = useStore(),
  route = useRoute(),
  router = useRouter()
const nav = [
  { id: '', title: '运行概览', icon: LayoutDashboard },
  { id: 'tasks', title: '任务调度', icon: ClipboardList },
  { id: 'map', title: '运行监控', icon: MapPinned },
  { id: 'alerts', title: '偏离告警', icon: Bell },
  { id: 'reports', title: '数据分析', icon: ChartNoAxesCombined },
  { id: 'drivers', title: '司机管理', icon: UsersRound },
  { id: 'buses', title: '校车管理', icon: BusFront },
  { id: 'routes', title: '路线管理', icon: Route },
]
const page = computed(() => String(route.params.page || ''))
const title = computed(() => nav.find((n) => n.id === page.value)?.title || '运行概览')
const today = computed(() => day(store.now))
const running = computed(() => store.tasks.filter((t) => t.status === '进行中'))
const alarms = computed(() => store.alerts.filter((a) => !a.handledAt))
const form = ref<any>(),
  busy = ref(false),
  error = ref(''),
  pg = ref(1)
const selected = ref(0)
const emptyFilters = { text: '', date: '', status: '', driverId: 0, busId: 0 }
const draft = ref({ ...emptyFilters })
function searchTasks() {
  pg.value = 1
}
watch(draft, searchTasks, { deep: true, flush: 'sync' })
const filtered = computed(() => {
  const q = draft.value
  return store.tasks
    .filter(
      (t) =>
        (!q.date || day(t.start) === q.date) &&
        (!q.status || t.status === q.status) &&
        (!q.driverId || t.driverId === q.driverId) &&
        (!q.busId || t.busId === q.busId) &&
        (!route.query.today || !q.date || q.status || !['草稿', '已取消'].includes(t.status)) &&
        [
          t.name,
          t.code,
          t.line.name,
          t.line.code,
          store.drivers.find((d) => d.id === t.driverId)?.code,
          t.bus,
          t.driver,
          t.phone,
        ]
          .join(' ')
          .toLowerCase()
          .includes(q.text.trim().toLowerCase()),
    )
    .sort((a, b) => b.id - a.id)
})
const selection = computed(() => running.value.find((t) => t.id === selected.value) || running.value[0])
function open(id: number) {
  router.push('/tasks/' + id)
}
function edit(t?: Task) {
  const toInput = (t: number) => new Date(t + 28800000).toISOString().slice(0, 19)
  error.value = ''
  form.value = {
    id: t?.id,
    name: t?.name || '',
    notes: t?.notes || '',
    assigned: t?.status === '已分派',
    driverId: t?.driverId || '',
    busId: t?.busId || '',
    routeId: t?.routeId || '',
    start: toInput(t?.start || Date.now() + 3600000),
    end: toInput(t?.end || Date.now() + 7200000),
  }
}
async function save(dispatch: boolean) {
  if (busy.value) return
  const f = form.value
  if (!f.name?.trim() || !f.start || !f.end || !f.driverId || !f.busId || !f.routeId) {
    error.value = '请填写完整的任务名称、分派信息和起止时间'
    return
  }
  busy.value = true
  const body = {
    ...f,
    start: Date.parse(f.start + '+08:00'),
    end: Date.parse(f.end + '+08:00'),
    dispatch,
  }
  try {
    const { data } = f.id ? await api.put('/tasks/' + f.id, body) : await api.post('/tasks', body)
    form.value = null
    await store.refresh()
    notify((store.tasks.find((t) => t.id === data.id)?.code ?? f.name) + (dispatch ? ' 已分派' : ' 已保存'))
    if (!f.id) {
      clearFilters()
      const index = filtered.value.findIndex((task) => task.id === data.id)
      if (index >= 0) pg.value = Math.floor(index / PAGE_SIZE) + 1
    } else router.push('/tasks')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
async function cancel(t: Task) {
  const reason = prompt('请输入取消 ' + t.code + ' 的原因')
  if (!reason) return
  await api.post('/tasks/' + t.id + '/cancel', { reason })
  await store.refresh()
}
watch(
  () => route.fullPath,
  () => {
    draft.value = {
      ...emptyFilters,
      text: String(route.query.text || ''),
      date: route.query.today ? today.value : '',
      status: String(route.query.status || ''),
    }
    searchTasks()
    window.scrollTo(0, 0)
  },
  { immediate: true },
)
let timer = 0
onMounted(
  () =>
    (timer = window.setInterval(() => Promise.all([store.refresh(), store.catalog()]).catch(() => {}), 5000)),
)
onBeforeUnmount(() => clearInterval(timer))
function clearFilters() {
  draft.value = { ...emptyFilters }
  searchTasks()
  router.replace('/tasks')
}
</script>
<template>
  <div class="desk">
    <aside>
      <div class="brand">
        <span><BusFront /></span><strong>校途</strong><small>调度中心</small>
      </div>
      <nav>
        <template v-for="(n, i) in nav" :key="n.id">
          <p v-if="i === 0 || i === 5">{{ i ? '基础资料' : '运行管理' }}</p>
          <RouterLink :to="'/' + n.id" :class="{ chosen: page === n.id }"
            ><component :is="n.icon" />{{ n.title
            }}<b v-if="i === 3 && alarms.length">{{ alarms.length }}</b></RouterLink
          >
        </template>
      </nav>
      <footer>
        <a :href="driverLink" target="_blank"><Smartphone />司机端预览<ArrowUpRight class="ml-auto" /></a
        ><button @click="store.logout"><LogOut />退出登录</button>
      </footer>
    </aside>
    <div class="workspace">
      <header>
        <span>校车接送任务管理系统</span><ChevronRight /><b>{{ title }}</b>
        <div class="ml-auto flex items-center gap-5">
          <span v-if="store.demo" class="sample">{{ pages ? '本地演示 · 仅本浏览器可见' : '演示环境' }}</span
          ><button class="relative" aria-label="打开告警" @click="router.push('/alerts?pending=1')">
            <Bell /><i v-if="alarms.length"></i>
          </button>
          <div class="avatar">管</div>
          {{ store.user?.name }}
        </div>
      </header>
      <main>
        <div class="row headline">
          <h1>{{ route.params.id ? '任务详情' : title }}</h1>
          <span class="muted flex items-center gap-2" v-if="!page"
            ><CalendarDays />{{ today }} ·
            {{
              new Date(store.now).toLocaleDateString('zh-CN', { weekday: 'long', timeZone: 'Asia/Shanghai' })
            }}</span
          >
          <button
            v-if="(!page || page === 'tasks') && !route.params.id"
            class="primary ml-auto"
            @click="edit()"
          >
            <Plus />{{ page ? '分派新任务' : '新建任务' }}
          </button>
          <button v-if="route.params.id" class="outlineBtn ml-auto" @click="router.push('/tasks')">
            返回任务列表
          </button>
        </div>
        <Overview v-if="!page" @open="open" />
        <Trip
          v-if="page === 'tasks' && route.params.id"
          :id="Number(route.params.id)"
          :key="String(route.params.id)"
        />
        <template v-else-if="page === 'tasks'">
          <form class="card bar list-tools dispatch-tools" @submit.prevent>
            <div class="field">
              <Search /><input
                v-model="draft.text"
                type="search"
                placeholder="搜索任务号 / 名称 / 车牌 / 路线"
              />
            </div>
            <select aria-label="任务状态" v-model="draft.status">
              <option value="">任务状态</option>
              <option v-for="s in states">{{ s }}</option>
            </select>
            <select aria-label="按司机筛选" v-model="draft.driverId">
              <option :value="0">按司机筛选</option>
              <option v-for="r in store.drivers" :value="r.id">{{ r.name }} · {{ r.code }}</option>
            </select>
            <select aria-label="按校车筛选" v-model="draft.busId">
              <option :value="0">按校车筛选</option>
              <option v-for="r in store.buses" :value="r.id">{{ r.name }}</option>
            </select>
            <input type="date" v-model="draft.date" aria-label="计划日期" />
            <button type="button" class="outlineBtn" @click="clearFilters"><RotateCcw />重置</button>
          </form>
          <section class="card records">
            <div class="scroll">
              <table class="task-table">
                <thead>
                  <tr>
                    <th>任务编号</th>
                    <th>任务名称</th>
                    <th>指派校车</th>
                    <th>指派司机</th>
                    <th>运行路线</th>
                    <th>计划起止时间</th>
                    <th>状态</th>
                    <th>偏离 / 签名</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="t in pageRows(filtered, pg)" :key="t.id">
                    <td>
                      <button class="link code" @click="open(t.id)">{{ t.code }}</button>
                    </td>
                    <td>
                      <p class="wrap-cell" :title="t.name">{{ t.name }}</p>
                    </td>
                    <td>
                      <b class="plate">{{ t.bus }}</b>
                    </td>
                    <td>
                      {{ t.driver }}<small>{{ t.phone }}</small>
                    </td>
                    <td>
                      <div class="wrap-cell">{{ t.line.name }}</div>
                      <small>阈值 {{ t.line.threshold }} m</small>
                    </td>
                    <td>
                      起　{{ dateTime(t.start).slice(5) }}<small>止　{{ dateTime(t.end).slice(5) }}</small>
                    </td>
                    <td>
                      <span class="badge" :data-state="t.status">{{ t.status }}</span>
                    </td>
                    <td>
                      <span class="badge" :data-state="t.alerts ? '警告' : '正常'"
                        >偏离 {{ t.alerts }} 次</span
                      >
                      <small :class="{ signed: t.signed }">{{
                        t.signed ? '已手写签收' : t.status === '已取消' ? '—' : '待签名'
                      }}</small>
                    </td>
                    <td>
                      <div class="row actions">
                        <button class="link" @click="open(t.id)">
                          {{ t.signed ? '详情 / 回放 / 签名' : '详情' }}
                        </button>
                        <template v-if="t.status === states[0] || t.status === states[1]">
                          <button class="link" @click="edit(t)">编辑</button>
                          <button class="red" @click="cancel(t)">取消</button>
                        </template>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="empty" v-if="!filtered.length">暂无匹配任务</p>
            <Pager v-model:page="pg" :total="filtered.length" /></section
        ></template>
        <section v-else-if="page === 'map'">
          <div class="row mb-4">
            <select class="vehicle-picker" aria-label="选择运行车辆" v-model="selected">
              <option :value="0">自动选择运行车辆</option>
              <option v-for="t in running" :value="t.id">{{ t.bus }} · {{ t.driver }}</option>
            </select>
          </div>
          <Trip v-if="selection" :key="selection.id" :id="selection.id" />
          <p v-else class="card empty">当前没有进行中的任务</p>
        </section>
        <AlertList v-else-if="page === 'alerts'" />
        <Reports v-else-if="page === 'reports'" />
        <Catalog
          v-else-if="['drivers', 'buses', 'routes'].includes(page)"
          :key="page"
          :kind="page as 'drivers' | 'buses' | 'routes'"
        />
      </main>
    </div>
    <div class="overlay" v-if="form" @click.self="form = null">
      <form class="dialog record-form dispatch-form" @submit.prevent="save(true)">
        <div class="row">
          <h2>{{ form.id ? '编辑任务' : '创建并分派接送任务' }}</h2>
          <button type="button" class="ml-auto" @click="form = null"><X /></button>
        </div>
        <div class="record-fields mt-5">
          <label
            ><span>任务名称</span
            ><input
              v-model.trim="form.name"
              required
              maxlength="64"
              placeholder="如 12 月 24 日 东校区早班接送"
          /></label>
          <label
            ><span>指派校车</span
            ><select required v-model="form.busId">
              <option value="" disabled>请选择校车</option>
              <option v-for="b in store.buses.filter((r) => r.active)" :value="b.id">
                {{ b.name }} · {{ b.code }} ({{ b.vehicleState }})
              </option>
            </select></label
          >
          <label
            ><span>指派司机</span
            ><select required v-model="form.driverId">
              <option value="" disabled>请选择司机</option>
              <option
                v-for="d in store.drivers.filter((r) => r.active && r.duty !== duties[2])"
                :value="d.id"
              >
                {{ d.name }} · {{ d.code }} ({{ d.phone }})
              </option>
            </select></label
          >
          <label
            ><span>运行路线</span
            ><select required v-model="form.routeId">
              <option value="" disabled>请选择路线</option>
              <option v-for="l in store.routes.filter((r) => r.active)" :value="l.id">
                {{ l.name }} ({{ l.code }} · 阈值 {{ l.threshold }} m)
              </option>
            </select></label
          >
          <label
            ><span>计划开始时间</span><input type="datetime-local" step="1" required v-model="form.start"
          /></label>
          <label
            ><span>计划结束时间</span><input type="datetime-local" step="1" required v-model="form.end"
          /></label>
          <label
            ><span>任务备注</span
            ><textarea v-model.trim="form.notes" maxlength="500" placeholder="选填" rows="3"></textarea>
          </label>
        </div>

        <p class="red">{{ error }}</p>
        <div class="row justify-end mt-5">
          <button class="outlineBtn" type="button" @click="form = null">取消</button>
          <button
            v-if="!form.assigned"
            type="button"
            class="outlineBtn"
            @click="save(false)"
            :disabled="busy"
          >
            保存草稿</button
          ><button class="primary" :disabled="busy">确认提交</button>
        </div>
      </form>
    </div>
  </div>
</template>
