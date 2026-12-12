<template>
  <!-- 画布便签直接复用 NoteCard.vue 本体——跟笔记页时间流里的便签走同一份显示/编辑逻辑
       （标题+分割线+正文、展开/收起、富文本编辑器、待办勾选、自定义颜色），不再各写一套。
       这层壳只负责画布特有的东西：世界坐标定位、拖拽、建立关联的连接点。 -->
  <div
    class="canvas-note-wrap"
    :class="{ tombstone: !!item.node.deletedAt, 'is-resizing': isResizing }"
    :style="stickerStyle"
    :data-node-id="item.nodeId"
    @pointerdown.stop="onPointerDown"
    @mouseenter="onPointerEnter"
    @mouseleave="onPointerLeave"
  >
    <!-- 连接点现在渲染在 NoteCard.vue 内部（canvasMode 才有），不是这层壳的兄弟节点——
         拖拽克隆走的是 cloneNode(true)，只会拷贝 NoteCard 自己的子树；连接点若留在壳上
         （NoteCard 的兄弟），飞的克隆体里根本不含它，画面上看起来"便签抛出去的时候没有
         连接点，其它卡片都有"，松手落地那一刻壳上真实的连接点（z-index 比克隆低）又会被
         尚未淡出的克隆体正面盖住，变成"连接点飞到克隆后面"——两个反馈根子都在这，挪进
         NoteCard 内部后连接点就是克隆的真子集，跟其它三种卡片同样的路数。 -->
    <NoteCard
      ref="cardRef"
      class="canvas-note-card"
      :note="item.node"
      :editing="editing"
      :highlight="false"
      :conflict="conflict"
      :canvas-mode="true"
      :scale="scale"
      :canvas-height="renderedSize.h"
      :connecting="connecting"
      :connection-target-side="connectionTargetSide"
      @edit="conflict = false; editing = true"
      @close="editing = false"
      :persist-draft="onSaveMd"
      @delete="emit('remove', item)"
      @color="onColor"
      @toggle-task="onToggleTask"
      @connect-drag-start="(e, side) => emit('connectDragStart', e, side)"
    />
    <div class="canvas-note-resize-handles">
      <span v-for="handle in resizeHandles" :key="handle" class="canvas-note-resize-handle" :class="`is-${handle}`" @pointerdown.stop.prevent="startResize($event, handle)" />
      <template v-for="handle in resizeSideHandles" :key="handle">
        <span class="canvas-note-resize-handle" :class="[`is-${handle}`, `is-${handle}-top`]" @pointerdown.stop.prevent="startResize($event, handle)" />
        <span class="canvas-note-resize-handle" :class="[`is-${handle}`, `is-${handle}-bottom`]" @pointerdown.stop.prevent="startResize($event, handle)" />
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import { toggleTaskInMd } from '@/composables/mind/useMindEditor'
import { useMindRuntimeObject } from '@/composables/mind/useMindRuntimeObject'
import { mindCanvasObjectId } from '@/interaction/runtime/canvas'
import { CANVAS_NOTE_SIZE, itemSize } from '@/composables/mind/useMindCanvas'
import { MindConflictError, useMindStore } from '@/stores/mind'
import { showAppError } from '@/composables/core/useAppToast'
import type { MindCanvasItem } from '@/services/api'
import NoteCard from './NoteCard.vue'

const props = defineProps({
  item: { type: Object as PropType<MindCanvasItem>, required: true },
  connecting: { type: Boolean, default: false },
  connectionTargetSide: { type: String as PropType<'left' | 'right' | null>, default: null },
  screenToWorld: { type: Function as PropType<(clientX: number, clientY: number) => { x: number; y: number }>, required: true },
  // 画布相机当前缩放（MindCanvas.vue 的 camera.scale）——拖拽克隆脱离 .canvas-world 的
  // transform:scale 祖先后的视觉补偿由画布 Surface camera 统一提供给 Runtime。
  scale: { type: Number, default: 1 },
})
const emit = defineEmits<{
  (e: 'remove', item: MindCanvasItem): void
  (e: 'connectDragStart', event: PointerEvent, side: 'left' | 'right'): void
  (e: 'hover', item: MindCanvasItem, hovering: boolean): void
  (e: 'measured', item: MindCanvasItem, size: { w: number; h: number }): void
}>()

const store = useMindStore()

