<template>
  <div v-if="visibleQueue.length" ref="queueEl" class="chat-pending-strip" :class="{ 'is-expanded': expanded, 'is-reordering': queueDrag && !dropSettling }" role="list" :aria-label="t('chatUi.pendingQueue')"
    @dragover="onQueueDragOver" @drop="onQueueDrop">
    <TransitionGroup name="queue-order">
    <div v-for="{ item, index, files } in visibleQueue" :key="`${item.queueId}:${item.key}`" class="chat-pending-item" :class="{ 'is-queue-dragging': !dropSettling && queueDrag?.queueId === item.queueId && queueDrag.key === item.key }" role="listitem" :data-queue-index="index">
      <div class="chat-pending-handle">
        <button v-if="canChangeQueueItem(item)" type="button" class="chat-pending-remove chat-pending-grip"
            :data-queue-key="item.key" :draggable="!queueSaving && !editing" :title="t('chatUi.queueReorder')" :aria-label="t('chatUi.queueReorder')"
            @dragstart="onQueueDragStart($event, index)" @dragend="onQueueDragEnd"
            @keydown.up.prevent="moveQueued(index, index - 1, undefined, true)" @keydown.down.prevent="moveQueued(index, index + 1, undefined, true)">
            <span class="chat-pending-grip-dots" aria-hidden="true"></span>
          </button>
      </div>
      <span class="chat-pending-text" :title="item.text || (files[0] && attachmentName(files[0]))">{{ item.text || (files[0] && attachmentName(files[0])) || item.attachments?.[0]?.name || t('chatUi.pendingQueue') }}</span>
      <div class="chat-pending-controls">
        <button v-if="files.length" type="button" class="chat-pending-attachment"
          :title="attachmentLabel(files)" :aria-label="attachmentLabel(files)"
          :aria-expanded="files.length > 1 ? attachmentMenu?.queueId === item.queueId && attachmentMenu?.key === item.key : undefined"
          @click="openAttachments($event, item, files)">
          <Icon name="file.document" :size="12" />
          <span v-if="files.length > 1">{{ files.length }}</span>
        </button>
        <button v-if="!editing && streaming && !item.steeringRunId && !item.steering && !item.claimed && item.sessionId != null
          && (item.text.trim() || item.references?.length || item.attachments?.length)
          && (!item.attachments?.length || item.attachments.every(attachment => attachment.attach_id))"
          type="button" class="chat-pending-steer" @click="emit('steerQueued', item.queueId, item.key)">
          {{ t('chatUi.steerQueued') }}
        </button>
        <span v-if="item.steeringRunId || item.steering" class="chat-pending-status">{{ t('chatUi.steerAccepted') }}</span>
        <template v-if="editable && canChangeQueueItem(item)">
          <button type="button" class="chat-pending-steer" :disabled="queueSaving || editing" @click="emit('editQueued', item)">{{ t('chatUi.queueEditAction') }}</button>
        </template>
        <button v-if="!item.steeringRunId && !item.steering && !item.claimed" type="button" class="chat-pending-remove" :disabled="editing"
          :title="t('chatUi.removeQueued')" :aria-label="t('chatUi.removeQueued')" @click="emit('removeQueued', item.queueId, item.key)">
          <Icon name="action.close" :size="12" />
        </button>
      </div>
    </div>
    </TransitionGroup>
    <ContextMenu :show="menuFiles.length > 1" :anchor="attachmentMenu?.anchor" compact @close="closeAttachments">
      <div ref="attachmentList">
        <button v-for="(file, index) in menuFiles" :key="index" type="button" class="popup-menu-item"
          :title="canPreview(file) ? t('chat.preview') : t('chat.download')"
          @click="closeAttachments(); props.onOpenFile(file)">
          <Icon name="file.document" :size="14" />
          <span>{{ attachmentName(file) }}</span>
        </button>
      </div>
    </ContextMenu>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ContextMenu from '@/components/common/overlays/ContextMenu.vue'
import Icon from '@/components/common/icons/Icon.vue'
import type { ChatFile, ChatMessage } from '../chatTypes'
import { steeredMessages } from './steeredMessage'
import type { QueuedMessage } from './useChatQueue'
import { attachmentName, canPreview } from '../messages/messageDisplay'

