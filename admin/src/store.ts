import { defineStore } from 'pinia'
import { ref } from 'vue'
import axios from 'axios'
declare module 'axios' {
  interface AxiosRequestConfig {
    silent?: boolean
  }
}
import type { Task, Profile, Person, Bus, Line, Alert, Detail } from '../../shared/model'
export const pages = import.meta.env.MODE === 'pages'
export const phone = pages
  ? new URLSearchParams(location.search).has('driver')
  : location.pathname.startsWith('/driver')
export const driverLink = pages ? import.meta.env.BASE_URL + '?driver=1' : '/driver'
export const key = (pages ? 'school-bus:preview:' : '') + (phone ? 'driverSession' : 'adminSession')
export const api = axios.create({ baseURL: '/api', timeout: 42000 })
if (import.meta.env.MODE === 'pages') {
  api.defaults.adapter = async (config) => (await import('../pages/api')).adapter(config)
}
export const info = ref('')
let timer = 0
export function notify(message: string) {
  info.value = message
  clearTimeout(timer)
  timer = window.setTimeout(() => (info.value = ''), 3700)
}
api.interceptors.request.use((req) => {
  req.headers.Authorization = 'Bearer ' + localStorage.getItem(key)
  return req
})
api.interceptors.response.use(
  (r) => r,
  (e) => {
    if (e.response?.status === 401 && e.config.url != '/login') {
      localStorage.removeItem(key)
      useStore().user = null
    }
    const message = e.response?.data?.message || '网络连接失败，请检查服务'
    if (!e.config?.silent) notify(message)
    return Promise.reject(new Error(message))
  },
)
export const useStore = defineStore('bus', () => {
  const user = ref<Profile | null>(null),
    demo = ref(false)
  const tasks = ref<Task[]>([]),
    alerts = ref<Alert[]>([])
  const drivers = ref<Person[]>([]),
    buses = ref<Bus[]>([]),
    routes = ref<Line[]>([])
  const now = ref(Date.now())
  let generation = 0
  async function refresh() {
    const version = ++generation
    const [list, incidents] = await Promise.all([
      api.get<Task[]>('/tasks'),
      phone ? null : api.get<Alert[]>('/alerts'),
    ])
    if (version !== generation) return
    tasks.value = list.data
    now.value = Date.now()
    if (incidents) alerts.value = incidents.data
  }
  async function catalog() {
    const { data } = await api.get('/catalog')
    drivers.value = data.drivers
    buses.value = data.buses
    routes.value = data.routes
  }
  async function enter(profile: Profile) {
    if (profile.role !== (phone ? 'driver' : 'admin')) {
      await logout()
      throw new Error(phone ? '请使用司机账号' : '请使用管理员账号')
    }
    await Promise.all([refresh(), phone ? null : catalog()])
    user.value = profile
  }
  async function logout() {
    try {
      await api.post('/logout')
    } finally {
      localStorage.removeItem(key)
      user.value = null
      tasks.value = []
      generation++
      location.hash = ''
    }
  }
  return { user, demo, tasks, alerts, drivers, buses, routes, now, refresh, catalog, enter, logout }
})
export async function loadDetail(id: number, old?: Detail) {
  const after = old?.id === id ? old.track.at(-1)?.id : 0
  const { data } = await api.get<Detail>('/tasks/' + id, { params: { after } })
  if (after && old) data.track = [...old.track, ...data.track]
  return data
}