// 画布便签始终使用明确的有效尺寸，避免拖拽落地动画隐藏卡片时，wrap 因 auto 高度塌陷，
// 让连接点或缩放手柄瞬间跳位。尺寸由默认值、Agent 参数或边缘拖拽共同决定。
type ResizeHandle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
const resizeHandles: ResizeHandle[] = ['n', 'ne', 'se', 's', 'sw', 'nw']
const resizeSideHandles: Array<'e' | 'w'> = ['e', 'w']
const resizePreview = ref<{ x: number; y: number; w: number; h: number } | null>(null)
const isResizing = ref(false)
const renderedSize = computed(() => resizePreview.value ?? { ...itemSize(props.item), x: props.item.x, y: props.item.y })
const stickerStyle = computed(() => {
  const style: Record<string, string> = { left: `${renderedSize.value.x}px`, top: `${renderedSize.value.y}px`, width: `${renderedSize.value.w}px`, height: `${renderedSize.value.h}px`, zIndex: `${props.item.z}` }
  return style
})

const editing = ref(false)
const conflict = ref(false)
// 关系线与连接点不能只看浏览器的 :hover：编辑态会主动撤掉卡片的 hover-card-fx，鼠标却仍
// 在卡片内。把「视觉上允许 hover」收成同一状态源，进入编辑立即熄灭，退出时若鼠标未移开则
// 自然恢复，连线端点、圆点和卡片抬起不会再各走各的。
const pointerHover = ref(false)
const interactionHover = computed(() =>
  pointerHover.value && !editing.value && !props.item.node.deletedAt,
)
function onPointerEnter() {
  pointerHover.value = true
}
function onPointerLeave() { pointerHover.value = false }
watch(interactionHover, hovering => emit('hover', props.item, hovering), { immediate: true })

const cardRef = ref<InstanceType<typeof NoteCard> | null>(null)
function noteCardEl() {
  return cardRef.value?.rootEl ?? null
}
let cardResizeObserver: ResizeObserver | null = null
function emitMeasuredSize() {
  const card = noteCardEl()
  if (!card || !card.isConnected) return
  const rect = card.getBoundingClientRect()
  if (rect.width < 10 || rect.height < 10) return
  const scale = props.scale || 1
  // wrap 的 left/top/width/height 都是世界坐标（外层 .canvas-world 自带 camera.scale 的
  // transform），所以 ResizeObserver 的屏幕像素需要除以 scale 后再回报。
  emit('measured', props.item, { w: rect.width / scale, h: rect.height / scale })
}
function observeCard() {
  cardResizeObserver?.disconnect()
  const card = noteCardEl()
  if (!card) return
  cardResizeObserver = new ResizeObserver(emitMeasuredSize)
  cardResizeObserver.observe(card)
  emitMeasuredSize()
}
let resizeState: { handle: ResizeHandle; pointerId: number; startX: number; startY: number; start: { x: number; y: number; w: number; h: number } } | null = null
function startResize(event: PointerEvent, handle: ResizeHandle) {
  if (event.button !== 0 || props.item.node.deletedAt) return
  isResizing.value = true
  resizeState = { handle, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, start: { ...renderedSize.value } }
  window.addEventListener('pointermove', onResizeMove)
  window.addEventListener('pointerup', finishResize)
  window.addEventListener('pointercancel', finishResize)
}
function onResizeMove(event: PointerEvent) {
  const state = resizeState
  if (!state || event.pointerId !== state.pointerId) return
  event.preventDefault()
  const dx = (event.clientX - state.startX) / (props.scale || 1)
  const dy = (event.clientY - state.startY) / (props.scale || 1)
  const { handle, start } = state
  let { x, y, w, h } = start
  if (handle.includes('e')) w = Math.min(CANVAS_NOTE_SIZE.max.w, Math.max(CANVAS_NOTE_SIZE.min.w, start.w + dx))
  if (handle.includes('s')) h = Math.min(CANVAS_NOTE_SIZE.max.h, Math.max(CANVAS_NOTE_SIZE.min.h, start.h + dy))
  if (handle.includes('w')) {
    const nextW = Math.min(CANVAS_NOTE_SIZE.max.w, Math.max(CANVAS_NOTE_SIZE.min.w, start.w - dx))
    x = start.x + start.w - nextW
    w = nextW
  }
  if (handle.includes('n')) {
    const nextH = Math.min(CANVAS_NOTE_SIZE.max.h, Math.max(CANVAS_NOTE_SIZE.min.h, start.h - dy))
    y = start.y + start.h - nextH
    h = nextH
  }
  resizePreview.value = { x, y, w, h }
  emit('measured', props.item, { w, h })
}
async function finishResize(event: PointerEvent) {
  const state = resizeState
  if (!state || event.pointerId !== state.pointerId) return
  window.removeEventListener('pointermove', onResizeMove)
  window.removeEventListener('pointerup', finishResize)
  window.removeEventListener('pointercancel', finishResize)
  resizeState = null
  isResizing.value = false
  const next = resizePreview.value
  if (!next) return
  try {
    await store.updateCanvasItem(props.item.id, { x: next.x, y: next.y, w: next.w, h: next.h })
    resizePreview.value = null
  } catch (error) {
    resizePreview.value = null
    showAppError(error)
  }
}
onMounted(() => nextTick(observeCard))
// NoteCard 编辑/预览切换、展开/收起、字数变化都会改高度，同一个 ResizeObserver 全部接住，
// 不用像宽度那样另外挂 watch。
watch(() => props.scale, () => nextTick(emitMeasuredSize))
onBeforeUnmount(() => {
  cardResizeObserver?.disconnect()
  window.removeEventListener('pointermove', onResizeMove)
  window.removeEventListener('pointerup', finishResize)
  window.removeEventListener('pointercancel', finishResize)
  isResizing.value = false
  emit('hover', props.item, false)
})

