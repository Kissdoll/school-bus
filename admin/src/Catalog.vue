<script setup lang="ts">
import { pageRows } from './pagination'
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import {
  Search,
  RotateCcw,
  Route,
  Eye,
  EyeOff,
  Plus,
  X,
  ArrowUp,
  ArrowDown,
  Trash2,
  QrCode,
  Download,
} from 'lucide-vue-next'
import { useStore, api, notify } from './store'
import Pager from './Pager.vue'
import Stepper from './Stepper.vue'
import {
  stops,
  type Point,
  type Person,
  type Bus,
  type Line,
  type RoadPlan,
  prefixes,
  resourceCode,
  duties,
  vehicleStates,
  licenses,
  directions,
} from '../../shared/model'
import BusMap from './BusMap.vue'

type Kind = 'drivers' | 'buses' | 'routes'
type Entry = Person | Bus | Line
type Fields = Partial<Person & Bus & Line> & {
  points: Point[]
  code: string
  threshold: number
  duration: number
  seats: number
  password?: string
}
const props = defineProps<{ kind: Kind }>()
const store = useStore()
const label = { drivers: '司机', buses: '校车', routes: '路线' }[props.kind]
const driver = props.kind === 'drivers',
  bus = props.kind === 'buses',
  line = props.kind === 'routes'
const form = ref<Fields | null>(null),
  qr = ref(''),
  qrName = ref(''),
  busy = ref(false),
  error = ref(''),
  visible = ref(false)
const pg = ref(1),
  prefix = prefixes[props.kind]
const filters = { keyword: '', state: '', enabled: '' }
const draft = ref({ ...filters })
const headers = driver
  ? ['工号', '司机姓名 / 账号', '手机号', '驾驶证信息', '执勤状态', '账号状态', '紧急联系人']
  : bus
    ? ['校车编号', '车牌号', '车辆型号', '核载人数', '车辆状态', '车载终端编号', '专属二维码', '备注']
    : ['编号', '路线名称', '方向', '站点 / 途经点', '里程 / 耗时', '偏离阈值', '状态']
const placeholder = driver
  ? '搜索姓名 / 手机号 / 工号 / 驾驶证号'
  : bus
    ? '搜索车牌号 / 编号 / 车型'
    : '搜索路线名称 / 编号 / 起终点'
const options = driver ? duties : bus ? vehicleStates : directions
const rows = computed(() => {
  const { keyword, state, enabled } = draft.value
  const list: Entry[] = store[props.kind]
  return list
    .filter((item) => {
      const info =
        'phone' in item
          ? [item.phone, item.license, item.username]
          : 'points' in item
            ? [item.points[0].name, item.points.at(-1)?.name]
            : [item.vehicleModel, item.terminal]
      const current = 'phone' in item ? item.duty : 'points' in item ? item.direction : item.vehicleState
      return (
        (!state || current === state) &&
        (enabled === '' || String(item.active) === enabled) &&
        [item.name, item.code, ...info].join(' ').toLowerCase().includes(keyword.trim().toLowerCase())
      )
    })
    .reverse()
})
watch(draft, () => (pg.value = 1), { deep: true })
function clear() {
  draft.value = { ...filters }
  pg.value = 1
}
const planned = ref<RoadPlan | null>(null),
  planning = ref(false),
  planError = ref('')
