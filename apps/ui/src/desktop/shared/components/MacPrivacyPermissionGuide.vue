<script setup lang="ts">
import { PhBird } from '@phosphor-icons/vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'

defineProps<{
  description: string
  actionLabel: string
}>()

const emit = defineEmits<{
  dragStart: []
  openSettings: []
}>()
</script>

<template>
  <div class="mac-privacy-guide" role="status">
    <div
      class="mac-privacy-drag"
      draggable="true"
      :title="description"
      @dragstart.prevent="emit('dragStart')"
    >
      <PhBird :size="24" weight="duotone" aria-hidden="true" />
    </div>
    <div class="mac-privacy-copy">
      <span>{{ description }}</span>
      <ActionButton fit variant="secondary" type="button" @click="emit('openSettings')">
        {{ actionLabel }}
      </ActionButton>
    </div>
  </div>
</template>

<style scoped>
.mac-privacy-guide {
  display: flex;
  align-items: center;
  gap: var(--space-md);
  margin-top: var(--space-xs);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-xs);
  border: 1px solid color-mix(in srgb, var(--status-danger) 24%, transparent);
  background: color-mix(in srgb, var(--status-danger) 8%, var(--surface-panel));
  font-size: var(--font-size-xs);
  color: var(--content-primary);
}
.mac-privacy-drag {
  flex: none;
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  border-radius: 12px;
  border: 1px dashed color-mix(in srgb, var(--action-primary) 55%, transparent);
  background: var(--surface-panel);
  color: var(--action-primary);
  cursor: grab;
  user-select: none;
}
.mac-privacy-drag:active { cursor: grabbing; }
.mac-privacy-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
  line-height: 1.5;
}
</style>
