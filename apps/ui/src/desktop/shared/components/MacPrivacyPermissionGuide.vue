<script setup lang="ts">
import ActionButton from '@/components/common/controls/ActionButton.vue'

withDefaults(defineProps<{
  description: string
  actionLabel: string
  draggable?: boolean
}>(), {
  draggable: true,
})

const emit = defineEmits<{
  dragStart: []
  openSettings: []
}>()
</script>

<template>
  <div class="mac-privacy-guide" role="status">
    <div
      class="mac-privacy-drag"
      :class="{ 'is-static': !draggable }"
      :draggable="draggable"
      :title="description"
      @dragstart="draggable && ($event.preventDefault(), emit('dragStart'))"
    >
      <img
        src="/brand/app-icon-light-128.png"
        alt="Gugu"
        class="mac-privacy-icon"
        draggable="false"
      />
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
  cursor: grab;
  user-select: none;
  overflow: hidden;
  box-shadow: 0 2px 8px color-mix(in srgb, var(--content-primary) 14%, transparent);
}
.mac-privacy-drag:active { cursor: grabbing; }
.mac-privacy-drag.is-static { cursor: default; }
.mac-privacy-drag.is-static:active { cursor: default; }
.mac-privacy-icon {
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
}
.mac-privacy-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
  line-height: 1.5;
}
</style>
