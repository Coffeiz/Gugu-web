<script setup lang="ts">
import { computed, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { MODEL_PROVIDERS } from '@/utils/modelProviders'

interface PresetAction {
  id: string
  label: string
  run: () => unknown
  variant?: 'activate' | 'del'
  disabled?: boolean
  pending?: boolean
}

const props = defineProps({
  model: { type: String, required: true },
  provider: { type: String, required: true },
  active: Boolean,
  detail: String,
  credential: { type: String, required: true },
  actions: { type: Array as PropType<PresetAction[]>, required: true },
})
const { t } = useI18n()
const providerLabel = computed(() => {
  const provider = MODEL_PROVIDERS.find(item => item.value === props.provider)
  return provider ? t(provider.labelKey) : props.provider
})
</script>

<template>
  <article class="preset-card" :class="{ 'preset-card--active': active }">
    <span class="provider-dot" :class="`dot-${provider}`" aria-hidden="true"></span>
    <div class="preset-card-body">
      <div class="preset-card-top">
        <span class="preset-name">{{ model }}</span>
        <span v-if="active" class="active-badge">{{ t('agent.current') }}</span>
        <span class="provider-label">{{ providerLabel }}</span>
      </div>
      <div class="preset-card-meta">
        <span v-if="detail" class="preset-meta-item" :title="detail">{{ detail }}</span>
        <slot name="metadata" />
        <span class="preset-key" :title="credential">{{ credential }}</span>
      </div>
    </div>
    <div class="preset-card-actions">
      <button
        v-for="action in actions"
        :key="action.id"
        type="button"
        class="pca-btn"
        :class="[action.variant && `pca-btn--${action.variant}`, { 'pca-btn--pending': action.pending }]"
        :disabled="action.disabled"
        @click="action.run()"
      >{{ action.label }}</button>
    </div>
  </article>
</template>

<style scoped>
.preset-card {
  display: flex; align-items: center; gap: 14px;
  background: var(--control-bg);
  border: 1px solid var(--control-border); border-radius: 14px;
  padding: 14px 16px;
  transition: border-color 0.2s, background 0.2s;
}
.preset-card--active {
  background: var(--action-soft);
  border-color: var(--input-border-focus);
}

.provider-dot {
  display: block; width: 10px; height: 10px; border-radius: 50%;
  flex-shrink: 0; background: var(--action-primary);
}
.dot-openai { background: var(--status-success); }
.dot-anthropic { background: var(--status-warning); }
.dot-qwen { background: var(--status-info); }
.dot-deepseek { background: var(--status-info); }
.dot-minimax { background: var(--action-primary); }
.dot-mimo { background: var(--status-warning); }
.dot-glm { background: var(--status-info); }
.preset-card-body { flex: 1; min-width: 0; }
.preset-card-top  { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
.preset-name { min-width: 0; overflow-wrap: anywhere; font-size: 14px; font-weight: 600; color: var(--text-primary); }
.active-badge {
  font-size: 10px; font-weight: 700; letter-spacing: 0.05em;
  padding: 1px 7px; border-radius: 20px;
  background: var(--action-soft); color: var(--action-primary);
  border: 1px solid var(--input-border-focus);
}
.provider-label {
  font-size: 11px; color: var(--text-secondary);
  background: var(--control-bg); border-radius: 5px; padding: 1px 6px;
}
.preset-card-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 12px; min-width: 0; }
.preset-meta-item, :slotted(.preset-meta-item) { min-width: 0; font-size: 12px; color: var(--text-secondary); overflow-wrap: anywhere; }
:slotted(.preset-meta-think), :slotted(.preset-meta-media) { display: inline-flex; align-items: center; gap: 3px; }
:slotted(.preset-meta-think) { color: var(--action-primary); background: var(--action-soft); padding: 1px 6px; border-radius: 4px; }
:slotted(.preset-meta-media) { color: var(--status-info); background: var(--status-info-bg); padding: 1px 6px; border-radius: 4px; }
.preset-key   { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 11px; color: var(--text-secondary); font-family: var(--font-family-mono); }

.preset-card-actions { display: flex; gap: 6px; align-items: center; flex-shrink: 0; }
.pca-btn {
  padding: 5px 12px; border-radius: 8px; font-size: 12px; font-weight: 500;
  border: 1px solid var(--control-border); background: var(--control-bg);
  color: var(--text-secondary); cursor: pointer; transition: all 0.15s;
}
.pca-btn:hover:not(:disabled) { background: var(--control-bg-hover); color: var(--text-primary); }
.pca-btn:disabled { opacity: 0.5; cursor: default; }

.pca-btn--activate {
  border-color: var(--input-border-focus); background: var(--action-soft);
  color: var(--action-primary);
}
.pca-btn--activate:hover:not(:disabled) { background: var(--action-soft-hover); color: var(--action-primary); }
.pca-btn--del { color: var(--status-danger); }
.pca-btn--del:hover:not(:disabled) { background: var(--status-danger-bg); color: var(--status-danger); }
.pca-btn--pending { opacity: 0.6; cursor: default; }
@media (max-width: 760px) {
  .preset-card { flex-wrap: wrap; }
  .preset-card-body { flex-basis: calc(100% - 24px); }
  .preset-card-actions { width: 100%; justify-content: flex-end; flex-wrap: wrap; }
}
</style>
