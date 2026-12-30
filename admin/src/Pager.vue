<script setup lang="ts">
import { computed, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { PAGE_SIZE } from './pagination'
const props = defineProps<{ total: number }>()
const page = defineModel<number>('page', { required: true })
const last = computed(() => Math.max(1, Math.ceil(props.total / PAGE_SIZE)))
watch(last, (n) => (page.value = Math.min(n, page.value)))
</script>
<template>
  <div class="bar pager">
    <span>共 {{ total }} 条</span>
    <span>每页 {{ PAGE_SIZE }} 条</span>
    <button aria-label="上一页" :disabled="page <= 1" @click="page--"><ChevronLeft /></button>
    <b>{{ page }}</b><span>/ {{ last }}</span>
    <button aria-label="下一页" :disabled="page >= last" @click="page++"><ChevronRight /></button>
  </div>
</template>
