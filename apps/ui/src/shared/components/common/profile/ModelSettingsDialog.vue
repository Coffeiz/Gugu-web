<script setup lang="ts">
import BaseModal from '@/components/common/overlays/BaseModal.vue'

defineProps({
  show: Boolean,
  title: { type: String, required: true },
  width: { type: String, default: '520px' },
  error: { type: String, default: '' },
  message: { type: String, default: '' },
})
defineEmits<{ close: []; 'after-close': [] }>()
</script>

<template>
  <BaseModal :show="show" teleport-to="body" :width="width" background="var(--surface-card-solid)" blur="none" @close="$emit('close')" @after-close="$emit('after-close')">
    <div class="byok-editor byok-editor--new" role="dialog" aria-modal="true" :aria-label="title">
      <div class="byok-editor-title">{{ title }}</div>
      <div class="byok-form-grid"><slot /></div>
      <div v-if="$slots.actions || error || message" class="byok-editor-actions">
        <span v-if="error || message" class="byok-editor-feedback" :class="error ? 'is-error' : 'is-success'" :role="error ? 'alert' : 'status'">{{ error || message }}</span>
        <slot name="actions" />
      </div>
      <slot name="status" />
    </div>
  </BaseModal>
</template>

<style scoped src="./profile-byok-layout.css"></style>
<style scoped>
.byok-editor :deep(.form-input) { height: 34px; box-sizing: border-box; }
.byok-editor-feedback.is-error { color: var(--status-danger); }
.byok-editor-feedback.is-success { color: var(--status-success); }
.byok-editor--new {
  margin: 0;
  min-height: 0;
  padding: var(--space-lg);
  max-height: calc(100dvh - var(--space-xl) * 2);
  overflow-y: auto;
  border: 0;
  background: transparent;
}
</style>
