<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ProviderSelect from './ProviderSelect.vue'
import SelectPopup from '../controls/SelectPopup.vue'

const props = defineProps({ baseUrl: { type: String, required: true }, disabled: Boolean })
const emit = defineEmits<{ 'update:baseUrl': [value: string] }>()
const { t } = useI18n()
const provider = [{ key: 'minimax', label: 'MiniMax' }]
const regions = [
  { value: 'https://api.minimax.cn', label: 'https://api.minimax.cn' },
  { value: 'https://api.minimax.io', label: 'https://api.minimax.io' },
]
const origin = computed(() => props.baseUrl.replace(/(?:\/v1)?\/$|\/v1$/u, ''))
</script>

<template>
  <div class="image-generation-destination">
    <ProviderSelect model-value="minimax" :providers="provider" :disabled="disabled" />
    <SelectPopup :model-value="origin" :options="regions" :aria-label="t('pageUi.baseUrl')" :disabled="disabled" @update:model-value="emit('update:baseUrl', String($event))" />
    <slot />
    <input value="MiniMax-H3-Image" class="form-input" :aria-label="t('adminLlmUi.modelName')" readonly />
  </div>
</template>

<style scoped>
.image-generation-destination { display: grid; gap: var(--space-sm); min-width: 0; }
</style>