const coordinates = computed(() => form.value?.points.map((p) => [p.lat, p.lng].join(',')).join(';') ?? '')
let timer: number | undefined
let generation = 0
async function replan() {
  const points = form.value?.points
  if (!points || points.length < 2) return
  window.clearTimeout(timer)
  const version = ++generation
  planning.value = true
  planError.value = ''
  try {
    const { data } = await api.post<RoadPlan>('/routes/plan', { points }, { silent: true })
    if (version === generation) planned.value = data
  } catch (e) {
    if (version === generation) planError.value = (e as Error).message
  } finally {
    if (version === generation) planning.value = false
  }
}
onBeforeUnmount(() => {
  window.clearTimeout(timer)
  generation++
})
watch(coordinates, () => {
  if (!line) return
  window.clearTimeout(timer)
  generation++
  planned.value = null
  planning.value = false
  planError.value = ''
  if ((form.value?.points.length ?? 0) >= 2) {
    const saved = store.routes.find((r) => r.id === form.value?.id)
    if (saved?.road && saved.points.map((p) => [p.lat, p.lng].join(',')).join(';') === coordinates.value) {
      planned.value = saved.road
      return
    }
    planning.value = true
    timer = window.setTimeout(replan, 330)
  }
})
function edit(row?: Entry) {
  error.value = ''
  visible.value = false
  const used = new Set(store[props.kind].map((r) => r.code))
  let i = 1
  while (used.has(resourceCode(prefix, i))) i++
  const defaults = {
    active: 1,
    seats: 36,
    code: i <= 999 ? resourceCode(prefix, i) : '',
    licenseType: licenses[0],
    duty: duties[0],
    vehicleState: vehicleStates[0],
    direction: directions[0],
    threshold: 200,
    duration: 30,
  }
  form.value = {
    ...defaults,
    ...row,
    points: row && 'points' in row ? row.points.map((p) => ({ ...p })) : [],
  }
  origin.value = destination.value = ''
}
const origin = ref(''),
  destination = ref('')
function endpoint(last: boolean) {
  return computed({
    get: () => {
      const pts = form.value?.points || []
      return (last ? pts.length > 1 : pts.length > 0)
        ? pts[last ? pts.length - 1 : 0].name
        : (last ? destination : origin).value
    },
    set: (s: string) => {
      const pts = form.value!.points
      if (last ? pts.length > 1 : pts.length > 0) pts[last ? pts.length - 1 : 0].name = s
      else (last ? destination : origin).value = s
    },
  })
}
const first = endpoint(false),
  last = endpoint(true)
