<script setup lang="ts">
import { ref } from 'vue'
import type { Ink } from '../../shared/model'
const ink = defineModel<Ink>({ required: true })
const props = defineProps<{ readonly?: boolean }>()
const surface = ref<SVGSVGElement>()
let pointer = -1
function draw(e: PointerEvent, start = false) {
  if (props.readonly || !e.isPrimary) return
  if (start) {
    pointer = e.pointerId
    surface.value!.setPointerCapture(pointer)
    ink.value.push([])
  }
  if (e.pointerId !== pointer) return
  const r = surface.value!.getBoundingClientRect()
  const clamp = (v: number) => +Math.min(1, Math.max(0, v)).toFixed(4)
  ink.value.at(-1)!.push([clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)])
}
</script>
<template>
  <svg
    ref="surface"
    viewBox="0 0 600 300"
    class="ink"
    @pointerdown="draw($event, true)"
    @pointermove="draw($event)"
    @lostpointercapture="pointer = -1"
    @pointerup="pointer = -1"
  >
    <text v-if="!ink.length" x="300" y="156" text-anchor="middle" fill="#aab5c6" font-size="26">
      请在此处手写签名
    </text>
    <polyline
      v-for="(s, i) in ink"
      :key="i"
      :points="s.map(([x, y]) => x * 600 + ',' + y * 300).join(' ')"
      fill="none"
      stroke="#192c4a"
      stroke-width="4"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
