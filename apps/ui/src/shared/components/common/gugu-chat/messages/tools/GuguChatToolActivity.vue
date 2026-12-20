<template>
  <section class="tool-activity">
    <GuguChatActivityLine button :aria-expanded="expanded" :label="displayedLabel"
      :indicator="displayedPhase === 'running' || displayedPhase === 'parallel' ? 'running' : displayedPhase === 'processing' ? 'dots' : 'arrow'"
      :typing="typing" :motion-key="displayedKey"
      :typewritten="displayedPhase === 'running' || displayedPhase === 'queued'"
      @click="$emit('toggle')">
      <template #status>
        <template v-if="displayedPhase === 'complete'">
          <span v-if="interrupted" class="activity-meta">{{ t('chatUi.toolActivityInterrupted', { count: interrupted }) }}</span>
        </template>
      </template>
      <span v-if="displayedPhase === 'complete' && duration" class="activity-duration"
        :title="durationLabel" :aria-label="durationLabel">
        {{ duration }}
      </span>
      <FlipChevron :open="expanded" :size="10" :transition="chevronTransition" aria-hidden="true" />
    </GuguChatActivityLine>
    <div class="activity-timeline">
      <template v-for="{ tool, image } in timeline" :key="tool.id">
        <Transition name="activity-expand">
          <div v-if="expanded" class="activity-reveal">
            <div class="activity-details">
              <GuguChatToolBubble
                :msg="tool" :session-id="sessionId"
                :subagent-names="subagentNames" :expanded="expandedTools.has(String(tool.id))"
                @update:expanded="value => $emit('detail', tool.id, value)"
              />
            </div>
          </div>
        </Transition>
        <ImageGenerationStatus v-if="image" :state="image.state" :aspect-ratio="image.aspectRatio" :seed="image.seed" />
      </template>
    </div>
    <div v-if="images.length" class="viewed-images">
      <button type="button" class="viewed-summary" :aria-expanded="imagesOpen" @click="imagesOpen = !imagesOpen">
        <Icon name="file.image" :size="14" />
        {{ t('chatUi.viewedImages', { count: images.length }) }}
        <FlipChevron :open="imagesOpen" :size="10" :transition="chevronTransition" aria-hidden="true" />
      </button>
      <Transition name="activity-expand">
        <div v-if="imagesOpen" class="activity-reveal">
          <div class="activity-details">
            <div class="viewed-strip">
              <GuguChatViewedImage v-for="({ id, file }, index) in images" :key="id" :file="file" :index="index + 1"
                @open-file="$emit('openFile', $event)" @reference-click="$emit('referenceClick', $event)" />
            </div>
          </div>
        </div>
      </Transition>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import FlipChevron from '@/components/common/controls/FlipChevron.vue'
import GuguChatActivityLine from './GuguChatActivityLine.vue'
import GuguChatToolBubble from './GuguChatToolBubble.vue'
import ImageGenerationStatus from '@/components/common/models/ImageGenerationStatus.vue'
import Icon from '@/components/common/icons/Icon.vue'
import GuguChatViewedImage from './GuguChatViewedImage.vue'
import { viewedImage } from '@gugu/core/agent/sessions/tool-labels'
import type { ChatMessage, ChatFile, ChatReference } from '../../chatTypes'
import { formatToolDuration, imageGenerationCallKey, toolActivityIdentity, toolActivityLabel, toolGroupElapsedMs, toolImageGenerationAspectRatio, toolImageGenerationState } from './toolActivity'

const props = defineProps<{
  tools: ChatMessage[]
  subagentNames?: ReadonlyMap<string, string>
  sessionId: number | null
  expanded: boolean
  expandedTools: ReadonlySet<string>
  awaitingReply: boolean
  imageResultKeys?: ReadonlySet<string>
  replyStatus?: string
  elapsedMs?: number
}>()
defineEmits<{ openFile: [file: ChatFile]; referenceClick: [reference: ChatReference]; toggle: []; detail: [id: number, expanded: boolean] }>()

