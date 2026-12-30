<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { type Detail, dateTime, stops } from '../../shared/model'
import { loadDetail, useStore } from './store'
import BusMap from './BusMap.vue'
import InkPad from './InkPad.vue'
const props = defineProps<{ id: number }>(),
  store = useStore()
const trip = ref<Detail>(),
  pos = ref(0),
  playing = ref(false)
const time = Number(useRoute().query.time)
const track = computed(() => trip.value?.track.slice(0, pos.value + 1) || [])
const fix = computed(() => track.value.at(-1))
function jump(t: number) {
  const index = trip.value!.track.findIndex((p) => p.time >= t)
  pos.value = Math.max(0, index)
  playing.value = false
}
async function load() {
  const fresh = await loadDetail(props.id, trip.value)
  const initial = !trip.value
  trip.value = fresh
  if (initial || (fresh.status === '进行中' && !time && !playing.value))
    pos.value = Math.max(0, fresh.track.length - 1)
  if (initial && time) jump(time)
}
let poll = 0,
  tick = 0
onMounted(async () => {
  poll = window.setInterval(() => {
    if (trip.value?.status !== '已完成') load().catch(() => {})
  }, 5000)
  tick = window.setInterval(() => {
    if (!playing.value || !trip.value) return
    if (pos.value >= trip.value.track.length - 1) playing.value = false
    else pos.value++
  }, 550)
  await load()
})
onBeforeUnmount(() => {
  clearInterval(poll)
  clearInterval(tick)
})
function play() {
  if (pos.value >= trip.value!.track.length - 1) pos.value = 0
  playing.value = !playing.value
}
</script>
<template>
  <div v-if="trip" class="trip">
    <section class="card trip-view">
      <div class="bar flex-wrap">
        <h2>{{ trip.name }}</h2>
        <span class="badge" :data-state="trip.status">{{ trip.status }}</span><span class="ml-auto muted">{{
          trip.code
        }}</span>
      </div>
      <div class="px-5 pb-4 break-words">
        {{
          stops(trip.line)
            .map((p) => p.name)
            .join(' → ')
        }}
      </div>
      <BusMap class="tripmap" :points="trip.line.points" :road="trip.line.road" :track="track" follow />
      <div class="bar flex-wrap">
        <span v-if="trip.line.road" class="link">● 道路规划路线</span><small v-else>该路线尚未规划</small
        ><span class="text-amber-600">● 实际轨迹</span>
        <span v-if="fix"
          >{{ fix.source === 'demo' ? '模拟' : 'GPS' }} · {{ dateTime(fix.time) }} · 偏离
          {{ fix.distance }} 米</span
        >
        <span
          class="red"
          v-if="trip.status === '进行中' && (!trip.latest || store.now - trip.latest.time > 30000)"
          >定位未更新</span
        >
      </div>
      <div class="bar" v-if="trip.track.length">
        <button class="primary" @click="play">{{ playing ? '暂停' : '回放' }}</button><input
          aria-label="回放进度"
          type="range"
          min="0"
          :max="trip.track.length - 1"
          v-model.number="pos"
          @input="playing = false"
        />{{ pos + 1 }} / {{ trip.track.length }}
      </div>
    </section>
    <section class="card details">
      <div class="detail-body">
        <h2>{{ trip.bus }} · {{ trip.driver }}</h2>
        <dl class="trip-facts">
          <dt>运行路线</dt>
          <dd>{{ trip.line.name }}</dd>
          <dt>偏离阈值</dt>
          <dd>{{ trip.line.threshold }} 米</dd>
          <template v-if="trip.notes"
            ><dt>任务备注</dt>
            <dd>{{ trip.notes }}</dd></template
          >
        </dl>
        <h3>班次时间</h3>
        <dl class="trip-times">
          <div>
            <dt>计划开始</dt>
            <dd>{{ dateTime(trip.start) }}</dd>
          </div>
          <div>
            <dt>计划结束</dt>
            <dd>{{ dateTime(trip.end) }}</dd>
          </div>
          <div>
            <dt>实际发车</dt>
            <dd>{{ trip.started ? dateTime(trip.started) : '待发车' }}</dd>
          </div>
          <div>
            <dt>实际结束</dt>
            <dd>{{ trip.finished ? dateTime(trip.finished) : '待完成' }}</dd>
          </div>
        </dl>
        <button v-for="a in trip.incidents" class="warning" @click="jump(a.started)">
          偏离 {{ a.peak }} 米 · {{ a.reason || '告警中' }}　定位轨迹
        </button>
        <h3>执行记录</h3>
        <p class="trip-event" v-for="e in trip.events">
          <small>{{ dateTime(e.time) }} · {{ e.actor }}</small
          ><br />{{ e.action }}
        </p>
        <template v-if="trip.signature"
          ><h3>司机签名</h3>
          <InkPad v-model="trip.signature" readonly
        /></template>
      </div>
    </section>
  </div>
</template>
