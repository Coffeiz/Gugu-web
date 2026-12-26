<template>
  <div class="tool-detail-row">
    <div class="tool-heading">
    <GuguChatToolRow :tool="displayTool" :expanded="expanded" :subagent-names="subagentNames"
      :status-text="statusOverride" :status-error="detailsError" :busy="waitingForOutput || (detailsLoading && expandRequested)"
      :elapsed-ms="elapsedMs" @toggle="toggleExpanded" />
    <button v-if="sendReceipt" type="button" class="session-send-receipt"
      @click.stop="openSendReceipt">
      {{ t('chatUi.sessionSendReceipt', { id: sendReceipt.session }) }} <RiArrowRightUpLine size="13px" aria-hidden="true" />
    </button>
    </div>
    <Transition
      :css="false"
      @before-enter="prepareDetailEnter"
      @enter="animateDetailEnter"
      @after-enter="cleanupDetailTransition"
      @enter-cancelled="cancelDetailTransition"
      @before-leave="prepareDetailLeave"
      @leave="animateDetailLeave"
      @after-leave="cleanupDetailTransition"
      @leave-cancelled="cancelDetailTransition"
    >
      <div v-if="expanded && !waitingForOutput && (!detailsLoading || showDetailsLoading)" class="tool-detail-shell">
        <div class="tool-event-detail">
          <div v-if="showDetailsLoading && msg.toolInput === undefined && msg.toolResult === undefined" class="tool-event-section tool-details-loading" role="status">
            {{ t('chatUi.loadingToolDetails') }}
          </div>
          <div v-if="msg.toolInput !== undefined" class="tool-event-section">
            <span class="tool-event-caption">{{ t('chatUi.input') }}</span>
            <pre>{{ formatValue(msg.toolInput) }}</pre>
          </div>
          <div v-if="showResult" class="tool-event-section">
            <span class="tool-event-caption">
              {{ t('chatUi.result') }}
              <span v-if="taskReason" class="tool-event-limit">{{ taskReason }}</span>
              <span v-if="!task && resultDisplayTruncated" class="tool-event-limit">{{ t('chatUi.outputDisplayLimited', { count: OUTPUT_DISPLAY_LIMIT.toLocaleString() }) }}</span>
            </span>
            <pre v-if="task && sessionId" class="scroll-surface">{{ finalOutput }}</pre>
            <pre v-else>{{ displayResult }}</pre>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { RiArrowRightUpLine } from '@remixicon/vue'
import { useUiStore } from '@/stores/ui'
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatToolResult } from '@gugu/core/agent/tool-result-format'
import { shellTasks, active, readShellOutput } from './background'
import GuguChatToolRow from './GuguChatToolRow.vue'
import { useDelayedSkeleton } from '@/composables/core/useDelayedSkeleton'
import type { ChatMessage } from '../../chatTypes'
import { agentApi } from '@/services/api'
import { chatToolDetailsKey } from '../../messages/chatPresentationAccess'

const { t } = useI18n()
const readToolDetails = inject(chatToolDetailsKey, agentApi.getToolEventDetails)

const props = defineProps<{ msg: ChatMessage; sessionId: number | null; expanded: boolean; subagentNames?: ReadonlyMap<string, string> }>()
const background = inject(shellTasks, null)
const task = computed(() => {
  const { toolName, toolCallId, runId } = props.msg
  if (toolName !== 'shell' || !toolCallId || !runId) return
  return background?.items.value.find(row => row.tool_call_id === toolCallId && row.run_id === runId)
})
const taskReason = computed(() => {
  switch (task.value?.status) {
    case 'timed_out': return t('bg.reason_timed_out')
    case 'stalled': return t('bg.reason_stalled')
    case 'interrupted': return t('bg.reason_interrupted')
    default: return ''
  }
})
// 终态日志异步分页。首次展开前先拼好输出，让高度动画一次量到完整内容。
// 已展开的运行中任务结束时保留输入，避免卸载重建导致滚动跳动。
const finalOutput = ref('')
const waitingForOutput = ref(false)
watch([() => props.expanded, () => props.sessionId, () => task.value?.task_id, () => task.value?.status],
  async ([expanded, sessionId, id], previous, cleanup) => {
    finalOutput.value = ''
    waitingForOutput.value = false
    const row = task.value
    if (!expanded || !sessionId || !row || active(row) || !background) return
    waitingForOutput.value = !previous[0] || previous[1] !== sessionId || previous[2] !== id
    let disposed = false
    cleanup(() => { disposed = true })
    try {
      const result = await readShellOutput(background.request, sessionId, row, () => disposed)
      if (!disposed && result) finalOutput.value = (result.truncated ? t('bg.truncated') + '\n' : '') + result.content
    } catch {
      if (!disposed) finalOutput.value = t('bg.error')
    } finally {
      if (!disposed) waitingForOutput.value = false
    }
  }, { immediate: true })
