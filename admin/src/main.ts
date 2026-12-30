import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import { phone, key, pages } from './store'
import 'leaflet/dist/leaflet.css'
import './theme.css'
if (pages && !localStorage.getItem(key) && !sessionStorage.getItem(key + ':logout')) {
  localStorage.setItem(key, phone ? 'driver1' : 'admin')
}
if (!pages && phone && location.search.includes('native=1')) {
  const [path, params] = location.hash.split('?')
  const token = new URLSearchParams(params).get('access')
  if (token && /^[a-f0-9]{48}$/.test(token)) {
    localStorage.setItem(key, token)
    history.replaceState({}, '', location.pathname + location.search + path)
  }
}
const entry = phone ? () => import('./Driver.vue') : () => import('./Admin.vue')
const router = createRouter({
  history: createWebHashHistory(),
  routes: [{ path: '/:page?/:id?', component: entry, meta: { requiresAuth: true } }],
})
router.beforeEach((to) => {
  if (to.meta.requiresAuth && !localStorage.getItem(key) && to.path !== '/') return '/'
})
const app = createApp(App)
app.config.errorHandler = (err) => console.error(err)
app.use(createPinia()).use(router).mount('#app')