async function onSaveMd(md: string, version?: number) {
  try {
    const updated = await store.updateCanvasNote(props.item.nodeId, { contentMd: md }, version)
    conflict.value = false
    return updated?.version ?? false
  } catch (e) {
    if (e instanceof MindConflictError) {
      conflict.value = true
      await store.loadCanvas(props.item.canvasId).catch(() => {})
    }
    return false as const
  }
}
async function onToggleTask(idx: number) {
  await onSaveMd(toggleTaskInMd(props.item.node.contentMd, idx))
}
async function onColor(color: string | null) {
  try {
    await store.updateCanvasNote(props.item.nodeId, { color })
  } catch (e) {
    // updateCanvasNote 现在加了乐观更新——UI 已经先按新色显示了，如果 PATCH 失败
    // 还要静默吞掉，用户就会看到「点了变色但其实没存上」的不一致。把错误交给全局
    // toast 提示，同时让用户能感知到这次改动需要重试或刷新。MindConflictError 也
    // 走这里（409 在 store 层抛），跟 updateNote 路径同款处理。
    showAppError(e)
  }
}

// 点便签本体进编辑态、点标题/正文里的待办/引用/展开按钮等都是 NoteCard 自己处理
// （见其 onBodyClick/startEditAt），这里的拖拽只处理"按住越过阈值"的真正拖拽；
// NoteCard 内部所有可交互元素都挂了 @pointerdown.stop，不会被这层拖拽阈值判定抢走。
const { onPointerDown } = useMindRuntimeObject({
  objectId: () => mindCanvasObjectId(props.item),
  element: noteCardEl,
})
</script>

<style scoped>
.canvas-note-wrap { position: absolute; box-sizing: border-box; }
.canvas-note-wrap.is-resizing :deep(.note-card) { transition: none; }
.canvas-note-resize-handles { position: absolute; inset: 0; z-index: 4; pointer-events: none; }
.canvas-note-resize-handle { position: absolute; pointer-events: auto; touch-action: none; }
.canvas-note-resize-handle.is-n, .canvas-note-resize-handle.is-s { left: 12px; right: 12px; height: 8px; cursor: ns-resize; }
.canvas-note-resize-handle.is-n { top: -4px; }
.canvas-note-resize-handle.is-s { bottom: -4px; }
.canvas-note-resize-handle.is-e, .canvas-note-resize-handle.is-w { width: 8px; cursor: ew-resize; }
.canvas-note-resize-handle.is-e { right: -4px; }
.canvas-note-resize-handle.is-w { left: -4px; }
.canvas-note-resize-handle.is-e-top, .canvas-note-resize-handle.is-w-top { top: 12px; bottom: calc(50% + 20px); }
.canvas-note-resize-handle.is-e-bottom, .canvas-note-resize-handle.is-w-bottom { top: calc(50% + 20px); bottom: 12px; }
.canvas-note-resize-handle.is-ne, .canvas-note-resize-handle.is-se, .canvas-note-resize-handle.is-sw, .canvas-note-resize-handle.is-nw { width: 12px; height: 12px; }
.canvas-note-resize-handle.is-ne { top: -6px; right: -6px; cursor: nesw-resize; }
.canvas-note-resize-handle.is-se { right: -6px; bottom: -6px; cursor: nwse-resize; }
.canvas-note-resize-handle.is-sw { left: -6px; bottom: -6px; cursor: nesw-resize; }
.canvas-note-resize-handle.is-nw { left: -6px; top: -6px; cursor: nwse-resize; }
.canvas-note-wrap.tombstone { opacity: .55; filter: grayscale(.45); }
/* NoteCard 自己的静止/悬停阴影跟文件/项目卡已经是同一套语言（见其样式注释），画布场景
   不用再叠一份；"正在建立关联"的虚线描边现在是 global.css 的共用 .connecting 规则，
   这里也不用再单独声明一份。 */

/* 连接点挪进了共用组件 CardAffordances.vue，外观/悬停显形逻辑不再自己抄一份。 */
</style>
