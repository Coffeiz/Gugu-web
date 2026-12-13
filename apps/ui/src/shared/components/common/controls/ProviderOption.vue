<template>
  <button type="button" class="provider-option" :aria-pressed="selected" @click="$emit('choose')">
    <slot name="icon" />
    <span><slot /></span>
    <FlipChevron aria-hidden="true" />
  </button>
</template>

<script setup lang="ts">
import FlipChevron from './FlipChevron.vue'
defineProps<{ selected?: boolean }>()
defineEmits<{ choose: [] }>()
</script>

<style scoped>
.provider-option {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm);
  border: 1px solid transparent;
  border-radius: var(--radius-xs);
  background: transparent;
  color: var(--content-primary);
  font: inherit;
  text-align: start;
  cursor: pointer;
  transition: background-color var(--motion-hover-control) var(--motion-ease-standard);
}
.provider-option span { flex: 1; min-width: 0; }
.provider-option:hover { background: var(--option-bg-hover); }
.provider-option[aria-pressed='true'] { background: var(--option-bg-active); }
.provider-option:focus-visible { outline: 2px solid var(--border-focus); outline-offset: -2px; }
</style>