const { t, te } = useI18n()
const imagesOpen = ref(true)
const images = computed(() => props.tools.flatMap(tool => {
  if (tool.toolStatus !== 'success') return []
  const { name, input } = toolActivityIdentity(tool)
  if (name !== 'view_media') return []
  const file = tool.viewedImage ?? viewedImage(input, tool.toolResult)
  return file ? [{ id: tool.id, file }] : []
}))
const timeline = computed(() => props.tools.map(tool => {
  const key = imageGenerationCallKey(tool, tool.toolCallId)
  const waitingForImage = tool._replayedTool === false && props.awaitingReply && Boolean(key && !props.imageResultKeys?.has(key))
  const state = toolImageGenerationState(tool, waitingForImage)
  return { tool, image: state ? { state, aspectRatio: toolImageGenerationAspectRatio(tool), seed: key } : undefined }
}))
const chevronTransition = 'transform var(--motion-hover-card) var(--motion-ease-emphasis)'
const running = computed(() => props.tools.filter(tool => !tool.toolStatus || tool.toolStatus === 'running'))
// 一批并行调用只剩最后一项时，仍保持组摘要。下一批串行调用可恢复显示工具名。
const parallelTools = computed<ChatMessage[]>((previous = []) => {
  const active = running.value
  return active.length > 1 || previous.some(member => member.id === active[0]?.id) ? active : []
})
const waiting = computed(() => props.tools.find(tool => tool.toolStatus === 'waiting'))
const queued = computed(() => props.tools.find(tool => tool.toolStatus === 'queued'))
const interrupted = computed(() => props.tools.filter(tool =>
  tool.toolStatus === 'cancelled' || tool.toolStatus === 'stopped' || tool.toolStatus === 'skipped' || tool.toolStatus === 'deferred' || tool.toolStatus === 'unknown',
).length)
const phase = computed(() => {
  if (waiting.value) return 'waiting'
  if (parallelTools.value.length) return 'parallel'
  if (running.value.length) return 'running'
  if (queued.value) return 'queued'
  return props.awaitingReply ? 'processing' : 'complete'
})
const label = computed(() => {
  if (phase.value === 'processing') return props.replyStatus || t('chatUi.toolActivityPreparing')
  if (phase.value === 'waiting') return t('chatUi.toolWaiting')
  if (phase.value === 'parallel') return t('chatUi.toolActivityParallel')
  if (phase.value === 'running') return t('chatUi.toolActivityRunning', { tool: toolActivityLabel(running.value[0]!, t, te, props.subagentNames) })
  if (phase.value === 'queued') return `${toolActivityLabel(queued.value!, t, te, props.subagentNames)} · ${t('chatUi.toolQueued')}`
  const onlyTool = props.tools.length === 1 ? props.tools[0] : undefined
  if (onlyTool && toolActivityIdentity(onlyTool).name === 'shell') return toolActivityLabel(onlyTool, t, te, props.subagentNames)
  return t('chatUi.toolActivityTotal', { count: props.tools.length })
})
const duration = computed(() => formatToolDuration(props.elapsedMs ?? toolGroupElapsedMs(props.tools)))
const durationLabel = computed(() => t(props.elapsedMs === undefined
  ? 'chatUi.toolActivityGroupDuration' : 'chatUi.toolActivityDuration', { duration: duration.value }))
const primaryTool = computed(() => phase.value === 'parallel' ? undefined : waiting.value ?? running.value[0] ?? queued.value)
const activityKey = computed(() => `${phase.value}:${primaryTool.value?.id ?? ''}`)
type Activity = { key: string; phase: typeof phase.value; label: string }

const charInterval = 32
const labelHold = 240
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')
const displayedPhase = ref(phase.value)
const displayedLabel = ref('')
const displayedKey = ref('')
const typing = ref(false)
const queue: Activity[] = []
let current: Activity | undefined
let animation: ReturnType<typeof setTimeout> | undefined
let processingDelay: ReturnType<typeof setTimeout> | undefined

function show(activity: Activity) {
  current = activity
  displayedKey.value = activity.key
  displayedPhase.value = activity.phase
  displayedLabel.value = activity.label
}

function playNext() {
  const activity = queue.shift()
  if (!activity) return
  show(activity)
  if (activity.phase !== 'running' && activity.phase !== 'queued') {
    playNext()
    return
  }

  displayedLabel.value = ''
  typeLabel(activity)
}