// 启动回执可能先于任务列表到达，不能把它当作最终输出。
const showResult = computed(() => {
  if (task.value) return !active(task.value)
  const { toolName, toolResult } = props.msg
  if (toolName === 'shell' && toolResult && typeof toolResult === 'object' && 'task_id' in toolResult
    && 'status' in toolResult && (toolResult.status === 'queued' || toolResult.status === 'running')) return false
  return toolResult !== undefined
})
const displayTool = computed<ChatMessage>(() => {
  const row = task.value
  if (!row || !background) return props.msg
  return { ...props.msg, toolDurationMs: background.elapsed(row),
    toolStatus: active(row) ? 'running' : row.status === 'succeeded' ? 'success' : row.status === 'cancelled' ? 'cancelled' : 'error' }
})
function openSendReceipt() {
  const receipt = sendReceipt.value
  if (receipt) useUiStore().requestChatNavigation(receipt.session, receipt.message)
}
const sendReceipt = computed(() => {
  if ((props.msg.toolDisplayName ?? props.msg.toolName) !== 'session_send' || props.msg.toolStatus !== 'success') return
  const value = props.msg.sessionSendReceipt ?? props.msg.toolResult
  if (!value || typeof value !== 'object') return
  const { target_session_id: session, message_id: message } = value as Record<string, unknown>
  if (typeof session === 'number' && Number.isSafeInteger(session) && session > 0
    && typeof message === 'number' && Number.isSafeInteger(message) && message > 0) return { session, message }
})

const emit = defineEmits<{ 'update:expanded': [expanded: boolean] }>()
const detailsLoading = ref(false)
const detailsError = ref(false)
const expandRequested = ref(false)
const showDetailsLoading = useDelayedSkeleton(() => detailsLoading.value && (expandRequested.value || props.expanded))
let requestGeneration = 0

function resetDetailsRequest() {
  requestGeneration += 1
  expandRequested.value = false
  detailsLoading.value = false
  detailsError.value = false
}
watch(() => [props.msg, props.sessionId, props.expanded], () => {
  resetDetailsRequest()
  if (props.expanded && needsDetails()) void loadDetails()
}, { immediate: true })
onBeforeUnmount(resetDetailsRequest)
const OUTPUT_DISPLAY_LIMIT = 32_000
const statusOverride = computed(() => {
  if (detailsError.value) return `${t('chatUi.loadToolDetailsFailed')} · ${t('chatUi.retryToolDetails')}`
  if (showDetailsLoading.value && expandRequested.value) return t('chatUi.loadingToolDetails')
  if (task.value) return t('bg.' + task.value.status)
})
const runningSince = computed(() => props.msg.toolStatus === 'running'
  ? Date.parse(props.msg.toolStartedAt ?? '')
  : NaN)
const durationNow = ref(Date.now())
watch(runningSince, (since, _previous, onCleanup) => {
  if (!Number.isFinite(since)) return
  durationNow.value = Date.now()
  const timer = window.setInterval(() => { durationNow.value = Date.now() }, 250)
  onCleanup(() => window.clearInterval(timer))
}, { immediate: true })
const elapsedMs = computed(() => task.value ? displayTool.value.toolDurationMs :
  Number.isFinite(runningSince.value)
    ? (props.msg.toolDurationMs ?? 0) + Math.max(0, durationNow.value - runningSince.value)
    : props.msg.toolDurationMs
)
function formatValue(value: unknown) {
  if (typeof value === 'string') return value
  try { return JSON.stringify(value, null, 2) } catch { return String(value) }
}
function needsDetails() {
  const { msg, sessionId } = props
  return Boolean(msg.toolDetailsAvailable && !msg._toolDetailsLoaded
    && msg.toolInput === undefined && msg.toolResult === undefined
    && msg._toolDetailsSource && sessionId != null)
}
const formattedResult = computed(() => {
  if (props.msg.toolStatus === 'deferred') return t('chatUi.toolDeferred')
  const value = props.msg.toolResult
  const content = typeof value === 'string' ? value : formatValue(value)
  return props.msg.toolName
    ? formatToolResult(props.msg.toolName, content, props.msg.toolStatus === 'error')
    : content
})
const resultDisplayTruncated = computed(() => formattedResult.value.length > OUTPUT_DISPLAY_LIMIT)
const displayResult = computed(() => resultDisplayTruncated.value
  ? `${formattedResult.value.slice(0, OUTPUT_DISPLAY_LIMIT)}\n…`
  : formattedResult.value)

function toggleExpanded() {
  if (props.expanded) {
    emit('update:expanded', false)
    return
  }
  // 等待中再次点击只取消展开意图；请求结果仍可缓存，不能晚到后自动展开。
  if (expandRequested.value) {
    expandRequested.value = false
    return
  }
  expandRequested.value = true
  if (!needsDetails()) {
    expandRequested.value = false
    detailsError.value = false
    emit('update:expanded', true)
  } else if (!detailsLoading.value) {
    void loadDetails()
  }
}

