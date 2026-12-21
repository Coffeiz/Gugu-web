<template>
  <div ref="root" class="model-picker">
    <div ref="anchor" class="model-picker-row">
      <input :value="modelValue" class="form-input" :placeholder="placeholder" :aria-label="ariaLabel || t('adminLlmUi.modelName')" :disabled="inputDisabled" :aria-controls="open ? listId : undefined" @input="typing = true; $emit('update:modelValue', ($event.target as HTMLInputElement).value)" @focus="typing = false; $emit('open')" @keydown.esc.stop="$emit('close')" />
      <button v-if="showFetch" type="button" class="model-fetch-btn" :disabled="loading || disabled" @mousedown.prevent @click="typing = false; $emit('fetch')">{{ t(loading ? 'profileByokUi.gettingModels' : 'profileByokUi.getModels') }}</button>
    </div>
    <PopupMenu :show="open" :anchor="anchor" placement="auto" match-anchor-width popup-class="model-options-host">
      <div :id="listId" class="model-options" role="listbox" :aria-label="t('adminLlmUi.modelName')">
        <div v-if="error" class="model-option-hint error" role="alert">{{ error }}</div>
        <div v-else-if="loading" class="model-option-hint" role="status">{{ t('profileByokUi.gettingModels') }}</div>
        <div v-else-if="!directory.length" class="model-option-hint">{{ t('profileByokUi.noModels') }}</div>
        <div v-else-if="!filteredModels.length" class="model-option-hint">{{ t('profileByokUi.noModelsMatch', { kw: modelValue }) }}</div>
        <button v-for="model in error && !offlineModels.length ? [] : filteredModels" :key="model" type="button" class="model-option" role="option" :aria-selected="modelValue === model" :disabled="optionDisabled?.(model)" @mousedown.prevent @click="$emit('select', model)">{{ optionLabel?.(model) ?? model }}</button>
      </div>
    </PopupMenu>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import PopupMenu from '@/components/common/overlays/PopupMenu.vue'
const props = defineProps({
  modelValue: { type: String, default: '' },
  models: { type: Array as PropType<string[]>, default: () => [] },
  offlineModels: { type: Array as PropType<string[]>, default: () => [] },
  open: Boolean,
  loading: Boolean,
  disabled: Boolean,
  inputDisabled: Boolean,
  ariaLabel: String,
  filterQuery: String,
  optionLabel: Function as PropType<(id: string) => string>,
  optionDisabled: Function as PropType<(id: string) => boolean>,
  showFetch: { type: Boolean, default: true },
  error: { type: String, default: '' },
  placeholder: { type: String, default: '' },
})
const emit = defineEmits<{ 'update:modelValue': [value: string]; fetch: []; open: []; close: []; select: [value: string] }>()
const { t } = useI18n()
const listId = useId()
const root = ref<HTMLElement | null>(null)
const anchor = ref<HTMLElement | null>(null)
const directory = computed(() => props.models.length ? props.models : props.offlineModels)
const typing = ref(false)
const query = computed(() => {
  const value = props.offlineModels.length && !typing.value ? '' : props.modelValue
  return (props.filterQuery ?? value).trim().toLowerCase()
})
const filteredModels = computed(() => directory.value.filter(model =>
  model.toLowerCase().includes(query.value) || props.optionLabel?.(model).toLowerCase().includes(query.value),
))
function closeOutside(event: MouseEvent) {
  if (props.open && !root.value?.contains(event.target as Node)) emit('close')
}
onMounted(() => document.addEventListener('mousedown', closeOutside))
onBeforeUnmount(() => document.removeEventListener('mousedown', closeOutside))
</script>

<style scoped>
.model-picker { min-width: 0; }
.model-picker-row { display: flex; gap: 6px; min-width: 0; }
.form-input { flex: 1; width: 100%; min-width: 0; box-sizing: border-box; }
.model-fetch-btn { flex: 0 0 auto; padding: 6px 10px; border: 1px solid var(--control-border); border-radius: 8px; background: var(--control-bg); color: var(--text-secondary); font: inherit; font-size: 12px; cursor: pointer; }
.model-fetch-btn:disabled { opacity: .5; cursor: default; }
:global(.popup-menu-host.model-options-host) { max-height: min(180px, calc(100dvh - 12px)); box-sizing: border-box; }
.model-option { display: block; width: 100%; padding: 7px 9px; border: 0; border-radius: 6px; background: transparent; color: var(--text-primary); text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.model-option + .model-option { margin-block-start: var(--option-gap); }
.model-option:disabled { color: var(--text-secondary); cursor: default; }
.model-option:hover:not(:disabled) { background: var(--control-bg-hover); }
.model-option-hint { padding: 7px 9px; color: var(--text-secondary); font-size: 11px; overflow-wrap: anywhere; }
.model-option-hint.error { color: var(--status-danger); }
</style>
