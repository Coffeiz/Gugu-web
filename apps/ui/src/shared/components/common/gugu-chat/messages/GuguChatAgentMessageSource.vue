<template>
  <!-- 咕咕消息的来源链接：只做「跳回原会话」的入口，视觉上属于标题行的一小段，
       不再是气泡内的卡片。 -->
  <button type="button" class="agent-message-source"
    @click.stop="ui.requestChatNavigation(source.from_session_id, source.from_message_id)">
    <span class="source-title" :title="source.from_session_title">{{ source.from_session_title }}</span>
    <span class="source-id">#{{ source.from_session_id }}</span>
    <RiArrowRightUpLine size="12px" aria-hidden="true" />
  </button>
</template>

<script setup lang="ts">
import { RiArrowRightUpLine } from '@remixicon/vue'
import { useUiStore } from '@/stores/ui'
import type { ChatMessage } from '../chatTypes'

defineProps<{ source: NonNullable<ChatMessage['agentMessage']> }>()
const ui = useUiStore()
</script>

<style scoped>
.agent-message-source {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-xs);
  cursor: pointer;
}
.source-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.source-id { flex: none; font-variant-numeric: tabular-nums; }
.agent-message-source:is(:hover, :focus-visible) { color: var(--content-primary); }
.agent-message-source:is(:hover, :focus-visible) .source-title { text-decoration: underline; }
</style>
