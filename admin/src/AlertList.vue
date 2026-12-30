<script setup lang="ts">
import { pageRows } from './pagination'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { RefreshCw, RotateCcw, Search, X, MapPinned, CheckCheck } from 'lucide-vue-next'
import { useStore, api, notify } from './store'
import { dateTime, alertLevel, alertStatus, type Alert } from '../../shared/model'
import Pager from './Pager.vue'
const store = useStore(),
  route = useRoute(),
  router = useRouter()
const keyword = ref(''),
  level = ref(''),
  status = ref(''),
  active = ref(false)
const page = ref(1),
  refreshing = ref(false),
  busy = ref(false)
const selected = ref<Alert>(),
  note = ref(''),
  error = ref('')
watch(
  () => route.fullPath,
  () => {
    active.value = !!route.query.active
    status.value = route.query.pending ? '未处理' : ''
    level.value = String(route.query.level || '')
    keyword.value = String(route.query.code || '')
  },
  { immediate: true },
)
const tasks = computed(() => new Map(store.tasks.map((t) => [t.id, t])))
const rows = computed(() =>
  store.alerts
    .map((a) => ({ ...a, task: tasks.value.get(a.taskId), level: alertLevel(a), status: alertStatus(a) }))
    .filter(
      (a) =>
        (!status.value || status.value === a.status) &&
        (!level.value || level.value === a.level) &&
        (!active.value || !a.ended) &&
        [a.task?.bus, a.task?.driver, a.task?.line.name, a.task?.code, a.task?.name, a.handledBy, a.note]
          .join(' ')
          .toLowerCase()
          .includes(keyword.value.trim().toLowerCase()),
    ),
)
watch([keyword, level, status, active], () => (page.value = 1))
function reset() {
  keyword.value = level.value = status.value = ''
  active.value = false
  page.value = 1
  router.replace('/alerts')
}
function edit(a: Alert) {
  selected.value = a
  note.value = a.note
  error.value = ''
}
async function submit() {
  if (!selected.value || busy.value) return
  busy.value = true
  try {
    await api.put('/alerts/' + selected.value.id, { note: note.value })
    selected.value = undefined
    await store.refresh()
    notify('处置记录已保存')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
async function refresh() {
  refreshing.value = true
  try {
    await store.refresh()
    notify('台账已刷新')
  } finally {
    refreshing.value = false
  }
}
const format = (t: number) =>
  dateTime(t).slice(5) + ':' + String(new Date(t).getUTCSeconds()).padStart(2, '0')
</script>
<template>
  <div>
    <form class="card bar list-tools" @submit.prevent>
      <div class="field">
        <Search /><input
          type="search"
          v-model="keyword"
          placeholder="任务编号 / 路线 / 车牌 / 司机"
          aria-label="搜索告警"
        />
      </div>
      <select v-model="status" aria-label="处置状态">
        <option value="">处置状态</option>
        <option>未处理</option>
        <option>已完结</option>
      </select>
      <select v-model="level" aria-label="告警级别">
        <option value="">告警级别</option>
        <option>一般偏离</option>
        <option>严重偏离</option>
      </select>
      <button type="button" class="outlineBtn" @click="reset"><RotateCcw />重置</button>
      <button type="button" class="outlineBtn ml-auto" :disabled="refreshing" @click="refresh">
        <RefreshCw :class="{ 'animate-spin': refreshing }" />刷新台账
      </button>
    </form>
    <section class="card records incidents">
      <div class="bar">
        <h2>告警台账</h2>
        <span class="muted">共 {{ rows.length }} 条</span>
        <small>最大偏离达到阈值的 2 倍记为严重偏离</small>
        <button class="only-active ml-auto" @click="active = !active" :aria-pressed="active">
          {{ active ? '取消未恢复筛选' : '只看未恢复' }}
        </button>
      </div>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>告警级别</th>
              <th>关联任务 / 路线</th>
              <th>校车 / 司机</th>
              <th>偏离距离 / 阈值</th>
              <th>触发 / 归队时间</th>
              <th>处置状态</th>
              <th>处置人 / 备注</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in pageRows(rows, page)" :key="a.id">
              <td>{{ a.id }}</td>
              <td>
                <span class="badge" :data-state="a.level">{{ a.level }}</span>
              </td>
              <td>
                <RouterLink class="link code" :to="'/tasks/' + a.taskId + '?time=' + a.started">{{
                  a.task?.code
                }}</RouterLink>
                <small>{{ a.task?.line.name }}</small>
              </td>
              <td>
                <strong>{{ a.task?.bus }}</strong
                ><small>{{ a.task?.driver }} · {{ a.task?.phone }}</small>
              </td>
              <td>
                <b :class="{ red: a.peak >= 2 * a.threshold }">最大 {{ a.peak.toFixed(1) }} m</b>
                <small
                  >首次 {{ a.first === null ? '—' : a.first.toFixed(1) + ' m' }} / 阈值
                  {{ a.threshold }} m</small
                >
              </td>
              <td>
                触　{{ format(a.started)
                }}<small
                  >归　<span>{{
                    a.reason === '任务结束' ? '任务结束时未归队' : a.ended ? format(a.ended) : '偏离中'
                  }}</span></small
                >
              </td>
              <td>
                <span class="badge" :data-state="a.status">{{ a.status }}</span>
              </td>
              <td>
                {{ a.handledAt ? a.handledBy + ' · ' + format(a.handledAt).slice(0, -3) : '—'
                }}<small class="clip-cell" :title="a.note">{{ a.note || '—' }}</small>
              </td>
              <td>
                <button class="link" @click="edit(a)">{{ a.handledAt ? '更新备注' : '确认 / 完结' }}</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!rows.length" class="empty">暂无匹配告警</p>
      <Pager v-model:page="page" :total="rows.length" />
    </section>
    <div class="overlay" v-if="selected" @click.self="selected = undefined">
      <form class="dialog" @submit.prevent="submit">
        <div class="row">
          <h2>{{ selected.handledAt ? '更新处置备注' : '确认并完结告警' }}</h2>
          <button type="button" aria-label="关闭" class="ml-auto" @click="selected = undefined"><X /></button>
        </div>
        <div class="incident-info">
          <b>{{ tasks.get(selected.taskId)?.code }} · {{ tasks.get(selected.taskId)?.line.name }}</b>
          <p>
            {{ tasks.get(selected.taskId)?.bus }}　{{ tasks.get(selected.taskId)?.driver }} ·
            {{ tasks.get(selected.taskId)?.phone }}
          </p>
          <p>最大偏离 {{ selected.peak }} m · 阈值 {{ selected.threshold }} m</p>
          <p>{{ selected.reason || '车辆仍偏离中，完结处置后继续监测位置。' }}</p>
          <RouterLink class="link" :to="'/tasks/' + selected.taskId + '?time=' + selected.started"
            ><MapPinned />查看告警轨迹</RouterLink
          >
        </div>
        <label
          >处置备注<textarea
            class="incident-note"
            rows="4"
            v-model.trim="note"
            maxlength="500"
            placeholder="记录联系司机的情况、偏离原因及处理结果"
          ></textarea>
        </label>
        <p v-if="error" class="red">{{ error }}</p>
        <div class="row justify-end">
          <button class="outlineBtn" type="button" @click="selected = undefined">取消</button>
          <button class="primary" :disabled="busy">
            <CheckCheck />{{ selected.handledAt ? '保存备注' : '确认完结' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
