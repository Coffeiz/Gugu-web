<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { seedreamModelLabel } from '@gugu/core/models/seedream'
import { useI18n } from 'vue-i18n'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import ImageGenerationDestination from '@/components/common/models/ImageGenerationDestination.vue'
import ModelSettingsDialog from '@/components/common/profile/ModelSettingsDialog.vue'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import ModelPresetCard from '../../components/ModelPresetCard.vue'
import ModelPresetList from '../../components/ModelPresetList.vue'
import { useImagePresets, type ImagePreset, type ImagePresetDraft } from '../useImagePresets'

const props = defineProps<{ priced?: boolean }>()
const priceValid = computed(() => !props.priced || !draft.value?.price_cny || /^\d{1,4}(?:\.\d{1,6})?$/.test(draft.value?.price_cny ?? ''))

const { t } = useI18n()
const { items, activeId, loading, busy, notice, error, loadError, load, resetFeedback, save, test, fetchModels, activate, deactivate, remove } = useImagePresets()
const draft = ref<ImagePresetDraft | null>(null)
const saved = computed(() => items.value.find(item => item.id === draft.value?.id))
const canTest = computed(() => Boolean(draft.value?.model &&
  (draft.value.api_key.trim() || (saved.value?.provider === draft.value.provider && saved.value.base_url === draft.value.base_url))))
const canSave = computed(() => priceValid.value && canTest.value)


function open(item?: ImagePreset) {
  resetFeedback()
  draft.value = item ? { id: item.id, provider: item.provider, base_url: item.base_url,
    model: item.model, api_key: '', ...(props.priced && { price_cny: Number(item.price_cny) > 0 ? item.price_cny : null }) }
    : { provider: 'minimax', base_url: 'https://api.minimax.cn', model: 'MiniMax-H3-Image', api_key: '', ...(props.priced && { price_cny: null }) }
}

function close() {
  if (busy.value) return
  draft.value = null
  resetFeedback()
}

async function saveDraft() {
  if (draft.value && canSave.value && await save(draft.value)) close()
}

async function confirmRemove(item: ImagePreset) {
  if (await confirmDialog({
    title: t('profileByokUi.deleteTitle'),
    message: t('desktopAgentModel.deleteMessage', { model: `${item.model} · ${item.base_url}` }),
    tone: 'danger', confirmText: t('agent.delete'),
  })) await remove(item.id)
}

async function confirmDeactivate() {
  if (await confirmDialog({
    title: t('profileByokUi.disableModel'), message: t('profileByokUi.imageGenerationDeactivate'),
    confirmText: t('profileByokUi.disableModel'),
  })) await deactivate()
}

onMounted(load)
</script>

<template>
  <ModelPresetList
    :title="t('profileByokUi.imageGeneration')"
    :description="t('profileByokUi.imageGenerationPresetHint')"
    :loading="loading"
    :empty="!items.length && !loadError"
    :empty-text="t('profileByokUi.emptyImageGeneration')"
    :create-disabled="busy"
    @create="open()"
  >
    <ModelPresetCard
      v-for="item in items"
      :key="item.id"
      :model="item.provider === 'volcengine' ? seedreamModelLabel(item.model) : item.model"
      :provider="item.provider === 'volcengine' ? t('profileByokUi.imageGenerationArk') : item.provider"
      :active="item.id === activeId"
      :detail="priced ? item.base_url + ' · ' + (Number(item.price_cny) > 0 ? '¥' + item.price_cny + ' / 张' : '免费') : item.base_url"
      :credential="t('profileByokUi.encrypted')"
      :actions="[
        { id: 'edit', label: t('agent.edit'), disabled: busy, run: () => open(item) },
        { id: 'test', label: t('agent.test'), disabled: busy, run: () => test({ ...item, api_key: '' }) },
        item.id === activeId
          ? { id: 'deactivate', label: t('profileByokUi.disableModel'), disabled: busy, run: confirmDeactivate }
          : { id: 'activate', variant: 'activate', label: t('profileByokUi.setDefault'), disabled: busy, run: () => activate(item.id) },
        { id: 'delete', variant: 'del', label: t('agent.delete'), disabled: busy, run: () => confirmRemove(item) },
      ]"
    />
    <template #feedback>
      <div v-if="loadError" class="llm-msg llm-msg--error" role="alert">
        {{ loadError }}
        <ActionButton type="button" fit variant="secondary" :disabled="busy" @click="load">{{ t('profileByokUi.imageGenerationRetry') }}</ActionButton>
      </div>
      <p v-if="!draft && (error || notice)" class="llm-msg" :class="{ 'llm-msg--error': error }" role="status">{{ error || notice }}</p>
    </template>
  </ModelPresetList>

  <ModelSettingsDialog :show="Boolean(draft)" :title="t(draft?.id ? 'adminLlmUi.editPreset' : 'adminLlmUi.newPreset')" :error="error" :message="notice" @close="close">
    <template v-if="draft">
      <ImageGenerationDestination v-model:base-url="draft.base_url" v-model:model="draft.model" :provider="draft.provider"
        :disabled="busy" :minimax-only="priced" :api-key="draft.api_key" :fetch-models="() => fetchModels(draft!)" @change-provider="Object.assign(draft, { provider: $event.provider, base_url: $event.base_url, model: $event.model, api_key: '' })">
        <input v-model="draft.api_key" class="form-input" type="password" autocomplete="new-password" :aria-label="t('profileByokUi.apiKey')" :placeholder="t(saved ? 'profileByokUi.apiKeyKeep' : 'profileByokUi.apiKey')" :disabled="busy" />
      </ImageGenerationDestination>
      <slot v-if="priced" name="price" :draft="draft" :busy="busy" />
    </template>
    <template v-if="draft" #actions>
      <ActionButton type="button" fit variant="secondary" :disabled="busy || !canTest" @click="test(draft)">{{ t('profileByokUi.test') }}</ActionButton>
      <ActionButton type="button" fit variant="secondary" :disabled="busy" @click="close">{{ t('profileByokUi.cancel') }}</ActionButton>
      <ActionButton type="button" fit :disabled="busy || !canSave" @click="saveDraft">{{ t('profileByokUi.saveConfig') }}</ActionButton>
    </template>
  </ModelSettingsDialog>
</template>

<style scoped src="../../components/model-presets.css"></style>
