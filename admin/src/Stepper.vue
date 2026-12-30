<script setup lang="ts">
import { Minus, Plus } from 'lucide-vue-next'
defineProps<{ max: number }>()
const value = defineModel<number>({ required: true })
</script>
<template>
  <div class="step-control">
    <button type="button" aria-label="减少" :disabled="value <= 1" @click="value--"><Minus /></button>
    <input required type="number" min="1" :max="max" v-model.number="value" />
    <button type="button" aria-label="增加" :disabled="value >= max" @click="value++"><Plus /></button>
  </div>
</template>
