<template>
  <div class="document-find-bar">
    <div v-if="!keyboardOnly" class="document-find-actions">
      <ActionButton ref="toggle" class="document-find-action" fit variant="secondary" :aria-expanded="open"
        :aria-controls="open ? panelId : undefined"
        :title="t(open ? 'sharedUi.close' : 'viewerUi.findInDocument')"
        :aria-label="t(open ? 'sharedUi.close' : 'viewerUi.findInDocument')" @click="open ? $emit('close') : $emit('open')">
        <Icon :name="open ? 'action.close' : 'action.search'" :size="14" />
      </ActionButton>
      <ActionButton v-if="canEdit" class="document-find-action" fit variant="secondary"
        :title="t('viewerUi.edit')" :aria-label="t('viewerUi.edit')" @click="$emit('edit')">
        <Icon name="action.edit" :size="14" />
      </ActionButton>
    </div>
    <div v-if="open" :id="panelId" ref="panel" class="document-find-popover"
      role="search" :aria-label="placeholder || t('viewerUi.findInDocument')">
      <SearchInput ref="input" :model-value="query" :placeholder="placeholder || t('viewerUi.findInDocument')"
        @update:model-value="updateQuery" @compositionstart="composing = true"
        @compositionend="finishComposition" @keydown="onInputKey" />
      <span v-if="query" class="document-find-count" role="status">
        {{ total ? t('viewerUi.findCount', { current, total }) : t('viewerUi.findNoMatches') }}
      </span>
      <ActionButton v-for="step in steps" :key="step.direction" class="document-find-action" fit variant="secondary" :disabled="!total"
        :title="t(step.label)" :aria-label="t(step.label)" @click="$emit('step', step.direction)">
        <Icon :name="step.icon" :size="14" />
      </ActionButton>
      <ActionButton v-if="keyboardOnly" class="document-find-action" fit variant="secondary"
        :title="t('sharedUi.close')" :aria-label="t('sharedUi.close')" @click="$emit('close')">
        <Icon name="action.close" :size="14" />
      </ActionButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import SearchInput from '@/components/common/controls/SearchInput.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Icon from '@/components/common/icons/Icon.vue'

defineProps<{ open: boolean; current: number; total: number; canEdit?: boolean; keyboardOnly?: boolean; placeholder?: string }>()
const query = defineModel<string>({ required: true })
const emit = defineEmits<{ open: []; close: []; step: [direction: 1 | -1]; edit: [] }>()
const { t } = useI18n()
const panelId = useId()
const panel = ref<HTMLElement>()
const input = ref<InstanceType<typeof SearchInput>>()
const toggle = ref<InstanceType<typeof ActionButton>>()
let composing = false
const steps = [
  { direction: -1, icon: 'action.chevron-back', label: 'viewerUi.findPrevious' },
  { direction: 1, icon: 'action.chevron-next', label: 'viewerUi.findNext' },
] as const
function updateQuery(value: string) {
  if (!composing) query.value = value
}
function finishComposition(event: CompositionEvent) {
  composing = false
  query.value = (event.target as HTMLInputElement).value
}
function onInputKey(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.isComposing || composing) return
  event.preventDefault()
  emit('step', event.shiftKey ? -1 : 1)
}
defineExpose({
  panelBounds: () => panel.value?.getBoundingClientRect(),
  focusInput: () => input.value?.focus(),
  focusToggle: () => (toggle.value?.$el as HTMLElement | undefined)?.focus({ preventScroll: true }),
})
</script>

<style scoped>
.document-find-bar {
  position: absolute;
  inset-block-start: var(--space-sm);
  inset-inline: var(--page-content-inset);
  z-index: 2;
  display: grid;
  justify-items: end;
  gap: var(--space-xs);
  pointer-events: none;
}
.document-find-actions,
.document-find-popover {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  pointer-events: auto;
}
.document-find-popover {
  box-sizing: border-box;
  width: min(100%, 20rem);
  flex-wrap: wrap;
  justify-content: flex-end;
  padding: var(--popup-surface-padding);
  border: 1px solid var(--popup-surface-border);
  border-radius: var(--popup-surface-radius);
  background: var(--popup-surface-bg);
  box-shadow: var(--popup-surface-shadow), inset 0 1px 0 var(--popup-surface-highlight);
  backdrop-filter: var(--popup-surface-blur);
}
.document-find-popover :deep(.search-input) {
  flex: 1 1 6rem;
  min-width: 0;
}
.document-find-action.app-action-button.is-fit {
  flex: 0 0 var(--control-height-sm);
  width: var(--control-height-sm);
  padding: 0;
}
.document-find-popover :deep(.search-input),
.document-find-action.app-action-button.is-fit {
  box-sizing: border-box;
  height: var(--control-height-sm);
  min-height: var(--control-height-sm);
}
.document-find-count {
  color: var(--content-secondary);
  font-size: var(--font-size-xs);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
</style>
