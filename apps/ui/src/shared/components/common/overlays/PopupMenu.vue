<template>
  <Teleport to="body">
    <Transition name="menu-pop" @before-leave="raiseLeaveLayer" @after-leave="emit('after-leave')">
      <!-- v-if 只在打开或离场过渡期间挂载，避免每个业务实例长期留下隐藏 host 占位。 -->
      <div v-if="show" ref="popupRef" class="popup-menu-host" :class="[popupClass, { 'popup-menu-host--transparent': transparent, 'popup-menu-host--animated-blur': animatedBlur }]" :style="transparent ? { ...popupStyle, padding: 0, border: 0, background: 'transparent', boxShadow: 'none' } : popupStyle" @mousedown.stop @click.stop @contextmenu.prevent>
        <slot />
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import { nextZ, registerPopover, TOP_Z } from '@/composables/core/windowz'

const props = defineProps({
  show: { type: Boolean, default: false },
  anchor: { type: Object as PropType<HTMLElement | null>, default: null },
  popupClass: { type: String, default: '' },
  transparent: { type: Boolean, default: false },
  animatedBlur: { type: Boolean, default: false },
  placement: { type: String as PropType<'bottom' | 'top' | 'auto'>, default: 'bottom' },
  position: { type: Object as PropType<{ x: number; y: number } | null>, default: null },
  centered: { type: Boolean, default: false },
  horizontalAlign: { type: String as PropType<'start' | 'center'>, default: 'center' },
  matchAnchorWidth: { type: Boolean, default: false },
  style: { type: Object as PropType<Record<string, string | number | undefined>>, default: () => ({}) },
})
const emit = defineEmits<{ 'after-leave': [] }>()
const popupRef = ref<HTMLElement | null>(null)
const popupZ = ref(0)
const popupStyle = ref<Record<string, string | number | undefined>>({ position: 'fixed' })
let unregister: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null

function setPopupZ(z: number) {
  popupZ.value = z
  popupStyle.value = { ...popupStyle.value, zIndex: z }
  if (popupRef.value) popupRef.value.style.zIndex = String(z)
}

// 离场第一帧就提升层级，避免过渡 class 尚未生效时短暂落到宿主面板后面。
function raiseLeaveLayer(el: Element) {
  const node = el as HTMLElement
  setPopupZ(100001)
  // Transition 钩子执行到下一次渲染前，直接写 DOM，避免离场第一帧仍沿用旧 z-index。
  node.style.zIndex = '100001'
}

function raiseBeforeAnchorInteraction(event: MouseEvent) {
  if (!props.show || !props.anchor?.contains(event.target as Node)) return
  setPopupZ(100001)
}

