<template>
  <ModelSettingsDialog :show="show" :title="t(isNew ? 'adminLlmUi.newPreset' : 'adminLlmUi.editPreset')" :error="error" :message="message" @close="$emit('close')">
    <SpeechModelFields :draft="draft" v-model:api-key="draft.api_key" :keep-key="!!draft.has_api_key" :allow-local="allowLocal" :load-models="loadModels" />
    <template #actions>
      <ActionButton type="button" fit variant="secondary" :disabled="testing || saving || !canSave" @click="$emit('test')">{{ t(testing ? 'agent.testing' : 'agent.test') }}</ActionButton>
      <ActionButton type="button" fit variant="secondary" :disabled="saving" @click="$emit('close')">{{ t('adminLlmUi.cancel') }}</ActionButton>
      <ActionButton type="button" fit :disabled="saving || testing || !canSave" @click="$emit('save')">{{ t(saving ? 'adminLlmUi.saving' : 'adminLlmUi.save') }}</ActionButton>
    </template>
  </ModelSettingsDialog>
</template>

<script setup lang="ts">
import { computed, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import ModelSettingsDialog from '@/components/common/profile/ModelSettingsDialog.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import SpeechModelFields from '@/components/common/models/SpeechModelFields.vue'
import type { VoicePresetDraft } from '../useVoicePresets'

const props = defineProps({
  show: Boolean,
  allowLocal: { type: Boolean, default: true },
  draft: { type: Object as PropType<VoicePresetDraft>, required: true },
  isNew: Boolean,
  saving: Boolean,
  testing: Boolean,
  error: { type: String, default: '' },
  message: { type: String, default: '' },
  loadModels: { type: Function as PropType<() => Promise<string[]>>, required: true },
})
defineEmits<{ close: []; save: []; test: [] }>()
const { t } = useI18n()
const canSave = computed(() => !!props.draft.model.trim())
</script>
