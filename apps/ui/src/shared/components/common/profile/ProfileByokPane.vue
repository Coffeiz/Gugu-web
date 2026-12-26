<template>
  <div :class="{ 'profile-byok-pane--settings': !compact, 'profile-byok-pane--compact': compact, 'profile-byok-pane--onboarding': onboarding }">
    <div class="pm-section">
      <div v-if="needsReconfigure" class="pm-msg err">{{ t('profileByokUi.reconfigure') }}</div>
      <div v-if="loading && !hasLoaded" class="pm-field-hint">{{ t('profileByokUi.loading') }}</div>
      <div v-if="error" class="pm-msg err" role="alert">{{ error }}</div>
      <template v-if="hasLoaded || !loading">
        <div v-for="group in visibleGroups" :key="group.value" class="byok-group">
          <div class="byok-group-heading">
            <h3 class="byok-group-title">{{ t(group.labelKey) }}</h3>
            <button v-if="personalEnabled" type="button" class="pm-style-chip" @click="openEditor(group.value)">
              <Icon name="action.add" size="sm" />
              {{ t('profileByokUi.addModel') }}
            </button>
          </div>
          <div v-if="(hostOptions[group.value] && !singlePreset(group.value)) || (group.value === 'llm' && !onboarding && defaultModelOptions.length)" class="byok-default-model">
            <span>{{ t('profileByokUi.defaultModel') }}</span>
            <ModelSelectPopup :device="!!deviceApi" :model-value="hostOptions[group.value]?.value ?? defaultModelValue"
              :options="hostOptions[group.value]?.options ?? defaultModelOptions"
              :placeholder="t('chatComposer.model')" :aria-label="t('profileByokUi.defaultModel')"
              :disabled="saving || changingDefault"
              @update:model-value="hostOptions[group.value] ? chooseHostModel(group.value, $event) : setDefaultModel($event)" />
          </div>
          <div v-if="cloudFor(group.value)" class="byok-card byok-cloud"
            :class="{ 'is-selected': cloudFor(group.value)?.selected }">
            <div class="byok-summary">
              <span class="byok-summary-icon"><Icon name="resource.cloud" /></span>
              <div class="byok-summary-copy">
                <p class="byok-summary-title">{{ singlePreset(group.value)?.model ?? t('profileByokUi.cloudVoice') }}</p>
                <p class="byok-summary-hint">{{ singlePreset(group.value) ? t(deviceApi ? 'chatComposer.hostModels' : 'chatComposer.serverModels') + ' · ' + providerLabel(singlePreset(group.value)!.provider) : t(group.value === 'image_generation' ? 'profileByokUi.cloudImageDescription' : 'profileByokUi.cloudVoiceDescription') }}</p>
              </div>
            </div>
            <span v-if="cloudFor(group.value)?.selected" class="byok-cloud-state">
              <Icon name="status.success" size="sm" />
              {{ t('profileByokUi.enabled') }}
            </span>
            <ActionButton v-else fit variant="secondary" :disabled="saving" @click="selectCloud(group.value)">
              {{ t('profileByokUi.enableModel') }}
            </ActionButton>
          </div>
          <div v-else-if="!hostOptions[group.value] && !itemsFor(group.value).length" class="byok-summary byok-empty">
            <span class="byok-summary-icon"><Icon :name="group.icon" /></span>
            <div class="byok-summary-copy">
              <p class="byok-summary-title">{{ t(group.emptyTitleKey) }}</p>
              <p class="byok-summary-hint">{{ t(group.emptyHintKey) }}</p>
            </div>
          </div>
          <div v-if="itemsFor(group.value).length" class="byok-card-grid">
            <template v-for="item in itemsFor(group.value)" :key="item.id">
            <div class="byok-card">
              <div class="byok-card-head">
                <div class="byok-card-main">
                  <div class="byok-name">{{ providerLabel(item.provider) }}<span v-if="item.model"> · {{ item.provider === 'volcengine' ? seedreamModelLabel(item.model) : item.model }}</span><template v-if="item.capability === 'llm'"><span v-for="dim in mediaDimensions.filter(entry => item[entry.key])" :key="dim.key" class="byok-capability-tag">{{ t(dim.labelKey) }}</span></template></div>
                  <div class="byok-meta">{{ displayInterfaceFor(item) }} · {{ item.has_value ? t('profileByokUi.encrypted') : t('profileByokUi.noCredential') }}</div>
                </div>
              </div>
              <div class="byok-card-actions">
                <template v-if="!onboarding">
                <button class="pm-style-chip" @click="openEditor(item.capability, item)">{{ t('profileByokUi.edit') }}</button>
                <button class="pm-style-chip" :disabled="testing === item.id" @click="test(item)">{{ testing === item.id ? t('profileByokUi.testing') : t('profileByokUi.test') }}</button>
                <button v-if="item.capability === 'llm'" class="pm-style-chip" :disabled="mediaTesting?.startsWith(`${item.id}:`)" @click="probeCardMediaAll(item)">{{ mediaTesting === `${item.id}:all` ? t('profileByokUi.probing') : t('profileByokUi.probe') }}</button>
                <button v-if="!deviceApi && item.capability === 'embedding'" class="pm-style-chip" :disabled="rebuildRunning" @click="rebuildVectors(item)">{{ rebuildRunning ? t('profileByokUi.rebuilding') : t('profileByokUi.rebuildVectors') }}</button>
                <button v-if="item.capability !== 'llm'" type="button" class="pm-style-chip"
                  :class="{ active: item.enabled }" :disabled="saving" @click="toggle(item)">
                  {{ t(item.enabled ? 'profileByokUi.disableModel' : 'profileByokUi.enableModel') }}
                </button>
                </template>
                <button class="pm-danger-btn" @click="remove(item)">{{ t('profileByokUi.delete') }}</button>
              </div>
            </div>
            <Transition :name="editors[item.id] || closingEditors.has(item.id) ? 'byok-editor' : 'byok-editor-none'" @after-leave="clearClosingEditor(item.id)">
            <div v-if="editors[item.id]" :key="item.id" class="byok-editor byok-editor--expanded" @click="setActiveEditor(item.id)">
            <div class="byok-editor-title">{{ t('profileByokUi.editTitle') }}</div>
            <div class="byok-form-grid">
              <SpeechModelFields v-if="editors[item.id].capability === 'speech_to_text'" :draft="editors[item.id]" v-model:api-key="editors[item.id].value" :keep-key="true" :load-models="() => loadSpeechModels(editors[item.id])" />
              <template v-else-if="editors[item.id].capability === 'image_generation'">
                <ImageGenerationDestination v-model:base-url="editors[item.id].base_url" v-model:model="editors[item.id].model" :provider="editors[item.id].provider"
                  :api-key="editors[item.id].value" :fetch-models="() => readModelDirectory(editors[item.id])"
                  @change-provider="Object.assign(editors[item.id], $event, { value: '' })" :disabled="saving || testing !== null">
                  <input v-model="editors[item.id].value" class="form-input" type="password" autocomplete="new-password" :placeholder="t('profileByokUi.apiKeyKeep')" />
                </ImageGenerationDestination>
              </template>
              <template v-else>
              <div class="provider-selection-row" :class="{ 'provider-selection-row--single': !childProviderOptionsFor(editors[item.id]).length }">
                <ProviderSelect :model-value="editors[item.id].provider === 'glm-coding' ? 'glm' : editors[item.id].provider" :providers="providerOptionsFor(editors[item.id].capability)" @update:model-value="applyProvider(editors[item.id], $event)" />
                <ProviderSelect v-if="childProviderOptionsFor(editors[item.id]).length" :model-value="childSelectionFor(editors[item.id])" :providers="childProviderOptionsFor(editors[item.id])" :placeholder="t('profileByokUi.selectChild')" @update:model-value="applyProviderChild(editors[item.id], $event)" />
              </div>
              <InterfaceTypeSelect v-if="interfaceOptionsFor(editors[item.id]).length" :label="t('profileByokUi.interfaceFormat')" :model-value="editors[item.id].api_format || defaultInterfaceFor(editors[item.id].provider)" :options="interfaceOptionsFor(editors[item.id])" :hint="interfaceHintFor(editors[item.id])" @update:model-value="applyInterface(editors[item.id], String($event))" />
              <input v-model="editors[item.id].base_url" class="form-input" :placeholder="isMinimaxAsr(editors[item.id]) ? 'https://api.minimax.cn' : t('profileByokUi.baseUrlOptional')" />
              <input v-model="editors[item.id].value" class="form-input" type="password" autocomplete="new-password" :placeholder="t('profileByokUi.apiKeyKeep')" />
              <ModelPicker v-model="editors[item.id].model" :models="modelOptions" :offline-models="offlineModels" @open="setActiveEditor(item.id); modelMenuOpen = true" :open="modelMenuOpen && editor?.id === item.id" :loading="modelLoading" :error="modelError" :placeholder="t('profileByokUi.modelOptional')" @fetch="setActiveEditor(item.id); fetchModels()" @close="modelMenuOpen = false" @select="selectModel" />
              </template>
              <input v-if="editors[item.id].capability === 'embedding'" v-model.number="editors[item.id].dimensions" class="form-input" type="number" min="0" step="1" :placeholder="t('profileByokUi.dimensionsOptional')" />
              <template v-if="editors[item.id].capability === 'llm'"><div v-if="showThinkingToggle(editors[item.id])" class="byok-subsection"><div class="byok-subsection-title">{{ t('profileByokUi.thinkingIntensity') }}</div><AdminSelect v-model="editors[item.id].thinking_mode" :options="thinkingOptionsFor(editors[item.id])" :placeholder="t('profileByokUi.thinkingPlaceholder')" @update:model-value="applyThinkingOption(editors[item.id], $event)" /><div v-if="usesGenericThinkingToggle(editors[item.id])" class="byok-subsection-hint">{{ t('profileByokUi.genericThinkingHint') }}</div></div><div class="byok-subsection"><div class="byok-subsection-title">{{ t('profileByokUi.contextBudget') }}</div><div class="byok-budget-grid"><input v-model.number="editors[item.id].context_tokens" class="form-input" type="number" step="500" :placeholder="t('profileByokUi.inputTokens')" /><input v-model.number="editors[item.id].max_tokens" class="form-input" type="number" step="100" :placeholder="t('profileByokUi.outputTokens')" /></div></div></template>
              <div v-if="editors[item.id].capability === 'llm' && providerWebSearchAvailable(editors[item.id])" class="byok-subsection"><div class="setting-choice-row"><div class="setting-choice-row__copy"><div class="byok-subsection-title">{{ t('llmExtraUi.webSearch') }}</div><div class="byok-subsection-hint">{{ editors[item.id].provider === 'minimax' ? t('llmExtraUi.minimaxWebSearchHint') : t('llmExtraUi.webSearchHint') }}</div></div><div class="setting-choice-row__options"><ToggleSwitch :model-value="editors[item.id].web_search_enabled" :aria-label="t('llmExtraUi.webSearch')" @update:model-value="editors[item.id].web_search_enabled = $event" /></div></div></div>
              <MultimodalCapabilities v-if="editors[item.id].capability === 'llm'" :model="editors[item.id]" :dims="localizedMediaDimensions" :probe-label="t('profileByokUi.detect')" :probing-label="t('profileByokUi.detecting')" :title="t('profileByokUi.multimodal')" :probing="mediaTesting" @probe="probeMedia" />
            </div>
            <div class="byok-editor-actions"><div v-if="mediaFeedbackTarget === String(item.id) && mediaFeedback" class="byok-editor-feedback pm-msg" :class="mediaFeedbackType" role="status">{{ mediaFeedback }}</div><ActionButton fit variant="secondary" :disabled="testing === item.id" @click="test(item, editors[item.id])">{{ testing === item.id ? t('profileByokUi.testing') : t('profileByokUi.test') }}</ActionButton><ActionButton fit variant="secondary" @click="closeEditor(item.id)">{{ t('profileByokUi.cancel') }}</ActionButton><ActionButton fit :disabled="saving || !editors[item.id].provider" @click="saveEditor(item.id)">{{ saving ? t('profileByokUi.saving') : t('profileByokUi.saveConfig') }}</ActionButton></div>
            </div>
            </Transition>
            </template>
          </div>
          <div v-if="!newEditor && message && messageCapability === group.value" class="byok-message pm-msg" :class="messageType">
            <template v-if="messageParts.length">
              <span v-for="(part, index) in messageParts" :key="part.key" class="byok-message-part" :class="`is-${part.status}`"><span v-if="index" class="byok-message-separator">｜</span><span class="byok-message-dot" aria-hidden="true"></span>{{ part.label }}：{{ part.text }}</span>
            </template>
            <template v-else><span class="byok-message-dot" :class="messageType === 'ok' ? 'is-supported' : 'is-unsupported'" aria-hidden="true"></span>{{ message }}</template>
          </div>
        </div>
      </template>
    </div>
    <ModelSettingsDialog :show="Boolean(newEditor)" :title="newEditorTitle" @close="closeNewEditor">
      <template v-if="newEditor">
          <SpeechModelFields v-if="newEditor.capability === 'speech_to_text'" :draft="newEditor" v-model:api-key="newEditor.value" :load-models="() => loadSpeechModels(newEditor)" />
          <template v-else-if="newEditor.capability === 'image_generation'">
            <ImageGenerationDestination v-model:base-url="newEditor.base_url" v-model:model="newEditor.model" :provider="newEditor.provider"
                  :api-key="newEditor.value" :fetch-models="() => readModelDirectory(newEditor)"
                  @change-provider="Object.assign(newEditor, $event, { value: '' })" :disabled="saving || testing !== null">
              <input v-model="newEditor.value" class="form-input" type="password" autocomplete="new-password" :placeholder="t('profileByokUi.apiKey')" />
            </ImageGenerationDestination>
          </template>
          <template v-else>
          <div class="provider-selection-row" :class="{ 'provider-selection-row--single': !childProviderOptionsFor(newEditor).length }">
            <ProviderSelect :model-value="newEditor.provider === 'glm-coding' ? 'glm' : newEditor.provider" :providers="providerOptionsFor(newEditor.capability)" @update:model-value="applyProviderTo(newEditor, $event)" />
            <ProviderSelect v-if="childProviderOptionsFor(newEditor).length" :model-value="childSelectionFor(newEditor)" :providers="childProviderOptionsFor(newEditor)" :placeholder="t('profileByokUi.selectChild')" @update:model-value="applyProviderChild(newEditor, $event)" />
          </div>
          <InterfaceTypeSelect v-if="interfaceOptionsFor(newEditor).length" :label="t('profileByokUi.interfaceFormat')" :model-value="newEditor.api_format || defaultInterfaceFor(newEditor.provider)" :options="interfaceOptionsFor(newEditor)" :hint="interfaceHintFor(newEditor)" @update:model-value="applyInterface(newEditor, String($event))" />
          <input v-model="newEditor.base_url" class="form-input" :placeholder="isMinimaxAsr(newEditor) ? 'https://api.minimax.cn' : t('profileByokUi.baseUrlOptional')" />
          <input v-model="newEditor.value" class="form-input" type="password" autocomplete="new-password" :placeholder="t('profileByokUi.apiKey')" />
          <ModelPicker v-model="newEditor.model" :models="modelOptions" :offline-models="offlineModels" @open="modelMenuOpen = true" :open="modelMenuOpen && newEditor !== null" :loading="modelLoading" :error="modelError" :placeholder="t('profileByokUi.modelOptional')" @fetch="fetchModels()" @close="modelMenuOpen = false" @select="selectModel" />
          </template>
          <input v-if="newEditor.capability === 'embedding'" v-model.number="newEditor.dimensions" class="form-input" type="number" min="0" step="1" :placeholder="t('profileByokUi.dimensionsOptional')" />
          <template v-if="newEditor.capability === 'llm'">
            <div v-if="showThinkingToggle(newEditor)" class="byok-subsection">
              <div class="byok-subsection-title">{{ t('profileByokUi.thinkingIntensity') }}</div>
              <AdminSelect v-model="newEditor.thinking_mode" :options="thinkingOptionsFor(newEditor)" :placeholder="t('profileByokUi.thinkingPlaceholder')" @update:model-value="applyThinkingOption(newEditor, $event)" />
              <div v-if="usesGenericThinkingToggle(newEditor)" class="byok-subsection-hint">{{ t('profileByokUi.genericThinkingHint') }}</div>
            </div>
            <div class="byok-subsection">
              <div class="byok-subsection-title">{{ t('profileByokUi.contextBudget') }}</div>
              <div class="byok-budget-grid">
                <input v-model.number="newEditor.context_tokens" class="form-input" type="number" step="500" :placeholder="t('profileByokUi.inputTokens')" />
                <input v-model.number="newEditor.max_tokens" class="form-input" type="number" step="100" :placeholder="t('profileByokUi.outputTokens')" />
              </div>
            </div>
          </template>
            <div v-if="newEditor.capability === 'llm' && providerWebSearchAvailable(newEditor)" class="byok-subsection">
              <div class="setting-choice-row">
                <div class="setting-choice-row__copy">
                  <div class="byok-subsection-title">{{ t('llmExtraUi.webSearch') }}</div>
                  <div class="byok-subsection-hint">{{ newEditor.provider === 'minimax' ? t('llmExtraUi.minimaxWebSearchHint') : t('llmExtraUi.webSearchHint') }}</div>
                </div>
                <div class="setting-choice-row__options">
                  <ToggleSwitch :model-value="newEditor.web_search_enabled" :aria-label="t('llmExtraUi.webSearch')" @update:model-value="setNewWebSearchEnabled" />
                </div>
              </div>
            </div>
          <MultimodalCapabilities v-if="newEditor.capability === 'llm'" :model="newEditor" :dims="localizedMediaDimensions" :probe-label="t('profileByokUi.detect')" :probing-label="t('profileByokUi.detecting')" :title="t('profileByokUi.multimodal')" :probing="mediaTesting" @probe="probeNewVision" />
      </template>
      <template v-if="newEditor" #actions>
        <div v-if="message && messageCapability === newEditor.capability" class="byok-editor-feedback pm-msg" :class="messageType" role="status">{{ message }}</div><div v-else-if="mediaFeedbackTarget === 'new' && mediaFeedback" class="byok-editor-feedback pm-msg" :class="mediaFeedbackType" role="status">{{ mediaFeedback }}</div><ActionButton fit variant="secondary" :disabled="testing === -1 || !newEditor.provider || (keyRequiredFor(newEditor) && !newEditor.value)" @click="testNewEditor">{{ testing === -1 ? t('profileByokUi.testing') : t('profileByokUi.test') }}</ActionButton><ActionButton fit variant="secondary" :disabled="saving" @click="closeNewEditor">{{ t('profileByokUi.cancel') }}</ActionButton><ActionButton fit :disabled="saving || !newEditor.provider || (keyRequiredFor(newEditor) && !newEditor.value)" @click="saveNewEditor">{{ saving ? t('profileByokUi.saving') : t('profileByokUi.saveConfig') }}</ActionButton>
      </template>
    </ModelSettingsDialog>
  </div>