const props = defineProps<{
  pendingQueue: QueuedMessage[]
  editing: boolean
  editable: boolean
  messages: ChatMessage[]
  sessionId: number | null
  expanded: boolean
  streaming: boolean
  onChangeQueued?: (queueId: string, change: import('@gugu/core/agent-sessions').PendingQueueChange) => Promise<boolean>
  onOpenFile: (file: ChatFile) => void
}>()
const emit = defineEmits<{
  editQueued: [item: QueuedMessage]
  removeQueued: [queueId: string, key: number]
  steerQueued: [queueId: string, key: number]
}>()
const { t } = useI18n()
const queueEl = ref<HTMLElement | null>(null)
const queueSaving = ref(false)
const dropSettling = ref(false)
const queueDrag = ref<{
  queueId: string; key: number; order: number[]; slots: Array<{ index: number; center: number }>
} | null>(null)
const queueDropIndex = ref(-1)
const attachmentMenu = ref<{ queueId: string; key: number; anchor: HTMLElement } | null>(null)
const attachmentList = ref<HTMLElement | null>(null)
const displayQueue = computed(() => {
  const rows = props.pendingQueue.map((item, index) => ({ item, index, files: item.attachments.filter(file => !file.unavailable && (file.attach_id || file.file_path)) }))
  const drag = queueDrag.value
  if (!drag || queueDropIndex.value < 0) return rows
  const from = rows.findIndex(({ item }) => item.queueId === drag.queueId && item.key === drag.key)
  if (from < 0) return rows
  const [moving] = rows.splice(from, 1)
  rows.splice(queueDropIndex.value, 0, moving!)
  return rows
})
const visibleQueue = computed(() => {
  if (!displayQueue.value.length) return []
  const delivered = steeredMessages(props.messages)
  return displayQueue.value.filter(({ item }) => item.sessionId !== props.sessionId || !delivered.has(item.key))
})
const menuFiles = computed(() => {
  const menu = attachmentMenu.value
  if (!menu) return []
  return visibleQueue.value.find(({ item }) => item.queueId === menu.queueId && item.key === menu.key)?.files ?? []
})
let removeDragPreview: (() => void) | undefined

function attachmentLabel(files: ChatFile[]) {
  const [file] = files
  if (files.length === 1 && file)
    return `${t(canPreview(file) ? 'chat.preview' : 'chat.download')} · ${attachmentName(file)}`
  return t('pageUi.attachmentNames', { names: files.map(attachmentName).join(', ') })
}

function closeAttachments() {
  if (attachmentList.value?.contains(document.activeElement)) attachmentMenu.value?.anchor.focus()
  attachmentMenu.value = null
}

async function openAttachments(event: MouseEvent, item: QueuedMessage, files: ChatFile[]) {
  if (files.length === 1) {
    props.onOpenFile(files[0]!)
    return
  }
  const anchor = event.currentTarget as HTMLElement
  if (attachmentMenu.value?.anchor === anchor) {
    closeAttachments()
    return
  }
  attachmentMenu.value = { queueId: item.queueId, key: item.key, anchor }
  await nextTick()
  attachmentList.value?.querySelector('button')?.focus()
}

