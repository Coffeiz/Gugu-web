<template>
  <div v-if="efforts.length > 1" class="chat-effort" :style="{ '--steps': efforts.length }" @mousedown.stop @click.stop>
    <div class="effort-heading">
      <span>{{ t('profileByokUi.thinkingIntensity') }}</span>
      <strong>{{ efforts[preview]?.label }}</strong>
    </div>
    <div class="effort-scale" :class="{ pressed: pending !== null, 'is-default': position <= 0 }"
      :style="{ '--fraction': position / (efforts.length - 1) }"
      @pointerdown="start" @pointermove="move" @pointerup="finish"
      @pointercancel="cancel" @lostpointercapture="cancel">
      <div ref="track" class="effort-track" aria-hidden="true">
        <i v-for="(option, i) in efforts" :key="option.value"
          :class="{ filled: i <= position }"></i>
        <b></b>
      </div>
      <input v-model.number="effortIndex" type="range" min="0" :max="efforts.length - 1" step="1"
        :aria-label="t('profileByokUi.thinkingIntensity')" :aria-valuetext="efforts[preview]?.label"
        @keydown.stop />
    </div>
    <div class="effort-labels">
      <button v-for="(option, i) in efforts" :key="option.value" type="button"
        :aria-pressed="i === preview" @click="effortIndex = i">
        {{ i === 0 ? t('chatComposer.effortDefault') : option.label }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { springStep } from '@/utils/scrubberMotion'
import type { ThinkingOption } from '@/utils/llmThinkingOptions'

const props = defineProps<{ efforts: ThinkingOption[] }>()
const effortIndex = defineModel<number>({ required: true })
const { t } = useI18n()
const track = ref<HTMLElement>()
const pending = ref<number | null>(null)
const preview = computed(() => pending.value ?? effortIndex.value)
const position = ref(effortIndex.value)
let frame = 0
let drag: { id: number; left: number; width: number } | undefined

function settle(target: number) {
  if (frame) cancelAnimationFrame(frame)
  frame = 0
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !window.requestAnimationFrame) {
    position.value = target
    return
  }
  let velocity = 0
  let previous = performance.now()
  function tick(now: number) {
    const step = springStep(position.value, velocity, target, now - previous)
    previous = now
    velocity = step.velocity
    position.value = step.moving ? step.position : target
    frame = step.moving ? requestAnimationFrame(tick) : 0
  }
  frame = requestAnimationFrame(tick)
}

function start(event: PointerEvent) {
  if (event.button !== 0 || drag) return
  event.preventDefault()
  const bounds = track.value?.getBoundingClientRect()
  if (!bounds?.width) return
  const scale = event.currentTarget as HTMLElement
  scale.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, left: bounds.left, width: bounds.width }
  move(event)
}
function move(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return
  const last = props.efforts.length - 1
  const raw = (event.clientX - drag.left) * last / drag.width
  pending.value = Math.max(0, Math.min(last, Math.round(raw)))
}
function finish(event: PointerEvent) {
  if (!drag || drag.id !== event.pointerId) return
  // 快速松手时可能没有最后一次移动事件，直接按释放位置提交。
  move(event)
  drag = undefined
  effortIndex.value = preview.value
  pending.value = null
}
function cancel(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return
  drag = undefined
  pending.value = null
}
watch(preview, settle)
onBeforeUnmount(() => { if (frame) cancelAnimationFrame(frame) })
</script>

<style scoped>
.chat-effort {
  min-width: min(76vw, max(17em, calc(var(--steps) * 3.6em)));
  margin-top: var(--space-xs); padding: var(--space-md) var(--space-sm) var(--space-xs);
  border-top: 1px solid var(--panel-divider); font-size: var(--font-size-xs); color: var(--content-secondary);
}
.effort-heading { display: flex; justify-content: space-between; gap: var(--space-md); padding-inline: var(--space-xs); }
.effort-heading strong { color: var(--content-primary); font-weight: 600; }
.effort-scale {
  --thumb: 1.9em;
  --track-height: calc(var(--thumb) * 0.95);
  touch-action: none; cursor: grab; user-select: none;
  position: relative; margin: var(--space-sm) calc(50% / var(--steps) - var(--thumb) / 2) var(--space-xs); height: var(--thumb);
}
.effort-scale::before {
  content: ''; position: absolute; inset: 50% 0 auto; height: var(--track-height);
  --fill-end: clamp(0px, calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--fraction)), 100%);
  transform: translateY(-50%); border-radius: var(--radius-pill);
  background: linear-gradient(to right, var(--action-primary-bg) var(--fill-end), var(--switch-track-bg) var(--fill-end));
}
.effort-scale.is-default::before { background: var(--switch-track-bg); }
.effort-track {
  position: absolute; inset: 0 calc(var(--thumb) / 2); display: flex;
  justify-content: space-between; align-items: center;
}
.effort-track i {
  position: relative; width: .35em; height: .35em; margin: 0 -.175em; border-radius: 50%;
  background: var(--content-secondary); opacity: .45;
}
.effort-track i.filled { background: var(--switch-thumb-bg); }
.effort-track b {
  position: absolute; left: calc(100% * var(--fraction)); border-radius: 50%; background: var(--switch-thumb-bg);
  width: var(--thumb); height: var(--thumb); margin: 0 calc(var(--thumb) / -2);
  opacity: 1; box-shadow: 0 1px 4px color-mix(in srgb, var(--content-primary) 20%, transparent);
}
/* 指针只由轨道处理，原生 range 保留键盘与辅助技术操作。 */
.effort-scale input {
  position: absolute; inset: 0; width: 100%; height: 100%;
  margin: 0; opacity: 0; pointer-events: none;
}
.effort-scale.pressed { cursor: grabbing; }
@media (prefers-reduced-motion: no-preference) {
  .effort-track b { transition: transform var(--motion-hover-control) var(--motion-ease-standard); }
  @media (hover: hover) {
    .effort-scale:hover b { transform: scale(1.1); }
  }
  .effort-scale.pressed b { transform: scale(1.22); }
}
.effort-scale:has(input:focus-visible) { outline: 2px solid var(--action-primary-bg); outline-offset: 2px; }
.effort-labels { display: grid; grid-template-columns: repeat(var(--steps), minmax(0, 1fr)); }
.effort-labels button {
  padding: var(--space-xs) 0; border: 0; background: transparent; color: inherit; font: inherit;
  border-radius: var(--radius-sm); cursor: pointer; overflow-wrap: anywhere;
}
.effort-labels button:hover {
  color: var(--control-fg-strong); background: var(--action-soft);
}
.effort-labels button[aria-pressed=true] { font-weight: 600; color: var(--content-primary); }
</style>