</template>

<script setup lang="ts">
import { notifyModelConfigChanged } from '@/services/modelConfigEvents'
import { DEFAULT_LLM_CONTEXT_TOKENS, DEFAULT_LLM_OUTPUT_TOKENS } from '@gugu/core/contracts'
import { useDesktopProfile } from './desktopProfile'
import { computed, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import { inject } from 'vue'
import { hostModelsKey } from './hostModels'
import { combineAccountModels, type HostModelCapability, type HostModelCatalog } from '@gugu/core/byok/contracts'
import { byokApi } from '@/services/api'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Icon from '@/components/common/icons/Icon.vue'
import ModelSettingsDialog from './ModelSettingsDialog.vue'
import ModelSelectPopup from '@/components/common/controls/ModelSelectPopup.vue'
import AdminSelect from '@/components/AdminSelect.vue'
import SpeechModelFields from '@/components/common/models/SpeechModelFields.vue'
import { seedreamModelLabel } from '@gugu/core/models/seedream'
import ImageGenerationDestination from '@/components/common/models/ImageGenerationDestination.vue'
import ProviderSelect from '@/components/common/models/ProviderSelect.vue'
import InterfaceTypeSelect from '@/components/common/models/InterfaceTypeSelect.vue'
import MultimodalCapabilities from '@/components/common/controls/MultimodalCapabilities.vue'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import { useModelDirectory } from '@/components/common/models/useModelDirectory'
import ModelPicker from '@/components/common/models/ModelPicker.vue'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { useI18n } from 'vue-i18n'
import { modelDisplayOptions, apiFormatsForProvider, defaultApiFormatFromSnapshot, defaultApiFormatForProvider, defaultBaseUrlFromSnapshot, MODEL_PROVIDERS, retainApiFormatFromSnapshot, type ModelProvider } from '@/utils/modelProviders'
import { buildThinkingOptionsForIdentity } from '@/utils/llmThinkingOptions'
import { providerWebSearchAvailable } from '@/utils/providerWebSearch'

type Item = { id: number; capability: string; provider: string; api_format: string; base_url: string; model: string; max_tokens: number | null; context_tokens: number | null; thinking: 'disabled' | 'adaptive' | null; reasoning_effort: string | null; web_search_enabled: boolean; image: boolean; video: boolean; audio: boolean; image_detail: string; has_value: boolean; enabled: boolean; [key: string]: any }
type ThinkingMode = 'default' | 'disabled' | 'adaptive' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
type Editor = { id?: number; capability: string; provider: string; value: string; api_format: string; base_url: string; model: string; dimensions: number | null; max_tokens: number | null; context_tokens: number | null; thinking: 'disabled' | 'adaptive' | null; reasoning_effort: string | null; web_search_enabled: boolean; thinking_mode: ThinkingMode; image: boolean; video: boolean; audio: boolean; image_detail: string; local_runtime?: string; ollama_mode?: string; ollama_api_mode?: string }
type ProviderOption = ModelProvider

const modelProviders: readonly ProviderOption[] = MODEL_PROVIDERS
const groups = [
  { value: 'llm', labelKey: 'profileByokUi.generalModel', icon: 'communication.chat', emptyTitleKey: 'profileByokUi.emptyGeneralTitle', emptyHintKey: 'profileByokUi.emptyGeneralHint' },
  { value: 'speech_to_text', labelKey: 'profileByokUi.speechModel', icon: 'communication.microphone', emptyTitleKey: 'profileByokUi.emptySpeechTitle', emptyHintKey: 'profileByokUi.emptySpeechHint' },
  { value: 'image_generation', labelKey: 'profileByokUi.imageGeneration', icon: 'user.data', emptyTitleKey: 'profileByokUi.emptyImageGeneration', emptyHintKey: 'profileByokUi.imageGenerationHint' },
  { value: 'embedding', labelKey: 'profileByokUi.embeddingModel', icon: 'user.data', emptyTitleKey: 'profileByokUi.emptyEmbeddingTitle', emptyHintKey: 'profileByokUi.emptyEmbeddingHint' },
]
const mediaDimensions = [{ key: 'image', labelKey: 'profileByokUi.image' }, { key: 'video', labelKey: 'profileByokUi.video' }, { key: 'audio', labelKey: 'profileByokUi.audio' }] as const
const providerChildren: Record<string, Array<{ key: string; labelKey: string }>> = {
  glm: [{ key: 'general', labelKey: 'profileByokUi.generalApi' }, { key: 'coding', labelKey: 'profileByokUi.codingPlan' }],
  local: [{ key: 'llama.cpp', labelKey: 'profileByokUi.llamaCpp' }, { key: 'vllm', labelKey: 'profileByokUi.vllm' }, { key: 'other', labelKey: 'profileByokUi.otherCompatible' }],
  ollama: [{ key: 'local', labelKey: 'profileByokUi.localOllama' }, { key: 'cloud', labelKey: 'profileByokUi.ollamaCloud' }],
}
const apiFormatLabels: Record<string, string> = {
  anthropic: 'profileByokUi.anthropicCompatible',
  openai: 'profileByokUi.chatCompletions',
  responses: 'profileByokUi.responses',
  native: 'profileByokUi.ollamaNative',
  'minimax-asr': 'profileByokUi.minimaxAsr',
}
const openaiProtocolProviders = new Set(['openai', 'qwen', 'glm', 'glm-coding', 'deepseek', 'mimo', 'opencode', 'ollama', 'local'])
const capabilitySnapshot = ref<Record<string, any> | null>(null)
const capabilitySnapshotKey = ref('')
const capabilitySnapshotIdentity = ref('')
function capabilityKeyFor(draft: Pick<Editor, 'provider' | 'model' | 'api_format' | 'base_url' | 'ollama_mode' | 'ollama_api_mode' | 'local_runtime'>) {
  return [draft.provider, draft.model, draft.api_format, draft.base_url, draft.ollama_mode, draft.ollama_api_mode, draft.local_runtime].join('|')
}
function capabilityIdentityFor(draft: Pick<Editor, 'provider' | 'model' | 'ollama_mode' | 'ollama_api_mode' | 'local_runtime'>) {
  return [draft.provider, draft.model, draft.ollama_mode, draft.ollama_api_mode, draft.local_runtime].join('|')
}
function interfaceOptionsFor(draft: Pick<Editor, 'capability' | 'provider' | 'model' | 'api_format' | 'base_url' | 'ollama_mode' | 'ollama_api_mode' | 'local_runtime'> | null) {
  if (!draft) return []
  if (draft.capability === 'speech_to_text' && draft.provider === 'minimax') {
    return [{ key: 'minimax-asr', label: t(apiFormatLabels['minimax-asr']) }]
  }
  // 接口格式是 Provider/接入类型的配置项，不依赖按模型异步刷新的能力快照。
  // 否则输入模型名时，短暂的空/单项快照会让 InterfaceTypeSelect 被 v-if 卸载。
  const formats = props.deviceApi && draft.capability === 'embedding' && draft.provider
    ? ['openai'] : apiFormatsForProvider(draft.provider, draft.base_url)
  const options = formats.map((key: string) => ({ key, label: t(apiFormatLabels[key] || key) }))
  return draft.provider === 'ollama' && !options.some(option => option.key === 'native')
    ? [{ key: 'native', label: t(apiFormatLabels.native) }, ...options]
    : options
}
function defaultInterfaceFor(provider: string) {
  const draft = activeCapabilityDraft.value
  if (draft?.capability === 'speech_to_text' && provider === 'minimax') return 'minimax-asr'
  if (draft?.provider === provider && draft.capability === 'llm' && capabilitySnapshotIdentity.value === capabilityIdentityFor(draft)) {
    return defaultApiFormatFromSnapshot(capabilitySnapshot.value, provider) || draft.api_format || ''
  }
  if (provider === 'ollama' && (editor.value?.ollama_api_mode || newEditor.value?.ollama_api_mode || 'native') === 'native') return 'native'
  if (props.deviceApi && draft?.capability === 'embedding') return 'openai'
  return defaultApiFormatForProvider(provider)
}
function interfaceHintFor(draft: Pick<Editor, 'provider' | 'api_format'>) {
  if (draft.provider === 'minimax' && draft.api_format === 'minimax-asr') return 'POST /v1/speech_to_text · 500 秒 · 50 MB'
  if (draft.provider === 'local') return t('llmExtraUi.localApiFormatHint')
  if (draft.provider === 'ollama') return t('llmExtraUi.ollamaApiFormatHint')
  if (draft.provider === 'mimo') return t('profileByokUi.anthropicHint')
  if (draft.provider === 'qwen') return t('llmExtraUi.bailianHint', { url: draft.api_format === 'anthropic' ? 'https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/apps/anthropic' : 'https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/compatible-mode/v1' })
  return undefined
}
function displayInterfaceFor(item: Pick<Item, 'provider' | 'api_format'>) {
  if (item.api_format === 'minimax-asr') return t('profileByokUi.minimaxAsr')
  if (item.api_format) return item.api_format
  if (item.provider === 'anthropic' || item.provider === 'minimax') return 'anthropic'
  if (item.provider === 'ollama') return 'native'
  if (openaiProtocolProviders.has(item.provider)) return 'openai'
  return t('profileByokUi.autoProtocol')
}
function applyInterface(draft: Editor, value: string) {
  if (draft.provider === 'glm' && draft.base_url.includes('/api/coding/')) draft.provider = 'glm-coding'
  draft.api_format = value
  if (draft.provider === 'ollama') draft.ollama_api_mode = value === 'native' ? 'native' : 'openai'

  syncNewWebSearchDefault(draft)
}
const { t } = useI18n()
const desktop = useDesktopProfile()
const props = defineProps({
  compact: { type: Boolean, default: false },
  capability: { type: String, default: '' },
  onboarding: { type: Boolean, default: false },
  defaultModelCatalog: { type: Object as PropType<{ defaultId: string | null; items: Array<{ id: string; model: string; provider?: string }> }>, default: undefined },
  changingDefault: { type: Boolean, default: false },
  deviceApi: { type: Object as PropType<Pick<typeof byokApi, 'create' | 'update' | 'remove' | 'test' | 'testPreview' | 'modelsPreview'> & Partial<Pick<typeof byokApi, 'capabilities' | 'mediaCapabilityProbe'>> & { list(): Promise<Awaited<ReturnType<typeof byokApi.list>> & { cloudVoice?: { selected: boolean }; cloudImage?: { selected: boolean } }>; selectCloudImage?(): Promise<unknown>; selectCloudVoice?(): Promise<unknown> }>, default: undefined },
})
const emit = defineEmits<{ selectDefaultModel: [id: string] }>()
const visibleGroups = computed(() => groups.filter(group =>
  (!props.capability || group.value === props.capability)
  && (!props.deviceApi || group.value === props.capability || group.value === 'speech_to_text' || group.value === 'embedding' || group.value === 'image_generation')))
const personalEnabled = ref(true)
const hostModels = inject(hostModelsKey, null)
const hosts = ref<Record<string, HostModelCatalog>>({})
const hostOptions = computed(() => Object.fromEntries(Object.entries(hosts.value).map(([kind, catalog]) => {
  const merged = combineAccountModels(catalog, itemsFor(kind))
  return [kind, { options: modelDisplayOptions(merged.items, key => t(key)), value: merged.defaultId ?? '' }]
})))
async function chooseHostModel(kind: string, id: string) {
  if (!hostModels || saving.value || !hostOptions.value[kind]?.options.some(item => item.value === id)) return
  saving.value = true
  try {
    if (id.startsWith('preset:')) await hostModels.select(kind as HostModelCapability, id)
    else if (kind === 'llm') await byokApi.selectLlm(Number(id))
    else await modelApi.update(Number(id), { enabled: true })
    await load()
    notifyModelConfigChanged()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('chatUi.networkError')
  } finally { saving.value = false }
}
const modelApi = props.deviceApi ?? byokApi
const fetchCapabilities = props.deviceApi?.capabilities ?? byokApi.capabilities
const probeCapability = props.deviceApi?.mediaCapabilityProbe ?? byokApi.mediaCapabilityProbe
function deviceOptions(draft: Editor) {
  return props.deviceApi ? { local_runtime: draft.local_runtime, ollama_mode: draft.ollama_mode } : {}
}
const localizedMediaDimensions = computed(() => mediaDimensions.map(dim => ({ ...dim, label: t(dim.labelKey) })))
type MediaProbeResult = { key: string; label: string; text: string; status: 'supported' | 'unsupported' | 'unknown' }
const hasLoaded = ref(false)
const items = ref<Item[]>([]); const loading = ref(false); const saving = ref(false); const testing = ref<number | null>(null); const mediaTesting = ref<string | null>(null); const mediaFeedback = ref(''); const mediaFeedbackType = ref<'ok' | 'err'>('ok'); const mediaFeedbackTarget = ref<string | null>(null); const needsReconfigure = ref(false); const error = ref(''); const message = ref(''); const messageParts = ref<MediaProbeResult[]>([]); const messageCapability = ref(''); const messageType = ref('ok'); const editor = ref<Editor | null>(null); const editors = ref<Record<number, Editor>>({}); const closingEditors = ref(new Set<number>()); const newEditor = ref<Editor | null>(null); const lastEditorWasExisting = ref(false);
const newWebSearchTouched = ref(false)
const newEditorTitle = computed(() => {
  const group = groups.find(group => group.value === newEditor.value?.capability)
  return group ? t('profileByokUi.addConfig', { label: t(group.labelKey) }) : ''
})
function syncNewWebSearchDefault(draft: Editor) {
  if (draft !== newEditor.value || draft.capability !== 'llm') return
  const supported = providerWebSearchAvailable(draft)
  if (!supported) {
    draft.web_search_enabled = false
  } else if (!newWebSearchTouched.value) {
    draft.web_search_enabled = true
  }
}
function setNewWebSearchEnabled(enabled: boolean) {
  newWebSearchTouched.value = true
  if (newEditor.value) newEditor.value.web_search_enabled = enabled
}
let capabilityRequestId = 0
const activeCapabilityDraft = computed(() => newEditor.value || editor.value)
const offlineModels = computed<string[]>(() => {
  const draft = activeCapabilityDraft.value
  const snapshot = capabilitySnapshot.value
  return draft?.capability === 'llm' && snapshot?.provider === draft.provider ? snapshot?.provider_models ?? [] : []
})
const { models: modelOptions, loading: modelLoading, error: modelError, open: modelMenuOpen, load: loadDirectory } = useModelDirectory(() => {
  const draft = activeCapabilityDraft.value
  return [draft, draft?.provider, draft?.base_url, draft?.api_format, draft?.value]
})
watch(() => {
  const draft = activeCapabilityDraft.value
  return draft ? capabilityKeyFor(draft) : ''
}, async (key) => {
  const draft = activeCapabilityDraft.value
  const requestId = ++capabilityRequestId
  const previousSnapshot = capabilitySnapshot.value
  const identity = draft?.provider ? capabilityIdentityFor(draft) : ''
  if (capabilitySnapshotIdentity.value !== identity) {
    capabilitySnapshot.value = null
    capabilitySnapshotIdentity.value = ''
  }
  capabilitySnapshotKey.value = ''
  if (!draft?.provider || draft.capability !== 'llm') return
  try {
    const snapshot = await fetchCapabilities({
      provider: draft.provider,
      api_format: draft.api_format === 'native' ? '' : draft.api_format,
      base_url: draft.base_url,
      model: draft.model,
      ollama_api_mode: draft.ollama_api_mode || (draft.api_format === 'native' ? 'native' : 'openai'),
      ollama_mode: draft.ollama_mode || 'local',
      local_runtime: draft.local_runtime || 'other',
    })
    if (requestId !== capabilityRequestId || key !== (activeCapabilityDraft.value ? capabilityKeyFor(activeCapabilityDraft.value) : '')) return
    capabilitySnapshot.value = snapshot
    capabilitySnapshotKey.value = key
    capabilitySnapshotIdentity.value = capabilityIdentityFor(draft)
    const selectedFormat = draft.api_format || defaultApiFormatFromSnapshot(snapshot, draft.provider)
    const retainedFormat = retainApiFormatFromSnapshot(snapshot, draft.provider, selectedFormat)
    if (draft.api_format && retainedFormat !== draft.api_format) {
      draft.api_format = retainedFormat
      if (draft.provider === 'ollama') draft.ollama_api_mode = retainedFormat === 'native' ? 'native' : 'openai'
    }
    const defaultUrls = [
      ...Object.values((snapshot.default_base_urls || {}) as Record<string, string>),
      ...Object.values((previousSnapshot?.default_base_urls || {}) as Record<string, string>),
      previousSnapshot?.default_base_url || '',
    ]
    if (!draft.base_url || defaultUrls.includes(draft.base_url)) {
      const defaultUrl = defaultBaseUrlFromSnapshot(snapshot, retainedFormat)
      if (defaultUrl) draft.base_url = defaultUrl
    }
    if (!thinkingOptionsFor(draft).some(option => option.value === draft.thinking_mode)) applyThinkingOption(draft, 'default')
  } catch {
    // 无能力声明时只保留“跟随模型默认”，不猜测模型支持情况。
    if (requestId === capabilityRequestId) capabilitySnapshotKey.value = key
    if (draft.thinking_mode !== 'default') applyThinkingOption(draft, 'default')
  }
})
const rebuildRunning = ref(false); let rebuildTimer: ReturnType<typeof setInterval> | null = null
async function loadSpeechModels(draft: Editor): Promise<string[]> {
  const result = await modelApi.modelsPreview({ provider: draft.provider, base_url: draft.base_url, api_format: draft.api_format, api_key: draft.value, credential_id: draft.id, ...deviceOptions(draft) })
  return result.models || []
}
function itemsFor(capability: string) { return items.value.filter(item => item.capability === capability) }
const eligibleDefaultModels = computed(() => itemsFor('llm').filter(item => item.has_value))
const defaultModelOptions = computed(() => modelDisplayOptions(
  props.defaultModelCatalog?.items ?? eligibleDefaultModels.value.map(item => ({
    id: String(item.id), model: item.model || providerLabel(item.provider), provider: item.provider,
  })), key => t(key),
))
const defaultModelValue = computed(() => {
  if (props.defaultModelCatalog) return props.defaultModelCatalog.defaultId ?? ''
  const selected = eligibleDefaultModels.value.find(item => item.enabled)
  return selected ? String(selected.id) : ''
})
const embeddingProviders = ['openai', 'qwen', 'glm', 'ollama', 'local']
function providersFor(capability: string): readonly ProviderOption[] {
  if (capability === 'speech_to_text') return modelProviders.filter(item => ['openai', 'qwen', 'minimax', 'deepseek', 'local'].includes(item.value))
  if (capability === 'embedding') return modelProviders.filter(item => embeddingProviders.includes(item.value))
  return modelProviders
}
function thinkingOptionsFor(draft: Pick<Editor, 'provider' | 'model' | 'api_format' | 'base_url' | 'ollama_mode' | 'ollama_api_mode' | 'local_runtime'>) {
  return buildThinkingOptionsForIdentity(
    capabilitySnapshot.value,
    capabilitySnapshotIdentity.value,
    capabilityIdentityFor(draft),
    t,
  )
}
// 强度档位由聊天按会话选择；仅能开关思考的模型仍允许配置开关。
function showThinkingToggle(draft: Editor) {
  const options = thinkingOptionsFor(draft)
  return options.length > 1 && options.every(option => ['default', 'adaptive', 'disabled'].includes(option.value))
}
function usesGenericThinkingToggle(draft: Pick<Editor, 'provider' | 'model' | 'api_format' | 'base_url' | 'ollama_mode' | 'ollama_api_mode' | 'local_runtime'>) {
  return capabilitySnapshot.value?.generic_thinking_toggle_supported === true
    && capabilitySnapshotIdentity.value === capabilityIdentityFor(draft)
}
function thinkingModeFor(thinking: Editor['thinking'], effort: string | null): ThinkingMode {
  if (thinking === 'disabled') return 'disabled'
  if (thinking === 'adaptive' && ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(effort || '')) return effort as ThinkingMode
  if (thinking === 'adaptive') return 'adaptive'
  return 'default'
}
function applyThinkingOption(draft: Editor, value: ThinkingMode) {
  draft.thinking_mode = value
  if (value === 'default') { draft.thinking = null; draft.reasoning_effort = null; return }
  if (value === 'disabled') { draft.thinking = 'disabled'; draft.reasoning_effort = ''; return }
  draft.thinking = 'adaptive'
  draft.reasoning_effort = value === 'adaptive' ? '' : value
}
function providerOptionsFor(capability: string) {
  return providersFor(capability).map(provider => ({ key: provider.value, label: t(provider.labelKey) }))
}
function isMinimaxAsr(draft: Pick<Editor, 'capability' | 'provider'>) {
  return draft.capability === 'speech_to_text' && draft.provider === 'minimax'
}
function providerLabel(value: string) {
  if (value === 'volcengine') return t('profileByokUi.imageGenerationArk')
  const provider = modelProviders.find(item => item.value === (value === 'glm-coding' ? 'glm' : value))
  return provider ? t(provider.labelKey) : value
}
function childProviderOptionsFor(draft: Pick<Editor, 'provider' | 'base_url' | 'local_runtime' | 'ollama_mode'>) {
  const parentProvider = draft.provider === 'glm-coding' ? 'glm' : draft.provider
  return (providerChildren[parentProvider] || []).map(child => ({ key: child.key, label: t(child.labelKey) }))
}
function childSelectionFor(draft: Pick<Editor, 'provider' | 'base_url' | 'local_runtime' | 'ollama_mode'>) {
  if (draft.provider === 'glm-coding') return 'coding'
  if (draft.provider === 'glm') return (draft.base_url || '').includes('/api/coding/') ? 'coding' : 'general'
  if (draft.provider === 'local') return draft.local_runtime || 'other'
  if (draft.provider === 'ollama') return draft.ollama_mode || ((draft.base_url || '').includes('ollama.com') ? 'cloud' : 'local')
  return ''
}
const embeddingModelSeeds: Record<string, string> = {
  openai: 'text-embedding-3-small', qwen: 'text-embedding-v4', glm: 'embedding-3',
}
function applyProvider(draft: Editor, value: string) {
  if (props.deviceApi && draft.provider !== value) draft.value = ''
  draft.provider = value
  const provider = modelProviders.find(item => item.value === value)
  if (!provider) return
  draft.base_url = draft.capability === 'speech_to_text' && value === 'minimax' ? 'https://api.minimax.cn' : ''
  if (value === 'ollama') draft.ollama_api_mode = 'native'
  draft.model = draft.capability === 'speech_to_text' && value === 'minimax' ? 'asr-1.0' : draft.capability === 'embedding'
    ? (embeddingModelSeeds[value] ?? '')
    : provider.model
  draft.api_format = draft.capability === 'speech_to_text' && value === 'minimax' ? 'minimax-asr' : value === 'ollama' ? 'native' : ''
  if (props.deviceApi && draft.capability === 'llm') {
    draft.api_format = value === 'ollama' ? 'native' : defaultApiFormatForProvider(value)
    draft.base_url = provider.base_url || ''
  }

  if (!thinkingOptionsFor(draft).some(option => option.value === draft.thinking_mode)) applyThinkingOption(draft, 'default')
  syncNewWebSearchDefault(draft)
}
function applyProviderChild(draft: Editor, value: string) {
  if (props.deviceApi && value !== childSelectionFor(draft)) draft.value = ''
  if (draft.provider === 'glm' || draft.provider === 'glm-coding') {
    draft.provider = value === 'coding' ? 'glm-coding' : 'glm'
    draft.base_url = ''
  } else if (draft.provider === 'local') {
    draft.local_runtime = value
    draft.base_url = ''
  } else if (draft.provider === 'ollama') {
    draft.ollama_mode = value
    draft.base_url = ''
    if (value === 'local') draft.value = ''
  }
  syncNewWebSearchDefault(draft)
}
// 自托管 Embedding（本地 Ollama / llama.cpp 等本地推理）通常无鉴权，允许空 API Key 保存；
// Ollama Cloud 与其余 provider 保存仍必须填 Key。
function keyRequiredFor(draft: Pick<Editor, 'capability' | 'provider' | 'base_url' | 'local_runtime' | 'ollama_mode'>): boolean {
  if (props.deviceApi && draft.capability === 'llm' && (draft.provider === 'local' || draft.provider === 'ollama')) {
    if (!draft.base_url) return draft.provider === 'ollama' && draft.ollama_mode === 'cloud'
    try {
      return !['127.0.0.1', '[::1]'].includes(new URL(draft.base_url).hostname)
    } catch {
      return true
    }
  }
  if (draft.capability !== 'embedding') return true
  if (draft.provider === 'local') return false
  if (draft.provider === 'ollama') return childSelectionFor(draft) === 'cloud'
  return true
}
async function readModelDirectory(draft: Editor) {
  const result = await modelApi.modelsPreview({
    provider: draft.provider, base_url: draft.base_url, api_format: draft.api_format,
    api_key: draft.value, credential_id: draft.id, ...deviceOptions(draft),
  })
  return result.models
}

async function fetchModels() {
  const draft = editor.value || newEditor.value
  if (!draft || !draft.provider) return
  await loadDirectory(() => readModelDirectory(draft), t('profileByokUi.noModels'), '获取模型列表失败')
}
function selectModel(model: string) { const draft = editor.value || newEditor.value; if (draft) { draft.model = model; syncNewWebSearchDefault(draft) }; modelMenuOpen.value = false }
function stripStatusMarks(value: string) { return value.replace(/\s*[✅✔☑]\s*$/gu, '').trim() }
async function probeMedia(dim: string) {
  const draft = editor.value
  mediaFeedbackTarget.value = draft?.id ? String(draft.id) : 'new'
  if (!draft?.provider || !draft.model) {
    mediaFeedback.value = t('profileByokUi.detectMissingModel')
    mediaFeedbackType.value = 'err'
    return
  }
  mediaTesting.value = dim
  try {
    const result = await probeCapability({ provider: draft.provider, api_format: draft.api_format, base_url: draft.base_url, api_key: draft.value, credential_id: draft.id, model: draft.model, ...deviceOptions(draft), dim })
    if (result.supported !== null) {
      const field = mediaDimensions.find(item => item.key === dim)?.key
      if (field) {
        draft[field] = result.supported
        const saved = items.value.find(item => item.id === draft.id)
        if (saved) saved[field] = result.supported
      }
    }
    mediaFeedback.value = stripStatusMarks(result.detail || (result.supported === true ? t('profileByokUi.detectSupported') : result.supported === false ? t('profileByokUi.detectUnsupported') : t('profileByokUi.detectUndetermined')))
    mediaFeedbackType.value = result.supported === true ? 'ok' : 'err'
  } catch (e) {
    mediaFeedback.value = e instanceof Error ? e.message : t('profileByokUi.detectFailed')
    mediaFeedbackType.value = 'err'
  } finally { mediaTesting.value = null }
}
async function probeCardMediaAll(item: Item) {
  if (!item.provider || !item.model) return
  mediaTesting.value = `${item.id}:all`
  messageCapability.value = item.capability
  messageParts.value = []
  const results: MediaProbeResult[] = []
  const detected: Record<string, boolean> = {}
  try {
    for (const dim of mediaDimensions) {
      const result = await probeCapability({ provider: item.provider, api_format: item.api_format, base_url: item.base_url, api_key: '', credential_id: item.id, model: item.model, dim: dim.key })
      const field = dim.key
      if (result.supported !== null) { item[field] = result.supported; detected[field] = result.supported }
      results.push({ key: dim.key, label: t(dim.labelKey), text: result.supported === true ? t('profileByokUi.statusSupported') : result.supported === false ? t('profileByokUi.statusUnsupported') : t('profileByokUi.statusUnknown'), status: result.supported === true ? 'supported' : result.supported === false ? 'unsupported' : 'unknown' })
    }
    if (Object.keys(detected).length) Object.assign(item, await modelApi.update(item.id, detected))
    messageParts.value = results
    message.value = '多模态检测完成'
    messageType.value = results.some(result => result.status !== 'supported') ? 'err' : 'ok'
  } catch (e) { message.value = e instanceof Error ? e.message : '多模态检测失败'; messageType.value = 'err' }
  finally { mediaTesting.value = null }
}
const cloudVoice = ref<{ selected: boolean }>()
const cloudImage = ref<{ selected: boolean }>()
function singlePreset(capability: string) {
  const presets = hosts.value[capability]?.items
  return capability !== 'llm' && presets?.length === 1 ? presets[0] : undefined
}
function cloudFor(capability: string) {
  const preset = singlePreset(capability)
  if (preset) return { selected: hostOptions.value[capability]?.value === preset.id }
  if (hostOptions.value[capability]) return
  if (capability === 'image_generation') return cloudImage.value
  if (capability === 'speech_to_text') return cloudVoice.value
}
async function selectCloud(capability: string) {
  const preset = singlePreset(capability)
  if (preset) return chooseHostModel(capability, preset.id)
  const select = capability === 'image_generation' ? props.deviceApi?.selectCloudImage : props.deviceApi?.selectCloudVoice
  if (saving.value || !select) return
  saving.value = true
  message.value = ''
  messageParts.value = []
  messageCapability.value = capability
  try {
    await select()
    await load()
    notifyModelConfigChanged()
  } catch (cause) {
    message.value = cause instanceof Error ? cause.message : t('chatUi.networkError')
    messageType.value = 'err'
  } finally { saving.value = false }
}
async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = props.deviceApi ? await props.deviceApi.list() : { ...await byokApi.list(), cloudVoice: undefined, cloudImage: undefined }
    if (hostModels) {
      const kinds = (['llm','speech_to_text','image_generation'] as const).filter(kind => visibleGroups.value.some(group => group.value === kind))
      const catalogs = await Promise.all(kinds.map(async kind => [kind, await hostModels.list(kind)] as const))
      if (props.deviceApi && !result.cloudVoice?.selected) {
        const speech = catalogs.find(([kind]) => kind === 'speech_to_text')?.[1]
        if (speech) speech.defaultId = null
      }
      hosts.value = Object.fromEntries(catalogs.flatMap(([kind, catalog]) => catalog?.items.length ? [[kind, catalog]] : []))
    }
    personalEnabled.value = result.enabled !== false
    cloudVoice.value = result.cloudVoice
    cloudImage.value = result.cloudImage
    items.value = result.items as Item[]
    needsReconfigure.value = result.status === 'needs_reconfigure'
    hasLoaded.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'BYOK 加载失败'
    if (props.deviceApi && !hasLoaded.value) personalEnabled.value = true
  }
  finally { loading.value = false }
}
function stopRebuildPolling() { if (rebuildTimer) { clearInterval(rebuildTimer); rebuildTimer = null } }
function startRebuildPolling() {
  stopRebuildPolling()
  rebuildTimer = setInterval(async () => {
    try {
      const status = await byokApi.rebuildVectorsStatus()
      if (status.status === 'running') return
      stopRebuildPolling()
      rebuildRunning.value = false
      messageCapability.value = 'embedding'
      if (status.status === 'done') { message.value = status.message || '重建完成'; messageType.value = 'ok' }
      else if (status.status === 'error') { message.value = status.message || '重建失败'; messageType.value = 'err' }
    } catch { /* 单次轮询失败静默，下一轮再取 */ }
  }, 2000)
}
async function refreshRebuildStatus() {
  // 页面刷新后若后台重建仍在跑，恢复按钮禁用态并继续轮询
  try {
    const status = await byokApi.rebuildVectorsStatus()
    if (status.status === 'running') { rebuildRunning.value = true; startRebuildPolling() }
  } catch { /* 状态接口失败不影响面板加载 */ }
}
async function rebuildVectors(_item: Item) {
  if (rebuildRunning.value) return
  messageCapability.value = 'embedding'
  try {
    const body = await byokApi.rebuildVectors()
    if (body.ok) { rebuildRunning.value = true; message.value = body.message; messageType.value = 'ok'; startRebuildPolling() }
    else { message.value = body.message; messageType.value = 'err' }
  } catch (e) { message.value = e instanceof Error ? e.message : '重建失败'; messageType.value = 'err' }
}
function setActiveEditor(id: number) { editor.value = editors.value[id] || null }
function openEditor(capability: string, item?: Item) { if (item) { if (editors.value[item.id]) { closeEditor(item.id); return } lastEditorWasExisting.value = true; const draft: Editor = { id: item.id, capability, provider: item.provider, value: '', api_format: item.api_format || '', base_url: item.base_url || '', model: item.model || '', dimensions: (item as Item).dimensions ?? null, max_tokens: item.max_tokens ?? DEFAULT_LLM_OUTPUT_TOKENS, context_tokens: item.context_tokens ?? DEFAULT_LLM_CONTEXT_TOKENS, thinking: item.thinking, reasoning_effort: item.reasoning_effort, web_search_enabled: Boolean(item.web_search_enabled), thinking_mode: thinkingModeFor(item.thinking, item.reasoning_effort), image: Boolean(item.image), video: Boolean(item.video), audio: Boolean(item.audio), image_detail: item.image_detail || 'auto', local_runtime: item.local_runtime, ollama_mode: item.ollama_mode, ollama_api_mode: item.api_format === 'native' ? 'native' : 'openai' }; editors.value[item.id] = draft; editor.value = draft; newEditor.value = null } else { editor.value = null; newWebSearchTouched.value = false; newEditor.value = { capability, provider: '', value: '', api_format: '', base_url: '', model: '', dimensions: null, max_tokens: DEFAULT_LLM_OUTPUT_TOKENS, context_tokens: DEFAULT_LLM_CONTEXT_TOKENS, thinking: null, reasoning_effort: null, web_search_enabled: false, thinking_mode: 'default', image: false, video: false, audio: false, image_detail: 'auto', ollama_mode: 'local', ollama_api_mode: 'native' }
  if (capability === 'image_generation') Object.assign(newEditor.value, {
    provider: 'minimax', model: 'MiniMax-H3-Image', api_format: 'minimax-image', base_url: 'https://api.minimax.cn',
  })
  } modelOptions.value = []; modelError.value = ''; modelMenuOpen.value = false; message.value = ''; messageParts.value = []; mediaFeedback.value = ''; mediaFeedbackTarget.value = null }