function canChangeQueueItem(item: QueuedMessage) {
  return Boolean(props.onChangeQueued && !item.claimed && !item.steering && !item.steeringRunId)
}
function canMoveQueued(from: number, to: number) {
  return !queueSaving.value && !props.editing && from >= 0 && to >= 0 && from !== to && to < props.pendingQueue.length
    && props.pendingQueue.slice(Math.min(from, to), Math.max(from, to) + 1).every(item => item.queueId === props.pendingQueue[from]?.queueId && canChangeQueueItem(item))
}
async function moveQueued(from: number, to: number, expectedOrder?: number[], restoreFocus = false) {
  if (!canMoveQueued(from, to)) return
  const item = props.pendingQueue[from]!
  const session = props.sessionId
  queueSaving.value = true
  try {
    await props.onChangeQueued?.(item.queueId, { kind: 'move', key: item.key, target: props.pendingQueue[to]!.key,
      expectedOrder: expectedOrder ? [...expectedOrder] : props.pendingQueue.filter(value => value.queueId === item.queueId).map(value => value.key) })
    if (restoreFocus && session === props.sessionId) {
      await nextTick()
      queueEl.value?.querySelector<HTMLButtonElement>(`.chat-pending-grip[data-queue-key="${item.key}"]`)?.focus()
    }
  } finally { queueSaving.value = false }
}
function onQueueDragStart(event: DragEvent, index: number) {
  const item = props.pendingQueue[index]
  const bubble = (event.currentTarget as HTMLElement).closest<HTMLElement>('.chat-pending-item')
  if (!event.dataTransfer || !bubble || !item || !canChangeQueueItem(item) || queueSaving.value || props.editing) {
    event.preventDefault()
    return
  }
  const list = queueEl.value!
  const origin = list.getBoundingClientRect().top - list.scrollTop
  const slots = [...list.querySelectorAll<HTMLElement>('[data-queue-index]')].flatMap(row => {
    const bounds = row.getBoundingClientRect()
    return bounds.height ? [{ index: Number(row.dataset.queueIndex), center: bounds.top + bounds.height / 2 - origin }] : []
  })
  queueDrag.value = { queueId: item.queueId, key: item.key,
    order: props.pendingQueue.filter(value => value.queueId === item.queueId).map(value => value.key), slots }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-gugu-queue-item', String(item.key))
  removeDragPreview?.()
  const bounds = bubble.getBoundingClientRect()
  const offsetX = event.clientX - bounds.left
  const offsetY = event.clientY - bounds.top
  const preview = bubble.cloneNode(true) as HTMLElement
  const style = getComputedStyle(bubble)
  for (const property of Array.from(style)) {
    if (property.startsWith('--')) preview.style.setProperty(property, style.getPropertyValue(property))
  }
  preview.classList.remove('is-queue-dragging')
  preview.classList.add('chat-pending-drag-preview')
  preview.removeAttribute('data-queue-index')
  preview.setAttribute('aria-hidden', 'true')
  preview.inert = true
  preview.style.width = `${bounds.width}px`
  preview.style.fontFamily = style.fontFamily

  const nativeImage = document.createElement('canvas')
  nativeImage.width = nativeImage.height = 1
  nativeImage.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none'
  nativeImage.setAttribute('aria-hidden', 'true')
  document.body.append(nativeImage, preview)
  event.dataTransfer.setDragImage(nativeImage, 0, 0)

  const movePreview = (position: DragEvent) => {
    preview.style.left = `${position.clientX - offsetX}px`
    preview.style.top = `${position.clientY - offsetY}px`
  }
  movePreview(event)
  document.addEventListener('dragover', movePreview, true)
  removeDragPreview = () => {
    document.removeEventListener('dragover', movePreview, true)
    preview.remove()
    nativeImage.remove()
  }
}
function clearQueueDrag() {
  dropSettling.value = false
  removeDragPreview?.()
  removeDragPreview = undefined
  queueDrag.value = null
  queueDropIndex.value = -1
}
function onQueueDragEnd() {
  if (!dropSettling.value) clearQueueDrag()
}
function queueIndexAt(clientY: number) {
  const list = queueEl.value
  if (!list || !queueDrag.value) return -1
  // 以拖动前的行中心命中，预览换位动画不会改变落点。
  const y = clientY - list.getBoundingClientRect().top + list.scrollTop
  let index = -1
  let distance = Infinity
  for (const slot of queueDrag.value.slots) {
    const offset = Math.abs(y - slot.center)
    if (offset >= distance) continue
    distance = offset
    index = slot.index
  }
  return index
}
function onQueueDragOver(event: DragEvent) {
  const drag = queueDrag.value
  if (!drag || dropSettling.value || !event.dataTransfer) return
  event.stopPropagation()
  const to = queueIndexAt(event.clientY)
  const from = props.pendingQueue.findIndex(item => item.queueId === drag.queueId && item.key === drag.key)
  queueDropIndex.value = canMoveQueued(from, to) ? to : -1
  if (queueDropIndex.value < 0) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
}
async function onQueueDrop(event: DragEvent) {
  const drag = queueDrag.value
  if (!drag || dropSettling.value) return
  event.preventDefault()
  event.stopPropagation()

  const from = props.pendingQueue.findIndex(item => item.queueId === drag.queueId && item.key === drag.key)
  const to = queueIndexAt(event.clientY)
  if (!canMoveQueued(from, to)) {
    clearQueueDrag()
    return
  }

  // 直接在落点恢复气泡，保存期间保留预览顺序。
  queueDropIndex.value = to
  dropSettling.value = true
  removeDragPreview?.()
  removeDragPreview = undefined
  try {
    await moveQueued(from, to, drag.order)
  } finally {
    if (queueDrag.value === drag) clearQueueDrag()
  }
}
watch(() => props.sessionId, () => {
  clearQueueDrag()
  closeAttachments()
})
watch(menuFiles, files => { if (files.length < 2) closeAttachments() })
onUnmounted(clearQueueDrag)
</script>