async function loadDetails() {
  const { msg, sessionId } = props
  const source = msg._toolDetailsSource
  if (!source || sessionId == null) return
  const generation = requestGeneration
  detailsLoading.value = true
  detailsError.value = false
  try {
    const details = await readToolDetails(sessionId, source)
    if (generation !== requestGeneration) return
    if (Object.prototype.hasOwnProperty.call(details, 'toolInput')) msg.toolInput = details.toolInput
    if (Object.prototype.hasOwnProperty.call(details, 'toolResult')) msg.toolResult = details.toolResult
    msg._toolDetailsLoaded = true
    // 数据与展开状态在同一轮更新，动画第一次测量即得到完整详情高度。
    if (expandRequested.value) emit('update:expanded', true)
  } catch {
    if (generation === requestGeneration && (expandRequested.value || props.expanded)) detailsError.value = true
  } finally {
    if (generation === requestGeneration) {
      detailsLoading.value = false
      expandRequested.value = false
    }
  }
}

const detailTransition = 'height var(--motion-hover-card) var(--motion-ease-emphasis)'
const detailTransitionCleanups = new WeakMap<HTMLElement, () => void>()

function prepareDetailEnter(element: Element) {
  const node = element as HTMLElement
  node.style.height = '0px'
  node.style.opacity = '1'
  node.style.overflow = 'hidden'
}

function prepareDetailLeave(element: Element) {
  const node = element as HTMLElement
  node.style.height = `${node.getBoundingClientRect().height}px`
  node.style.opacity = '1'
  node.style.overflow = 'hidden'
}

function animateDetail(element: Element, targetHeight: string, done: () => void) {
  const node = element as HTMLElement
  detailTransitionCleanups.get(node)?.()
  let finished = false
  let timer: number | undefined
  // 行高变化由虚拟列表的底部锚点统一跟随。
  const finish = () => {
    if (finished) return
    finished = true
    node.removeEventListener('transitionend', onEnd)
    if (timer !== undefined) window.clearTimeout(timer)
    detailTransitionCleanups.delete(node)
    done()
  }
  const onEnd = (event: TransitionEvent) => {
    if (event.target === node && event.propertyName === 'height') finish()
  }
  node.addEventListener('transitionend', onEnd)
  node.style.transition = detailTransition
  requestAnimationFrame(() => {
    if (finished) return
    node.style.height = targetHeight
  })
  timer = window.setTimeout(finish, 380)
  detailTransitionCleanups.set(node, () => {
    if (finished) return
    finished = true
    node.removeEventListener('transitionend', onEnd)
    if (timer !== undefined) window.clearTimeout(timer)
    detailTransitionCleanups.delete(node)
  })
}

function animateDetailEnter(element: Element, done: () => void) {
  const node = element as HTMLElement
  animateDetail(node, `${node.scrollHeight}px`, done)
}

function animateDetailLeave(element: Element, done: () => void) {
  animateDetail(element, '0px', done)
}

function cancelDetailTransition(element: Element) {
  const node = element as HTMLElement
  detailTransitionCleanups.get(node)?.()
  cleanupDetailTransition(node)
}

function cleanupDetailTransition(element: Element) {
  const node = element as HTMLElement
  node.style.height = ''
  node.style.opacity = ''
  node.style.overflow = ''
  node.style.transition = ''
}
</script>

<style scoped>
.tool-heading { display: flex; align-items: center; gap: var(--space-sm); }
.session-send-receipt {
  display: inline-flex;
  align-items: center;
  flex: none;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--content-secondary);
  font: inherit;
  font-size: var(--font-size-xs);
  cursor: pointer;
}
.session-send-receipt:hover { color: var(--action-primary); text-decoration: underline; }

.tool-detail-row { min-width: 0; }
.tool-event-detail {
  margin: 4px 0 6px; padding: 9px 12px 10px;
  border: 1px solid color-mix(in srgb, var(--border-document-table) 45%, transparent);
  border-radius: var(--radius-sm);
  background: color-mix(in srgb, var(--surface-soft) 45%, transparent);
  color: var(--content-secondary);
}
.tool-details-loading { color: var(--content-tertiary); font-size: var(--font-size-xs); }
.tool-event-section + .tool-event-section { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--panel-divider); }
.tool-event-caption { display: block; margin-bottom: 4px; color: var(--content-tertiary); font-size: var(--font-size-xs); font-weight: 600; }
.tool-event-limit { margin-left: 6px; color: var(--content-tertiary); font-weight: 400; }
pre { max-height: 180px; margin: 0; overflow: auto; color: var(--content-primary); white-space: pre-wrap; word-break: break-word; font: var(--font-size-xs)/var(--line-height-body) var(--font-family-mono); }
.tool-detail-shell { min-height: 0; overflow: hidden; }
.tool-detail-shell > .tool-event-detail { min-height: 0; overflow: hidden; }
</style>
