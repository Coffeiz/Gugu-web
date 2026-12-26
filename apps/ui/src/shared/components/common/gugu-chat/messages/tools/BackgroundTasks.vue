<template>
  <div v-if="running.length" ref="host" @keydown.esc.stop="close">
    <button
      ref="trigger"
      type="button"
      class="chat-pins-toggle"
      :aria-expanded="open"
      :title="title"
      :aria-label="title"
      @click="open = !open"
    >
      <RiTerminalBoxLine size="16px" />
    </button>
    <Transition name="reveal">
      <section v-if="open" class="chat-pin-panel" :aria-label="title">
        <header>
          {{ title }}
          <button type="button" :aria-label="t('common.actions.close')" @click="close">
            <RiCloseLine size="15px" />
          </button>
        </header>
        <div class="tasks scroll-surface">
          <article v-for="row in running" :key="row.task_id">
            <div class="line">
              <button
                type="button"
                class="summary"
                :title="row.description"
                :aria-expanded="selected === row.task_id"
                @click="selected = selected === row.task_id ? '' : row.task_id"
              >
                <i /><span>{{ row.description }}</span>
                <small v-if="row.progress != null">{{ row.progress }}%</small>
                <time>{{ duration(elapsed(row)) }}</time>
                <FlipChevron :open="selected === row.task_id" :size="10" />
              </button>
              <button
                type="button"
                class="stop"
                :disabled="!!busy"
                :aria-label="t('bg.stop')"
                :title="t('bg.stop')"
                @click="stop(row)"
              >
                <RiStopCircleLine size="16px" />
              </button>
            </div>
            <ShellOutput class="live-output" v-if="selected === row.task_id" :task="row" :session-id="sessionId" />
          </article>
        </div>
      </section>
    </Transition>
  </div>
</template>
<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RiCloseLine, RiStopCircleLine, RiTerminalBoxLine } from '@remixicon/vue'
import { showAppSuccess, showAppError } from '@/composables/core/useAppToast'
import { active, duration, shellTasks, type Task } from './background'
import FlipChevron from '@/components/common/controls/FlipChevron.vue'
import ShellOutput from './ShellOutput.vue'
const props = defineProps<{ sessionId: number; pinsOpen?: boolean; confirmStop: (description: string) => Promise<boolean> }>()
const { t } = useI18n()
const { elapsed, items, refresh, request } = inject(shellTasks)!
const busy = ref('')
const selected = ref('')
const emit = defineEmits<{ open: [] }>()
const open = ref(false)
watch(() => props.pinsOpen, shown => {
  if (shown) open.value = false
})
const host = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const running = computed(() => items.value.filter(active))
const title = computed(() => t('bg.title'))
function close() {
  open.value = false
  trigger.value?.focus()
}
watch(running, (rows) => {
  if (!rows.length) open.value = false
  if (!rows.some((r) => r.task_id === selected.value)) selected.value = ''
})
watch(open, (shown, _, cleanup) => {
  if (!shown) return
  emit('open')
  function outside(event: PointerEvent) {
    if (!busy.value && !host.value?.contains(event.target as Node)) open.value = false
  }
  document.addEventListener('pointerdown', outside)
  cleanup(() => document.removeEventListener('pointerdown', outside))
})
async function stop(row: Task) {
  if (busy.value) return
  const session = props.sessionId
  busy.value = row.task_id
  try {
    if (
      !(await props.confirmStop(row.description)) ||
      session !== props.sessionId ||
      !items.value.some((r) => r.task_id === row.task_id && active(r))
    )
      return
    const result = await request(session, { action: 'cancel', task_id: row.task_id })
    await refresh()
    if (!result || typeof result !== 'object' || !('status' in result) || result.status !== 'cancelled')
      showAppError(t('bg.error'))
    else showAppSuccess(t('bg.cancelled'))
  } catch {
    showAppError(t('bg.error'))
  } finally {
    busy.value = ''
  }
}
</script>
<style scoped src="../../window/chatFloat.css"></style>
<style scoped>
.chat-pin-panel {
  padding: var(--space-xs);
  font-size: var(--font-size-xs);
}
.tasks {
  max-height: min(48vh, 420px);
  overflow: auto;
  overscroll-behavior: contain;
}
.live-output {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  overflow: auto;
  max-height: 24vh;
  margin: var(--space-xs);
  padding: var(--space-sm);
  background: var(--surface-soft);
  border-radius: var(--radius-sm);
  font: var(--font-size-xs) / var(--line-height-body) var(--font-family-mono);
  user-select: text;
}
header,
.line,
section button {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
}
header {
  justify-content: space-between;
  padding-inline-start: var(--space-sm);
  font-weight: 600;
}
section button {
  border: 0;
  background: transparent;
  padding: var(--space-xs);
  color: var(--content-secondary);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition:
    background-color var(--motion-hover-control) var(--motion-ease-standard),
    color var(--motion-hover-control) var(--motion-ease-standard);
}
section button:hover,
.summary[aria-expanded='true'] {
  background: var(--surface-soft-hover);
  color: var(--content-primary);
}
.summary {
  flex: 1;
  min-width: 0;
  color: inherit;
  font: inherit;
  padding: var(--space-sm);
}
.summary span {
  flex: 1;
  text-align: start;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
i {
  width: 6px;
  height: 6px;
  background: var(--status-success);
  border-radius: 50%;
}
time,
small {
  color: var(--content-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.stop:hover {
  color: var(--status-danger);
}
.reveal-enter-active,
.reveal-leave-active {
  transition: opacity var(--motion-hover-control) var(--motion-ease-standard);
}
.reveal-enter-from,
.reveal-leave-to {
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  section button,
  .reveal-enter-active,
  .reveal-leave-active {
    transition: none;
  }
}
</style>
