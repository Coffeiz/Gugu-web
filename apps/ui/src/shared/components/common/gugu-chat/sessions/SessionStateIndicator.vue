<template>
  <span class="session-state-indicator" :class="state" role="status" :title="label" :aria-label="label">
    <template v-if="state === 'waiting_confirmation'">{{ label }}</template>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ChatSessionBadge } from '../chatTypes'

const props = defineProps<{ state: ChatSessionBadge }>()
const { t } = useI18n()
const label = computed(() => t(props.state === 'waiting_confirmation' ? 'chatUi.sessionWaitingConfirmation'
  : props.state === 'running' ? 'chatUi.sessionRunning' : 'chatUi.sessionUnread'))
</script>

<style scoped>
/* 侧栏会话条目是列向 flex，默认会被拉伸成整行；标签按内容收缩，避免右侧留出大片空白。 */
.session-state-indicator { flex-shrink: 0; display: block; width: fit-content; max-width: 100%; align-self: flex-start; color: var(--selection-fg); }
.running { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.unread { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.waiting_confirmation {
  padding-inline: var(--space-xs);
  border-radius: var(--radius-pill);
  background: var(--status-warning-bg);
  color: var(--status-warning);
  font-size: var(--font-size-xs);
  line-height: 1.5;
  /* 状态提示只做辅助信息，不与标题抢视觉重量。 */
  opacity: 0.62;
}
</style>
