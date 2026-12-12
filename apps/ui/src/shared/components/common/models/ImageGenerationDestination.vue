<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  ARK_IMAGE_ORIGIN, isRetiredSeedreamModel, SEEDREAM_IMAGE_MODEL, seedreamModel, seedreamModelLabel,
} from '@gugu/core/models/seedream'
import { useI18n } from 'vue-i18n'
import ModelPicker from './ModelPicker.vue'
import ProviderSelect from './ProviderSelect.vue'
import SelectPopup from '../controls/SelectPopup.vue'

const props = defineProps<{
  provider: string
  baseUrl: string
  model: string
  disabled?: boolean
  minimaxOnly?: boolean
  apiKey?: string
  fetchModels?: () => Promise<string[]>
}>()
const emit = defineEmits<{
  'update:baseUrl': [value: string]
  'update:model': [value: string]
  'change-provider': [target: { provider: 'minimax' | 'volcengine'; api_format: string; base_url: string; model: string }]
}>()
const { t } = useI18n()
const minimax = { provider: 'minimax', api_format: 'minimax-image', base_url: 'https://api.minimax.cn', model: 'MiniMax-H3-Image' } as const
const ark = { provider: 'volcengine', api_format: 'ark-image', base_url: ARK_IMAGE_ORIGIN, model: SEEDREAM_IMAGE_MODEL } as const
const regions = [
  { value: minimax.base_url, label: minimax.base_url },
  { value: 'https://api.minimax.io', label: 'https://api.minimax.io' },
]
const isArk = computed(() => props.provider === 'volcengine')
const providers = computed(() => [
  { key: 'minimax', label: 'MiniMax' },
  ...(!props.minimaxOnly ? [{ key: 'volcengine', label: t('profileByokUi.imageGenerationArk') }] : []),
])
const origin = computed(() => props.baseUrl.replace(/(?:\/v1)?\/$|\/v1$/u, ''))
const available = ref<string[] | null>(null)
const menuOpen = ref(false)
const query = ref('')
const loading = ref(false)
const error = ref('')
let requestVersion = 0

function clearList() {
  requestVersion++
  available.value = null
  menuOpen.value = false
  query.value = ''
  error.value = ''
  loading.value = false
}

watch(() => [props.provider, props.baseUrl, props.apiKey], clearList)
onBeforeUnmount(clearList)

async function loadModels() {
  if (!props.fetchModels || loading.value || props.disabled) return
  clearList()
  const version = requestVersion
  loading.value = true
  menuOpen.value = true
  try {
    const models = await props.fetchModels()
    if (version === requestVersion) available.value = models
  } catch (reason) {
    if (version === requestVersion) error.value = reason instanceof Error ? reason.message : t('profileByokUi.imageGenerationLoadFailed')
  } finally {
    if (version === requestVersion) loading.value = false
  }
}

function optionLabel(id: string) {
  const name = seedreamModelLabel(id)
  if (seedreamModel(id)) return `${name} · ${id}`
  const status = t(isRetiredSeedreamModel(id) ? 'profileByokUi.imageGenerationArkRetired' : 'profileByokUi.imageGenerationArkUnsupported')
  return `${name === id ? id : `${name} · ${id}`} · ${status}`
}

function editModel(value: string) {
  query.value = value
  emit('update:model', value.trim())
}

function selectModel(value: string) {
  emit('update:model', value)
  query.value = ''
  menuOpen.value = false
}

function selectProvider(provider: string) {
  if (provider !== props.provider) emit('change-provider', provider === 'volcengine' ? ark : minimax)
}
</script>

<template>
  <div class="image-generation-destination">
    <ProviderSelect :model-value="provider" :providers="providers" :disabled="disabled || minimaxOnly" @update:model-value="selectProvider" />
    <input v-if="isArk" :value="ark.base_url" class="form-input" :aria-label="t('pageUi.baseUrl')" readonly />
    <SelectPopup v-else :model-value="origin" :options="regions" :aria-label="t('pageUi.baseUrl')" :disabled="disabled" @update:model-value="emit('update:baseUrl', String($event))" />
    <slot />
    <ModelPicker v-if="isArk" :model-value="model" :models="available ?? []" :open="menuOpen"
      :loading="loading" :disabled="disabled" :input-disabled="disabled" :show-fetch="Boolean(fetchModels)"
      :error="error" :filter-query="query" :option-label="optionLabel" :option-disabled="id => !seedreamModel(id)"
      :aria-label="t('profileByokUi.imageGenerationArkModel')" :placeholder="t('profileByokUi.imageGenerationArkModel')"
      @update:model-value="editModel" @open="menuOpen = available !== null || Boolean(error)"
      @fetch="loadModels" @close="menuOpen = false" @select="selectModel" />
    <input v-else :value="minimax.model" class="form-input" :aria-label="t('adminLlmUi.modelName')" readonly />
  </div>
</template>

<style scoped>
.image-generation-destination { display: grid; gap: var(--space-sm); min-width: 0; }
</style>
