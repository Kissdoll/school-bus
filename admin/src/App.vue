<script setup lang="ts">
import { onMounted, ref } from 'vue'
import {
  BusFront,
  UserRound,
  LockKeyhole,
  ArrowRight,
  Smartphone,
  Monitor,
  Eye,
  EyeOff,
} from 'lucide-vue-next'
import { api, useStore, info, phone, key, pages, driverLink } from './store'
const store = useStore()
const homeLink = import.meta.env.BASE_URL
const ready = ref(false),
  busy = ref(false),
  show = ref(false),
  error = ref('')
const username = ref(''),
  password = ref('')
async function init() {
  try {
    store.demo = (await api.get('/health')).data.demo
    if (localStorage.getItem(key)) await store.enter((await api.get('/me')).data)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    ready.value = true
  }
}
async function login() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const { data } = await api.post('/login', { username: username.value, password: password.value })
    localStorage.setItem(key, data.token)
    await store.enter(data.user)
    password.value = ''
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
function quick(name: string) {
  username.value = name
  password.value = 'Bus@2027'
  login()
}
onMounted(init)
</script>
<template>
  <div v-if="info" role="status" class="toast">{{ info }}</div>
  <div v-if="!ready" class="grid place-items-center h-screen">正在连接校途…</div>
  <RouterView v-else-if="store.user" />
  <div v-else class="login" :class="{ handset: phone }">
    <div class="intro">
      <div class="brand">
        <span><BusFront /></span>校途
      </div>
      <div class="lead">
        <h1>校车接送任务管理系统</h1>
        <p>从首站出发，到平安抵达。</p>
      </div>
      <svg class="journey" viewBox="0 0 720 380" fill="none">
        <path
          d="M-10 350 C100 360 90 208 200 214 S294 276 381 216 S390 114 480 106 L590 106 Q660 106 662 25"
          stroke="#95edd3"
          stroke-width="8"
        />
        <path
          d="M-10 350 C100 360 90 208 200 214 S294 276 381 216 S390 114 480 106 L590 106 Q660 106 662 25"
          stroke="white"
          stroke-dasharray="6 10"
          stroke-width="2"
        />
        <g fill="#12866d" stroke="white" stroke-width="6">
          <circle cx="170" cy="216" r="11" />
          <circle cx="480" cy="106" r="11" />
          <circle cx="660" cy="40" r="11" />
        </g>
        <g transform="translate(361 225) rotate(-27)">
          <rect x="-32" y="-32" width="64" height="64" rx="22" fill="#ffbe45" />
          <BusFront x="-20" y="-20" width="40" height="40" color="#113c34" />
        </g>
      </svg>
    </div>
    <main>
      <form @submit.prevent="login">
        <div class="brand">
          <span><BusFront /></span>校途
        </div>
        <h1>{{ phone ? '司机登录' : '管理员登录' }}</h1>
        <p class="muted mb-8">登录校途，{{ phone ? '查看并执行接送任务' : '进入校车调度工作台' }}</p>
        <label
          >登录账号
          <div class="field">
            <UserRound /><input
              v-model="username"
              placeholder="请输入账号"
              autocomplete="username"
              required
            /></div
        ></label>
        <label
          >密码
          <div class="field">
            <LockKeyhole /><input
              v-model="password"
              :type="show ? 'text' : 'password'"
              placeholder="请输入密码"
              autocomplete="current-password"
              required
            /><button type="button" aria-label="显示或隐藏密码" @click="show = !show">
              <EyeOff v-if="show" /><Eye v-else />
            </button></div
        ></label>
        <p v-if="error" class="red mb-2">{{ error }}</p>
        <button class="primary w-full" :disabled="busy">{{ busy ? '登录中…' : '登录' }}<ArrowRight /></button>
        <div v-if="store.demo" class="quick">
          <p>演示账号 · 一键登录</p>
          <button
            v-for="name in phone ? ['driver1', 'driver2'] : ['admin']"
            type="button"
            class="outlineBtn"
            @click="quick(name)"
          >
            {{ name === 'admin' ? '调度管理员' : name === 'driver1' ? '周明远' : '林晓峰' }} · {{ name }}
          </button>
        </div>
        <a class="switch" :href="phone ? homeLink : driverLink"
          ><Monitor v-if="phone" /><Smartphone v-else />{{ phone ? '进入管理端' : '进入司机端' }}</a
        >
      </form>
    </main>
  </div>
</template>