function applyProviderTo(target: Editor, value: string) { applyProvider(target, value) }
function closeNewEditor() {
  if (saving.value) return
  newEditor.value = null
  modelMenuOpen.value = false
  message.value = ''
}
function notifyQuotaChanged() {
  if (!props.deviceApi) window.dispatchEvent(new Event('gugu-model-settings-changed'))
  notifyModelConfigChanged()
}
async function saveNewEditor() { if (!newEditor.value) return; saving.value = true; const draft = newEditor.value; messageCapability.value = draft.capability; try { await modelApi.create({ provider: draft.provider, capability: draft.capability, value: draft.value, api_format: draft.api_format, base_url: draft.base_url, model: draft.model, ...deviceOptions(draft), dimensions: draft.capability === 'embedding' ? (draft.dimensions || 0) : undefined, max_tokens: draft.max_tokens, context_tokens: draft.context_tokens, thinking: draft.thinking, reasoning_effort: draft.reasoning_effort, web_search_enabled: draft.capability === 'llm' && providerWebSearchAvailable(draft) && draft.web_search_enabled, image: draft.image, video: draft.video, audio: draft.audio, image_detail: draft.image_detail }); newEditor.value = null; message.value = '模型配置已保存'; messageType.value = 'ok'; // 整表重拉：主密钥校验状态与同能力旧行的停用状态都由服务端裁决，本地拼 items 拿不到
await load(); notifyQuotaChanged() } catch (e) { message.value = e instanceof Error ? e.message : '保存失败'; messageType.value = 'err' } finally { saving.value = false } }
function probeNewVision(dim: string) { if (!newEditor.value) return; const previous = editor.value; editor.value = newEditor.value; void probeMedia(dim as typeof mediaDimensions[number]['key']).finally(() => { if (newEditor.value) newEditor.value = editor.value; editor.value = previous }) }
// 新建卡无已存凭据可回源，Key 必填才能试呼；能力受限的 provider 由后端提示。
async function testNewEditor() { if (!newEditor.value) return; const draft = newEditor.value; testing.value = -1; messageCapability.value = draft.capability; try { const body = await modelApi.testPreview({ provider: draft.provider, capability: draft.capability, value: draft.value, api_format: draft.api_format, base_url: draft.base_url, model: draft.model, ...deviceOptions(draft), dimensions: draft.capability === 'embedding' ? (draft.dimensions || undefined) : undefined }); message.value = stripStatusMarks(body.message || (body.ok ? '检查通过' : '检查失败')); messageType.value = body.ok ? 'ok' : 'err' } catch (e) { message.value = e instanceof Error ? e.message : '检查失败'; messageType.value = 'err' } finally { testing.value = null } }
function clearClosingEditor(id: number) { closingEditors.value.delete(id) }
function closeEditor(id?: number) { if (id !== undefined) { closingEditors.value.add(id); delete editors.value[id] }; editor.value = id !== undefined && editor.value?.id === id ? null : editor.value; modelMenuOpen.value = false }
async function saveEditor(id: number) { const draft = editors.value[id]; if (!draft) return; saving.value = true; message.value = ''; messageCapability.value = draft.capability; try { const payload: Record<string, unknown> = { provider: draft.provider, capability: draft.capability, api_format: draft.api_format, base_url: draft.base_url, model: draft.model, ...deviceOptions(draft), dimensions: draft.capability === 'embedding' ? (draft.dimensions || 0) : undefined, max_tokens: draft.max_tokens, context_tokens: draft.context_tokens, thinking: draft.thinking, reasoning_effort: draft.reasoning_effort, web_search_enabled: draft.capability === 'llm' && providerWebSearchAvailable(draft) && draft.web_search_enabled, image: draft.image, video: draft.video, audio: draft.audio, image_detail: draft.image_detail }; // 切到无鉴权本地服务时显式 PATCH 空串，把旧云端 Key 清掉——漏发会把旧 Key 留给新 endpoint（跨 Provider 泄漏）
if (draft.capability !== 'llm') delete payload.web_search_enabled
if (draft.value || !keyRequiredFor(draft)) payload.value = draft.value; await modelApi.update(id, payload); delete editors.value[id]; if (editor.value?.id === id) editor.value = null; message.value = '模型配置已保存'; messageType.value = 'ok'; // 整表重拉让 needsReconfigure 提示随最新校验状态即时消失，不必手动刷新页面
await load(); notifyQuotaChanged() } catch (e) { message.value = e instanceof Error ? e.message : '保存失败'; messageType.value = 'err' } finally { saving.value = false } }
async function setDefaultModel(id: string) {
  if (id === defaultModelValue.value || saving.value || props.changingDefault) return
  if (props.defaultModelCatalog) {
    emit('selectDefaultModel', id)
    return
  }
  const item = eligibleDefaultModels.value.find(item => String(item.id) === id)
  if (!item) return
  message.value = ''
  messageCapability.value = 'llm'
  saving.value = true
  try {
    if (props.deviceApi) await props.deviceApi.update(item.id, { enabled: true })
    else await byokApi.selectLlm(item.id)
    await load()
    notifyModelConfigChanged()
  } catch (cause) {
    message.value = cause instanceof Error ? cause.message : t('chatUi.networkError')
    messageType.value = 'err'
  } finally { saving.value = false }
}
async function toggle(item: Item) {
  if (saving.value) return
  saving.value = true
  message.value = ''
  messageParts.value = []
  messageCapability.value = item.capability
  try {
    const updated = await modelApi.update(item.id, { enabled: !item.enabled })
    Object.assign(item, updated)
    if (item.capability === 'image_generation' && cloudImage.value) cloudImage.value.selected = !updated.enabled
    if (updated.enabled) {
      if (item.capability === 'speech_to_text' && cloudVoice.value) cloudVoice.value.selected = false
      for (const row of items.value) {
        if (row.capability === item.capability && row.id !== item.id) row.enabled = false
      }
    }
    notifyQuotaChanged()
  } catch (error) {
    message.value = error instanceof Error ? error.message : t('chatUi.networkError')
    messageType.value = 'err'
  } finally {
    saving.value = false
  }
}
async function test(item: Item, draft?: Editor) {
  testing.value = item.id
  messageCapability.value = item.capability
  try {
    // 展开编辑卡时按草稿试呼（test-preview 不落库），预填的 base_url/model/Key 立即可测；
    // Key 没重填就由后端按 credential_id 解密已存 Key，不必先保存。
    if (draft) {
      const body = await modelApi.testPreview({
        provider: draft.provider,
        capability: draft.capability,
        value: draft.value,
        api_format: draft.api_format,
        base_url: draft.base_url,
        model: draft.model,
        dimensions: draft.capability === 'embedding' ? (draft.dimensions || undefined) : undefined,
        credential_id: draft.id,
        ...deviceOptions(draft),
      })
      message.value = stripStatusMarks(body.message || (body.ok ? '检查通过' : '检查失败'))
      messageType.value = body.ok ? 'ok' : 'err'
      return
    }
    const body = await modelApi.test(item.id)
    message.value = stripStatusMarks(body.message || (body.ok ? '检查通过' : '检查失败'))
    messageType.value = body.ok ? 'ok' : 'err'
  } catch (e) { message.value = e instanceof Error ? e.message : '检查失败'; messageType.value = 'err' } finally { testing.value = null }
}
async function remove(item: Item) {
  if (!await confirmDialog({
    title: t('profileByokUi.deleteTitle'),
    message: props.deviceApi
      ? t('desktopAgentModel.deleteMessage', { model: item.model || providerLabel(item.provider) })
      : t('profileByokUi.deleteMessage', { provider: providerLabel(item.provider) }),
    tone: 'danger',
    confirmText: t('profileByokUi.deleteConfirm'),
  })) return
  try {
    await modelApi.remove(item.id)
    if (props.deviceApi) await load()
    else items.value = items.value.filter(row => row.id !== item.id)
    if (items.value.length === 0) needsReconfigure.value = false
    notifyQuotaChanged()
  } catch (e) {
    message.value = e instanceof Error ? e.message : t('profileByokUi.deleteFailed')
    messageType.value = 'err'
  }
}
onMounted(() => {
  if (!desktop || props.deviceApi) void load()
  if (!desktop && !props.deviceApi) void refreshRebuildStatus()
})
onBeforeUnmount(() => { stopRebuildPolling() })
</script>

