<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '@/components/common/icons/Icon.vue'
import { showAppError } from '@/composables/core/useAppToast'
import { copyTextToClipboard } from '../gugu-chat/messages/copyTextToClipboard'

const props = withDefaults(defineProps<{
  text: string
  title?: string
  copiedTitle?: string
  size?: number
  resetMs?: number
}>(), {
  size: 13,
  resetMs: 1500,
})

const { t } = useI18n()
const copied = ref(false)
let resetTimer: ReturnType<typeof setTimeout> | null = null

const label = computed(() =>
  copied.value
    ? (props.copiedTitle ?? t('chatUi.copied'))
    : (props.title ?? t('chat.copy')),
)

function clearResetTimer() {
  if (resetTimer !== null) {
    clearTimeout(resetTimer)
    resetTimer = null
  }
}

async function handleCopy() {
  const ok = await copyTextToClipboard(props.text)
  if (!ok) {
    showAppError(t('chatUi.copyFailed'))
    return
  }
  copied.value = true
  clearResetTimer()
  resetTimer = setTimeout(() => {
    copied.value = false
    resetTimer = null
  }, props.resetMs)
}

onBeforeUnmount(clearResetTimer)
</script>

<template>
  <button
    class="gugu-copy-btn"
    :class="{ 'is-copied': copied }"
    type="button"
    :title="label"
    :aria-label="label"
    @click="handleCopy"
  >
    <Icon :name="copied ? 'status.success' : 'action.copy'" :size="size" />
  </button>
</template>

<style scoped>
.gugu-copy-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: none;
  color: var(--text-secondary, var(--content-secondary));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.12s, color 0.12s;
}
.gugu-copy-btn:hover {
  background: var(--gugu-chat-copy-hover-bg, var(--action-soft));
  color: var(--action-primary);
}
.gugu-copy-btn.is-copied {
  color: var(--action-primary);
}
.gugu-copy-btn:focus-visible {
  outline: 2px solid var(--action-primary);
  outline-offset: 1px;
}
.gugu-copy-btn :deep(svg) {
  display: block;
}
</style>