<style scoped>
/* ── 排队条：生成中发出的消息在输入框上方排队（不进对话流），排水发送时落入对话 ── */
.chat-pending-strip {
  display: flex; flex-direction: column; align-items: flex-end; gap: var(--space-xs);
  flex-shrink: 0; max-height: min(36vh, 280px); overflow-y: auto;
  padding: 8px 13px;
  border-top: 1px solid var(--gugu-chat-header-border);
}
.chat-pending-strip.is-expanded { padding-inline: 24px; }
.chat-pending-item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  width: fit-content;
  max-width: min(100%, 640px);
  min-width: 0;
  min-height: 32px;
  box-sizing: border-box;
  padding: 5px 7px;
  border: 1px solid color-mix(in srgb, var(--gugu-chat-user-bg) 28%, var(--gugu-chat-header-border));
  border-radius: 14px 14px 4px 14px;
  background: color-mix(in srgb, var(--gugu-chat-user-bg) 12%, var(--gugu-chat-main-bg));
  font-size: 12px;
  line-height: 1.45;
  color: var(--content-primary);
}
.chat-pending-item.chat-pending-drag-preview {
  position: fixed;
  z-index: var(--z-toast, 10000);
  max-width: none;
  pointer-events: none;
  overflow: hidden;
  box-shadow: 0 8px 24px color-mix(in srgb, var(--content-primary) 20%, transparent);
}
.chat-pending-handle { width: 24px; }
.chat-pending-status {
  color: var(--content-secondary);
  font-size: 11px;
}
.chat-pending-text {
  min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.chat-pending-steer,
.chat-pending-attachment {
  display: inline-flex;
  align-items: center;
  gap: var(--space-xs);
  max-width: 100%;
  min-width: 0;
  padding: 3px var(--space-sm);
  border: 1px solid var(--action-secondary-border);
  border-radius: var(--radius-sm);
  color: var(--action-secondary-fg);
  background-color: var(--action-secondary-bg);
  font: inherit;
  cursor: pointer;
  transition: background-color var(--motion-fast) var(--motion-ease-standard),
    border-color var(--motion-fast) var(--motion-ease-standard),
    color var(--motion-fast) var(--motion-ease-standard);
}
.chat-pending-steer:is(:hover, :focus-visible),
.chat-pending-attachment:is(:hover, :focus-visible) {
  background-color: var(--action-secondary-bg-hover);
  border-color: var(--action-secondary-border-hover);
  color: var(--action-secondary-fg-hover);
}
.chat-pending-steer:focus-visible,
.chat-pending-attachment:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.chat-pending-attachment svg { flex: none; }
.chat-pending-attachment {
  height: 24px;
  flex: none;
  padding: 0 var(--space-xs);
  min-width: 24px;
  justify-content: center;
  font-variant-numeric: tabular-nums;
}
.chat-pending-remove {
  width: 24px; height: 24px;
  display: flex; align-items: center; justify-content: center;
  border: none; border-radius: 50%; padding: 0;
  background: transparent; color: var(--content-tertiary);
  cursor: pointer; transition: background 0.12s, color 0.12s;
}
.chat-pending-controls { grid-column: 3; grid-row: 1; display: flex; align-items: center; gap: var(--space-xs); }
.chat-pending-grip[draggable="true"] { cursor: grab; }
.chat-pending-grip:active { cursor: grabbing; }
.chat-pending-grip-dots {
  width: 8px;
  height: 12px;
  background: radial-gradient(circle, currentColor 1px, transparent 1.2px) 0 0 / 4px 4px;
  pointer-events: none;
}
.chat-pending-item.is-queue-dragging { opacity: .15; }
.chat-pending-strip.is-reordering .queue-order-move { transition: transform var(--motion-move, 180ms) var(--motion-ease-standard); }
@media (prefers-reduced-motion: reduce) { .chat-pending-strip.is-reordering .queue-order-move { transition: none; } }
.chat-pending-remove svg { display: block; }
.chat-pending-steer {
  justify-content: center;
  height: 24px;
  padding-block: 0;
  white-space: nowrap;
}
.chat-pending-remove:hover { background: color-mix(in srgb, var(--content-primary) 9%, transparent); color: var(--content-primary); }

</style>