function typeLabel(activity: Activity) {
  clearTimeout(animation)
  typing.value = true
  function typeNext() {
    const target = Array.from(activity.label)
    const displayed = Array.from(displayedLabel.value)
    let prefix = 0
    while (prefix < target.length && target[prefix] === displayed[prefix]) prefix++
    displayedLabel.value = target.slice(0, prefix + 1).join('')
    if (prefix + 1 < target.length) {
      animation = setTimeout(typeNext, charInterval)
      return
    }
    void nextTick(() => { typing.value = false })
    animation = setTimeout(() => {
      animation = undefined
      playNext()
    }, labelHold)
  }
  animation = setTimeout(typeNext, charInterval)
}

function enqueue(activity: Activity) {
  if (reducedMotion && reducedMotion.matches) {
    clearTimeout(animation)
    animation = undefined
    queue.length = 0
    typing.value = false
    show(activity)
    return
  }
  const tail = queue.at(-1) ?? current
  if (tail?.key === activity.key) {
    tail.label = activity.label
    if (tail === current && !typing.value && displayedLabel.value !== activity.label) {
      if (activity.phase === 'running' || activity.phase === 'queued') typeLabel(tail)
      else displayedLabel.value = activity.label
    }
    return
  }
  queue.push(activity)
  if (animation === undefined) playNext()
}

watch([activityKey, label, () => primaryTool.value?._replayedTool], ([key, nextLabel]) => {
  clearTimeout(processingDelay)
  const activity: Activity = { key, phase: phase.value, label: nextLabel }
  if (primaryTool.value?._replayedTool || activity.phase === 'complete' || activity.phase === 'parallel') {
    clearTimeout(animation)
    animation = undefined
    queue.length = 0
    typing.value = false
    show(activity)
    return
  }
  // 短空档保持当前工具，避免「整理结果」闪现或进入播放队列。
  const last = queue.at(-1)
  if (last?.phase === 'processing' && activity.phase !== 'processing') queue.pop()
  if (activity.phase === 'processing' && current?.phase !== 'processing') {
    processingDelay = setTimeout(() => enqueue(activity), 300)
  } else {
    enqueue(activity)
  }
}, { immediate: true })

onScopeDispose(() => {
  clearTimeout(animation)
  clearTimeout(processingDelay)
})
</script>

<style scoped>
.tool-activity {
  inline-size: var(--chat-assistant-bubble-max-width, 88%);
  color: var(--content-secondary);
}
.viewed-summary {
  display: inline-flex; align-items: center; gap: 6px; padding: 0 8px;
  min-height: var(--gugu-chat-tool-capsule-min-height); cursor: pointer;
  background: transparent; border: 0; border-radius: var(--radius-sm);
  color: var(--content-secondary); font-size: var(--font-size-xs);
}
.viewed-summary:hover { background: var(--surface-soft-hover); }
.viewed-strip {
  display: flex; flex-wrap: wrap; gap: 5px; margin: 4px 0 6px 14px;
  padding-inline-start: 12px; border-inline-start: 1px solid var(--panel-divider);
}
.activity-timeline > .image-generation-status { margin-block-start: 5px; }
.activity-meta, .activity-duration { font-size: var(--font-size-xs); color: var(--content-secondary); }
.activity-duration { flex: none; color: var(--content-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }
:deep(.tool-event-head) {
  border-radius: var(--radius-sm);
  transition: background-color var(--motion-hover-control) var(--motion-ease-standard);
}
:deep(.tool-event-head:hover) { background-color: var(--surface-soft-hover); }
.activity-reveal { display: grid; grid-template-rows: 1fr; contain: inline-size; }
.activity-details { min-height: 0; overflow: hidden; }
/* 行间距随裁剪层一起收起。 */
.activity-timeline .activity-details > :first-child { margin-block-start: 5px; }
.activity-expand-enter-active, .activity-expand-leave-active {
  transition: grid-template-rows var(--motion-hover-card) var(--motion-ease-emphasis),
    opacity var(--motion-hover-card) var(--motion-ease-standard);
}
.activity-expand-enter-from, .activity-expand-leave-to { grid-template-rows: 0fr; opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  :deep(.tool-event-head), :deep(.flip-chevron),
  .activity-expand-enter-active, .activity-expand-leave-active { transition: none; }
}
</style>