<style scoped src="./profile-byok-layout.css"></style>
<style scoped>
.profile-byok-pane--settings .byok-group + .byok-group {
  border-block-start: 1px solid var(--panel-divider);
  padding-block-start: var(--space-md);
}
.profile-byok-pane--settings .pm-section { padding-block: var(--space-md); }
.profile-byok-pane--compact .pm-section { padding: 0; }
.profile-byok-pane--compact .byok-group { gap: var(--space-sm); }
.profile-byok-pane--compact .byok-card { background: var(--surface-soft); }
.profile-byok-pane--compact .byok-message { margin-bottom: 0; }
.profile-byok-pane--onboarding .byok-group-heading .pm-style-chip {
  min-height: var(--choice-chip-min-height); padding: var(--choice-chip-padding);
  border: 1px solid var(--choice-chip-border); border-radius: var(--choice-chip-radius);
  background: var(--choice-chip-bg); color: var(--choice-chip-fg);
  font: 500 var(--font-size-xs) var(--font-sans); line-height: var(--choice-chip-line-height);
}
.profile-byok-pane--onboarding .byok-group-heading .pm-style-chip:hover {
  border-color: var(--choice-chip-border-hover); background: var(--choice-chip-bg-hover); color: var(--choice-chip-fg-hover);
}
.profile-byok-pane--onboarding .byok-card {
  gap: var(--space-md); padding: var(--space-md) var(--space-md);
  border-color: var(--workspace-card-border); border-radius: var(--radius-sm);
  background: var(--workspace-card-bg); box-shadow: var(--workspace-card-shadow);
  transition: border-color var(--motion-hover-control) var(--motion-ease-standard);
}
.profile-byok-pane--onboarding .byok-card:hover { border-color: var(--workspace-card-border-hover); }
.byok-capability-tag { display: inline-flex; margin-inline-start: 5px; padding: 2px 6px; border: 1px solid color-mix(in srgb, var(--accent-color, var(--action-primary)) 35%, transparent); border-radius: var(--choice-chip-radius); color: var(--text-secondary); font-size: 10px; vertical-align: 1px; }
.byok-expired { color: var(--color-danger, #c66); }
.byok-editor .byok-message { margin-top: var(--space-md); }
.byok-message-part { color: var(--text-secondary, #8f95aa); }
.byok-message-part.is-supported { color: var(--status-success, #5ab899); }
.byok-message-part.is-unsupported { color: var(--status-danger, #e07878); }
.byok-message-part.is-unknown { color: var(--status-warning, #c89b56); }
.byok-message-separator { color: var(--text-secondary, #8f95aa); margin: 0 var(--space-sm); }
.byok-message-dot { display: inline-block; width: 6px; height: 6px; margin: 0 var(--space-xs) 1px 0; border-radius: 50%; background: currentColor; }
.byok-message-dot.is-supported { color: var(--status-success, #5ab899); }
.byok-message-dot.is-unsupported { color: var(--status-danger, #e07878); }
.byok-editor-feedback::before { content: ''; display: inline-block; width: 6px; height: 6px; margin: 0 var(--space-xs) 1px 0; border-radius: 50%; background: currentColor; }
.provider-selection-row { display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-xs); grid-column:1 / -1; }
.provider-selection-row--single { grid-template-columns:1fr; }
.provider-selection-row .provider-select { min-width:0; width:100%; }
:deep(.interface-type-select) { grid-column:1 / -1; }
.api-format-field { grid-column: 1 / -1; }
:deep(.byok-editor .multimodal-capabilities) { grid-column: 1 / -1; width: 100%; }
.api-format-grid { display: flex; gap: var(--space-xs); }
</style>
