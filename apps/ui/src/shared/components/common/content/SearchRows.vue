<template>
  <div ref="root" :style="{ paddingTop: start * height + 'px', paddingBottom: Math.max(0, items.length - end) * height + 'px' }">
    <div v-for="(item, i) in items.slice(start, end)" :key="start + i" :style="{ height: height + 'px' }">
      <slot :item="item" :index="start + i" />
    </div>
  </div>
</template>

<script setup lang="ts" generic="T">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps<{ items: T[]; height: number; active?: number; resetKey?: string | number }>()
const root = ref<HTMLElement>()
const start = ref(0)
const count = ref(40)
const end = computed(() => start.value + count.value)
let viewport: HTMLElement | null = null
let resize: ResizeObserver | undefined

function measure() {
  if (!root.value || !viewport) return
  const offset = viewport.scrollTop - root.value.offsetTop
  start.value = Math.min(props.items.length, Math.max(0, Math.floor(offset / props.height) - 6))
  count.value = Math.ceil(viewport.clientHeight / props.height) + 14
}

onMounted(() => {
  viewport = root.value?.closest('[data-search-scroll]') ?? null
  if (!viewport) return
  viewport.addEventListener('scroll', measure, { passive: true })
  if (typeof ResizeObserver !== 'undefined') {
    resize = new ResizeObserver(measure)
    resize.observe(viewport)
  }
  measure()
})
onBeforeUnmount(() => {
  viewport?.removeEventListener('scroll', measure)
  resize?.disconnect()
})
watch(() => props.resetKey, (next, prev) => {
  if (viewport && next !== prev) viewport.scrollTop = 0
  measure()
}, { flush: 'post' })
watch([() => props.items, () => props.items.length], ([, nextLen], [, prevLen]) => {
  // 渐进追加新批次时不重置 scrollTop，避免用户滚动查看时被不断拉回顶部。
  if (viewport && nextLen === 0 && prevLen !== 0) viewport.scrollTop = 0
  measure()
}, { flush: 'post' })
watch(() => props.active, index => {
  if (!viewport || !root.value || index === undefined) return
  const top = root.value.offsetTop + index * props.height - viewport.scrollTop
  if (top < 0) viewport.scrollTop += top
  else if (top + props.height > viewport.clientHeight) viewport.scrollTop += top + props.height - viewport.clientHeight
  measure()
}, { flush: 'post' })
</script>