async function toggle(row: Person) {
  if (!confirm('确认' + (row.active ? '禁用' : '启用') + '司机账号「' + row.username + '」？')) return
  await api.put('/drivers/' + row.id + '/active', { active: row.active ? 0 : 1 })
  await store.catalog()
  notify(row.active ? '账号已禁用' : '账号已启用')
}
async function save() {
  if (busy.value) return
  busy.value = true
  try {
    const f = form.value!
    if (props.kind === 'routes' && f.points.length < 2) throw new Error('请在地图上至少标出起点和终点')

    const url = '/' + props.kind
    if (f.id) await api.put(url + '/' + f.id, f)
    else await api.post(url, f)
    if (!f.id) clear()
    form.value = null
    await Promise.all([store.catalog(), store.refresh()])
    notify(label + '已保存')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
async function remove(row: Entry) {
  if (!confirm('确认删除“' + row.name + '”？')) return
  await api.delete('/' + props.kind + '/' + row.id)
  await store.catalog()
  pg.value = 1
}
async function showCode(row: Bus) {
  qrName.value = row.code + ' · ' + row.name
  qr.value = (await api.get('/buses/' + row.id + '/qr')).data.image
}
function add(p: Point) {
  const points: Point[] = form.value!.points
  const title = points.length === 0 ? origin.value : destination.value
  if (points.length > 1 && destination.value && points.at(-1)?.name === destination.value)
    points[points.length - 1].name = '站点' + points.length
  points.push({ ...p, name: title || '站点' + (points.length + 1) })
}
function move(i: number, d: number) {
  const pts: Point[] = form.value!.points
  pts.splice(i + d, 0, ...pts.splice(i, 1))
}
</script>
<template>
  <form class="card bar list-tools" @submit.prevent>
    <div class="field">
      <Search /><input
        type="search"
        v-model="draft.keyword"
        :placeholder="placeholder"
        :aria-label="placeholder"
      />
    </div>
    <select v-model="draft.state" :aria-label="driver ? '执勤状态' : bus ? '车辆状态' : '班次方向'">
      <option value="">{{ driver ? '执勤状态' : bus ? '车辆状态' : '班次方向' }}</option>
      <option v-for="s in options" :key="s">{{ s }}</option>
    </select>
    <select v-if="!bus" v-model="draft.enabled" :aria-label="driver ? '账号状态' : '启用状态'">
      <option value="">{{ driver ? '账号状态' : '启用状态' }}</option>
      <option value="1">{{ driver ? '正常' : '启用' }}</option>
      <option value="0">{{ driver ? '禁用' : '停用' }}</option>
    </select>
    <button type="button" class="outlineBtn" @click="clear"><RotateCcw />重置</button>
    <button class="primary ml-auto" type="button" @click="edit()">
      <Plus />{{ line ? '绘制新路线' : '新增' + label }}
    </button>
  </form>
  <section class="card records">
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th v-for="h in headers" :key="h">{{ h }}</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in pageRows(rows, pg)" :key="r.id">
            <td class="code">{{ r.code }}</td>
            <template v-if="'phone' in r">
              <td>
                <strong>{{ r.name }}</strong><small>@{{ r.username }}</small>
              </td>
              <td>{{ r.phone }}</td>
              <td>
                <span class="digits">{{ r.license || '待补充' }}</span><small
                  >准驾 {{ r.licenseType.split('（')[0] || '—' }} · 有效期至
                  {{ r.expiresOn || '待补充' }}</small
                >
              </td>
              <td>
                <span class="badge" :data-state="r.duty">{{ r.duty }}</span>
              </td>
              <td>
                <span class="badge" :data-state="r.active ? '正常' : '禁用'">{{
                  r.active ? '正常' : '禁用'
                }}</span>
              </td>
              <td>
                {{ r.emergency || '—' }}<small v-if="r.emergencyPhone">{{ r.emergencyPhone }}</small>
              </td>
            </template>
            <template v-else-if="'seats' in r">
              <td>
                <b class="plate">{{ r.name }}</b>
              </td>
              <td class="wrap-cell">{{ r.vehicleModel || '待补充' }}</td>
              <td>{{ r.seats }} 座</td>
              <td>
                <span class="badge" :data-state="r.vehicleState">{{ r.vehicleState }}</span>
              </td>
              <td>{{ r.terminal || '—' }}</td>
              <td>
                <button class="link code-btn" @click="showCode(r)"><QrCode />查看 / 下载码</button>
              </td>
              <td>
                <p class="clip-cell" :title="r.notes">{{ r.notes || '—' }}</p>
              </td>
            </template>
            <template v-else>
              <td>
                <strong>{{ r.name }}</strong><small
                  >{{ r.points[0].name }} → {{ r.points.at(-1)?.name }}</small
                >
              </td>
              <td>
                <span class="badge" :data-state="r.direction">{{ r.direction }}</span>
              </td>
              <td>{{ stops(r).length }} 站 / {{ r.points.length }} 点</td>
              <td>
                <b>{{ r.road ? (r.road.meters / 1000).toFixed(2) + ' km' : '待规划' }}</b><small
                  >约 {{ r.duration }} 分钟</small
                >
              </td>
              <td>{{ r.threshold }} m</td>
              <td>
                <span class="badge" :data-state="r.active ? '启用' : '停用'">{{
                  r.active ? '启用' : '停用'
                }}</span>
              </td>
            </template>
            <td>
              <div class="row actions">
                <button class="link" @click="edit(r)">{{ line ? '编辑 / 画线' : '编辑' }}</button>
                <button class="link" v-if="'phone' in r" @click="toggle(r)">
                  {{ r.active ? '禁用' : '启用' }}
                </button>
                <button class="red" @click="remove(r)">删除</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="empty" v-if="!rows.length">暂无匹配{{ label }}</p>
    <Pager :total="rows.length" v-model:page="pg" />
  </section>
  <div class="overlay" v-if="qr" @click.self="qr = ''">
    <div class="dialog text-center">
      <div class="row">
        <h2>校车二维码 · {{ qrName }}</h2>
        <button class="ml-auto" @click="qr = ''"><X /></button>
      </div>
      <img :src="qr" class="w-72 mx-auto" /><a :href="qr" :download="qrName + '.png'" class="primary"
        ><Download />下载二维码</a
      >
    </div>
  </div>

  <div v-if="form" class="overlay" @click.self="form = null">
    <form class="dialog record-form" :class="{ wide: line, person: driver }" @submit.prevent="save">
      <div class="row mb-5">
        <h2>
          {{
            form.id
              ? driver
                ? '编辑司机档案'
                : bus
                  ? '编辑校车信息'
                  : '编辑路线'
              : driver
                ? '新增司机（同步创建司机登录账号）'
                : bus
                  ? '新增校车（自动生成唯一二维码）'
                  : '绘制新路线'
          }}
        </h2>
        <button type="button" class="ml-auto" aria-label="关闭" @click="form = null"><X /></button>
      </div>
      <div class="record-fields" :class="{ paired: driver, thirds: line }">
        <template v-if="driver && !form.id">
          <label
            ><span>登录用户名</span
            ><input
              required
              maxlength="32"
              v-model.trim="form.username"
              placeholder="如 driver17"
              autocomplete="off"
          /></label>
          <label
            ><span>初始密码</span>
            <div class="field">
              <input
                required
                minlength="6"
                maxlength="100"
                v-model="form.password"
                :type="visible ? 'text' : 'password'"
                autocomplete="new-password"
                placeholder="至少 6 位"
              /><button type="button" aria-label="切换密码可见性" @click="visible = !visible">
                <EyeOff v-if="visible" /><Eye v-else />
              </button></div
          ></label>
        </template>
        <label v-if="!line"
          ><span>{{ driver ? '真实姓名' : '车牌号' }}</span
          ><input
            required
            maxlength="36"
            v-model.trim="form.name"
            :placeholder="driver ? '请输入姓名' : '如 鄂A·X1028'"
        /></label>
        <label v-if="driver"
          ><span>手机号</span
          ><input
            required
            type="tel"
            pattern="1[3-9][0-9]{9}"
            maxlength="11"
            v-model="form.phone"
            placeholder="11 位手机号"
        /></label>
        <label
          ><span>{{ label }}{{ driver ? '工号' : '编号' }}</span
          ><input
            required
            :pattern="prefix + '-(?!000)[0-9]{3}'"
            :title="prefix + '-001 至 ' + prefix + '-999'"
            :placeholder="'如 ' + prefix + '-001'"
            v-model="form.code"
            :aria-description="prefix + '-001 至 ' + prefix + '-999'"
        /></label>
        <template v-if="driver">
          <label
            ><span>准驾车型</span
            ><select v-model="form.licenseType" required>
              <option v-for="item in licenses">{{ item }}</option>
            </select></label
          >
          <label
            ><span>驾驶证号</span
            ><input
              required
              pattern="[0-9]{17}[0-9X]"
              title="18 位，末位可为 X"
              v-model="form.license"
              placeholder="请输入驾驶证号码"
          /></label>
          <label><span>证件有效期</span><input type="date" required v-model="form.expiresOn" /></label>
          <label
            ><span>执勤状态</span
            ><select v-model="form.duty">
              <option v-for="item in duties">{{ item }}</option>
            </select></label
          >
          <label v-if="form.id"
            ><span>账号状态</span
            ><select v-model="form.active">
              <option :value="1">正常启用</option>
              <option :value="0">已禁用</option>
            </select></label
          >
          <label><span>紧急联系人</span><input v-model.trim="form.emergency" placeholder="选填" /></label>
          <label
            ><span>紧急电话</span><input type="tel" v-model.trim="form.emergencyPhone" placeholder="选填"
          /></label>
        </template>
        <template v-else-if="bus">
          <label
            ><span>车辆型号</span
            ><input
              required
              maxlength="64"
              v-model.trim="form.vehicleModel"
              placeholder="如 宇通 ZK6729DX 专用校车"
          /></label>
          <label><span>核载座位数</span><Stepper v-model="form.seats" :max="100" /></label>
          <label
            ><span>车辆状态</span
            ><select v-model="form.vehicleState">
              <option v-for="item in vehicleStates">{{ item }}</option>
            </select></label
          >
          <label
            ><span>GPS 终端号</span><input v-model.trim="form.terminal" placeholder="选填，如 GPS-2026-003"
          /></label>
        </template>
        <template v-else>
          <label
            ><span>路线名称</span
            ><input required v-model.trim="form.name" maxlength="36" placeholder="如 南校区早班 3 号线"
          /></label>
          <label
            ><span>班次方向</span
            ><select v-model="form.direction">
              <option v-for="item in directions">{{ item }}</option>
            </select></label
          >
          <label
            ><span>起点名称</span><input required v-model="first" placeholder="自动取首站或手填"
          /></label>
          <label><span>终点名称</span><input required v-model="last" placeholder="自动取末站或手填" /></label>
          <label
            ><span>启用状态</span
            ><select v-model="form.active">
              <option :value="1">启用</option>
              <option :value="0">停用</option>
            </select></label
          >
          <label><span>偏离阈值 (米)</span><Stepper v-model="form.threshold" :max="10000" /></label>
          <label><span>预计耗时 (分)</span><Stepper v-model="form.duration" :max="1440" /></label>
        </template>
        <label :class="{ 'col-span-full': !line }"
          ><span>备注</span
          ><input v-if="line" v-model.trim="form.notes" placeholder="选填路线说明" maxlength="200" /><textarea
            v-else
            v-model.trim="form.notes"
            placeholder="选填"
            rows="2"
            maxlength="200"
          ></textarea>
        </label>
      </div>
      <template v-if="line">
        <div class="row my-4">
          <p class="muted">依次点击站点，系统自动沿道路规划。站名留空可设为途经点。</p>
          <strong class="ml-auto text-sm"
            >{{ planned ? (planned.meters / 1000).toFixed(2) + ' km · ' : '' }}
            {{ form.points.filter((p) => p.name?.trim()).length }} 站 / {{ form.points.length }} 点</strong
          >
        </div>
        <div class="road-tools">
          <Route /><span role="status">{{
            planning
              ? '正在沿道路规划…'
              : planned
                ? planned.source === 'osm'
                  ? '已沿本地道路规划'
                  : '已完成在线驾车规划'
                : planError || '添加至少两个点以规划驾车路线'
          }}</span>
          <button
            type="button"
            class="outlineBtn ml-auto"
            :disabled="form.points.length < 2 || planning"
            @click="replan"
          >
            重新规划
          </button>
        </div>
        <div class="routeEdit">
          <BusMap class="h-96" :points="form.points" :road="planned" edit @pick="add" />
          <div class="overflow-auto max-h-96">
            <p class="empty" v-if="!form.points.length">在左侧地图上标出第一站</p>
            <div v-for="(p, i) in form.points as Point[]" class="point">
              <div class="row">
                {{ i + 1 }}<input v-model="p.name" placeholder="转弯点" />
                <button type="button" aria-label="上移" :disabled="!i" @click="move(i, -1)">
                  <ArrowUp />
                </button>
                <button
                  type="button"
                  aria-label="下移"
                  :disabled="i === form.points.length - 1"
                  @click="move(i, 1)"
                >
                  <ArrowDown />
                </button>
                <button type="button" aria-label="删除点" @click="form.points.splice(i, 1)">
                  <Trash2 />
                </button>
              </div>
              <small>纬度 {{ p.lat.toFixed(6) }}　经度 {{ p.lng.toFixed(6) }}</small>
            </div>
          </div>
        </div>
      </template>
      <p class="red mt-2">{{ error }}</p>
      <div class="row justify-end mt-5">
        <button class="outlineBtn" type="button" @click="form = null">取消</button
        ><button class="primary" :disabled="busy || (line && (!planned || planning))">保存</button>
      </div>
    </form>
  </div>
</template>