function position() {
  const rect = props.anchor?.getBoundingClientRect()
  if (props.centered || props.position) {
    const width = popupRef.value?.offsetWidth ?? 0
    const height = popupRef.value?.offsetHeight ?? 0
    const abovePoint = !props.centered && props.placement === 'top'
    const x = props.centered ? (window.innerWidth - width) / 2 : props.position!.x - (abovePoint ? width / 2 : 0)
    const y = props.centered ? (window.innerHeight - height) / 2 : props.position!.y - (abovePoint ? height + 8 : 0)
    const left = Math.max(6, Math.min(x, window.innerWidth - width - 6))
    const top = Math.max(6, Math.min(y, window.innerHeight - height - 6))
    popupStyle.value = { ...popupStyle.value, minWidth: undefined, ...props.style, left: `${left}px`, top: `${top}px`, zIndex: popupZ.value || nextZ() }
    return
  }
  if (!rect) return
  const measuredWidth = popupRef.value?.offsetWidth || rect.width
  const anchorWidth = props.matchAnchorWidth ? Math.min(rect.width, Math.max(0, window.innerWidth - 12)) : undefined
  const popupWidth = anchorWidth ?? (props.placement === 'bottom' ? Math.max(rect.width, measuredWidth) : measuredWidth)
  const popupHeight = popupRef.value?.offsetHeight || 0
  const rawLeft = props.horizontalAlign === 'center'
    ? rect.left + (rect.width - popupWidth) / 2
    : rect.left
  const placeAbove = props.placement === 'top' || (
    props.placement === 'auto' && rect.bottom + 5 + popupHeight > window.innerHeight - 6
  )
  const rawTop = placeAbove
    ? rect.top - popupHeight - 8
    : rect.bottom + 5
  const left = Math.max(6, Math.min(rawLeft, window.innerWidth - popupWidth - 6))
  // 内容超过一屏时 innerHeight - popupHeight - 6 是负值，会把弹层推到视口外；
  // host 已有 max-height 兜底，这里再钳一手保证永远留在视口内。
  const top = props.placement === 'top'
    ? Math.max(6, rawTop)
    : Math.max(6, Math.min(rawTop, window.innerHeight - popupHeight - 6))
  popupStyle.value = {
    ...popupStyle.value, ...props.style, left: `${left}px`, top: `${top}px`,
    width: anchorWidth === undefined ? props.style.width : `${anchorWidth}px`,
    minWidth: anchorWidth === undefined && props.placement === 'bottom' ? `${rect.width}px` : undefined,
    zIndex: popupZ.value || nextZ(),
  }
}
function refresh() { void nextTick(position) }
function observePopupSize() {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (!popupRef.value || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver(() => refresh())
  resizeObserver.observe(popupRef.value)
  if (props.anchor) resizeObserver.observe(props.anchor)
}
watch(() => props.style, (value, oldValue) => {
  const next = { ...popupStyle.value, ...value }
  for (const key of ['top', 'bottom', 'left', 'right', 'width', 'minWidth', 'transformOrigin']) {
    if (oldValue && key in oldValue && !(key in value)) delete next[key]
  }
  popupStyle.value = next
  if (props.show) refresh()
}, { deep: true })
watch(() => [props.anchor, props.position, props.placement, props.centered, props.horizontalAlign, props.matchAnchorWidth], () => {
  if (props.show) refresh()
})
watch(() => props.anchor, () => { if (props.show) void nextTick(observePopupSize) })
watch(() => props.show, value => {
  unregister?.(); unregister = value ? registerPopover(setPopupZ) : null
  if (value) {
    popupZ.value = nextZ()
    popupStyle.value = { ...popupStyle.value, ...props.style, zIndex: popupZ.value }
    refresh()
    void nextTick(observePopupSize)
  } else {
    popupZ.value = TOP_Z + 1
    resizeObserver?.disconnect()
    resizeObserver = null
  }
  // show 关闭时先于 DOM patch 提升当前节点，避免点击空白路径在 before-leave 前被宿主面板盖住。
  if (!value && popupRef.value) {
    setPopupZ(100001)
  }
}, { immediate: true })
onMounted(() => { document.addEventListener('mousedown', raiseBeforeAnchorInteraction, true); window.addEventListener('resize', refresh); window.addEventListener('scroll', refresh, true) })
onBeforeUnmount(() => { unregister?.(); resizeObserver?.disconnect(); document.removeEventListener('mousedown', raiseBeforeAnchorInteraction, true); window.removeEventListener('resize', refresh); window.removeEventListener('scroll', refresh, true) })
defineExpose({ contains: (target: Node) => !!popupRef.value?.contains(target), element: () => popupRef.value })
</script>

<style scoped>
/* 内容超过一屏时限制在视口内并内部滚动（如模型列表 7000px+），否则定位钳位会把
   弹层整个推到视口外且无法滚动查看；transparent 变体同样受此兜底。 */
.popup-menu-host { max-height: calc(100dvh - 12px); overflow-y: auto; overscroll-behavior: contain; padding: var(--popup-surface-padding); border: 1px solid var(--popup-surface-border); border-radius: var(--popup-surface-radius); background: var(--popup-surface-bg); box-shadow: var(--popup-surface-shadow), inset 0 1px 0 var(--popup-surface-highlight); backdrop-filter: var(--popup-surface-blur); -webkit-backdrop-filter: var(--popup-surface-blur); }
:global(.popup-menu-host.popup-menu-host--transparent) { padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; backdrop-filter: none; -webkit-backdrop-filter: none; overflow: visible; }
/* 动画期间宿主参与合成，结束后由内部 surface 独自绘制模糊。 */
:global(.popup-menu-host--transparent.popup-menu-host--animated-blur:is(.menu-pop-enter-active, .menu-pop-leave-active)) { border-radius: var(--popup-surface-radius); backdrop-filter: var(--popup-surface-blur); -webkit-backdrop-filter: var(--popup-surface-blur); }
:global(.popup-menu-host.menu-pop-leave-active) { z-index: 100001 !important; }
</style>
