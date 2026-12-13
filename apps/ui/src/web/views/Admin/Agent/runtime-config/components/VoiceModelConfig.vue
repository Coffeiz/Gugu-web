<template>
  <ModelPresetList
    :title="t('profileByokUi.speechModel')"
    :description="t('agentConfigUi.voiceHint')"
    :loading="loading"
    :empty="!items.length"
    :empty-text="t('agentConfigUi.voiceEmpty')"
    @create="openCreate"
  >
    <ModelPresetCard
      v-for="item in items"
      :key="item.id"
      :model="item.model"
      :provider="item.provider"
      :active="item.id === activeId"
      :detail="item.api_format"
      :credential="item.api_key || t(item.has_api_key ? 'profileByokUi.encrypted' : 'agent.unsetKey')"
      :actions="[
        { id: 'edit', label: t('agent.edit'), run: () => openEdit(item) },
        { id: 'test', label: t(testingId === item.id ? 'agent.testing' : 'agent.test'), disabled: testingId !== null, run: () => test({ ...item, api_key: '' }) },
        item.id === activeId
          ? { id: 'deactivate', label: t('agentConfigUi.voiceDeactivate'), disabled: !!activatingId, run: confirmDeactivate }
          : { id: 'activate', variant: 'activate', label: t(activatingId === item.id ? 'agent.switching' : 'agentConfigUi.voiceUse'), disabled: !!activatingId, run: () => activate(item.id) },
        { id: 'delete', variant: 'del', label: t('agent.delete'), disabled: !!deletingId, run: () => confirmDelete(item) },
      ]"
    />
    <template #feedback>
      <div v-if="message && !editorOpen" class="llm-msg" :class="{ 'llm-msg--error': messageIsError }" role="status">{{ message }}</div>
    </template>
  </ModelPresetList>
  <VoicePresetEditor :allow-local="allowLocal" :show="editorOpen" :draft="draft" :is-new="isNew" :saving="saving" :testing="testingId !== null" :error="error" :message="message" :load-models="() => loadModels(draft)" @close="editorOpen = false" @save="saveDraft" @test="testDraft" />
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import ModelPresetCard from '../../components/ModelPresetCard.vue'
import ModelPresetList from '../../components/ModelPresetList.vue'
import { speechProviderDefaults } from '@/utils/speechModelConfig'
import VoicePresetEditor from './VoicePresetEditor.vue'
import { useVoicePresets, type VoicePreset, type VoicePresetDraft } from '../useVoicePresets'

const { t } = useI18n()
defineProps({ allowLocal: { type: Boolean, default: true } })

const voice = useVoicePresets()
const { items, activeId, loading, saving, activatingId, deletingId, testingId, error, message, messageIsError, fetchItems, save, activate, deactivate, remove, test, loadModels, resetFeedback } = voice
const editorOpen = ref(false)
const isNew = ref(true)
const draft = ref<VoicePresetDraft>(emptyDraft())

function emptyDraft(): VoicePresetDraft {
  return { ...speechProviderDefaults('openai'), dashscope_service: 'qwen3-asr' } as VoicePresetDraft
}

function openCreate() {
  resetFeedback()
  isNew.value = true
  draft.value = emptyDraft()
  editorOpen.value = true
}

function openEdit(item: VoicePreset) {
  resetFeedback()
  isNew.value = false
  draft.value = { ...item, api_key: '' }
  editorOpen.value = true
}

async function saveDraft() {
  if (await save(draft.value)) editorOpen.value = false
}

async function testDraft() {
  await test(draft.value)
}

async function confirmDeactivate() {
  if (await confirmDialog({ title: t('agentConfigUi.voiceDeactivate'), message: t('agentConfigUi.voiceDeactivateMessage'), confirmText: t('agentConfigUi.voiceDeactivate') })) await deactivate()
}

async function confirmDelete(item: VoicePreset) {
  const confirmed = await confirmDialog({
    title: t('agentConfigUi.voiceDeleteTitle'),
    message: t('agentConfigUi.voiceDeleteMessage', { name: item.model }),
    tone: 'danger',
    confirmText: t('agent.delete'),
  })
  if (confirmed) await remove(item.id)
}

onMounted(fetchItems)
</script>


<style scoped src="../../components/model-presets.css"></style>
