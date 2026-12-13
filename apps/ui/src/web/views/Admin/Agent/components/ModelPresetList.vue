<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

defineProps({
  title: { type: String, required: true },
  description: { type: String, required: true },
  loading: Boolean,
  empty: Boolean,
  emptyText: { type: String, required: true },
  createDisabled: Boolean,
})
defineEmits<{ create: [] }>()
</script>

<template>
  <section>
    <div class="presets-header">
      <div>
        <h3 class="presets-title">{{ title }}</h3>
        <p class="presets-desc">{{ description }}</p>
      </div>
      <div class="presets-header-right">
        <slot name="header-controls" />
        <button type="button" class="btn-primary" :disabled="createDisabled" @click="$emit('create')">
          <svg aria-hidden="true" width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6.5 1v11M1 6.5h11"/></svg>
          {{ t('agent.createPreset') }}
        </button>
      </div>
    </div>
    <div v-if="loading" class="admin-state admin-state--compact" role="status">{{ t('agent.loading') }}</div>
    <p v-else-if="empty" class="admin-state admin-state--compact">{{ emptyText }}</p>
    <div v-else class="preset-list"><slot /></div>
    <slot name="feedback" />
  </section>
</template>

<style scoped src="./model-presets.css"></style>
