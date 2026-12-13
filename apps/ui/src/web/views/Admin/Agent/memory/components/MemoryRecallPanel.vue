<template>
  <section class="config-card">
    <div class="card-head">
      <div class="card-icon"><Icon name="admin.brain" size="sm" /></div>
      <div class="card-title-block"><h3>{{ t('adminAgentMemory.recallTitle') }}</h3><p>{{ t('adminAgentMemory.recallDescription') }}</p></div>
    </div>

    <div class="behavior-grid">
      <div class="behavior-item full-row">
        <div class="behavior-label"><span>{{ t('adminAgentMemory.rag') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.ragHint') }}</span></div>
        <ToggleSwitch v-model="ragEnabled" :aria-label="t('adminAgentMemory.toggleRag')" />
      </div>
      <div class="behavior-item full-row source-stack" :class="{ 'is-disabled': !ragEnabled }">
        <div class="behavior-label"><span>{{ t('adminAgentMemory.recallSources') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.recallSourcesHint') }}</span></div>
        <div class="source-row">
          <button v-for="key in RAG_SOURCE_KEYS" :key="key" type="button" class="choice-chip source-chip" :class="{ active: ragAutoSources.includes(key) }" :aria-pressed="ragAutoSources.includes(key)" :disabled="!ragEnabled" @click="toggleRagSource(key, !ragAutoSources.includes(key))">{{ t(`adminAgentMemory.source_${key}`) }}</button>
          <div class="source-bulk">
            <button type="button" class="btn-ghost source-bulk-btn" :disabled="!ragEnabled" @click="ragAutoSources = [...RAG_SOURCE_KEYS]">{{ t('adminAgentMemory.sourceSelectAll') }}</button>
            <button type="button" class="btn-ghost source-bulk-btn" :disabled="!ragEnabled || !ragAutoSources.length" @click="ragAutoSources = []">{{ t('adminAgentMemory.sourceClearAll') }}</button>
          </div>
        </div>
      </div>
      <div class="behavior-item full-row">
        <div class="behavior-label"><span>{{ t('agentConfigUi.indexTtl') }}</span><span class="behavior-desc">{{ t('agentConfigUi.indexTtlHint') }}</span></div>
        <div class="ttl-control"><input v-model.number="ragIndexTtlDays" class="behavior-input compact-input" type="number" min="7" max="365" step="1" :aria-label="t('agentConfigUi.indexTtl')" /><span class="behavior-desc">{{ t('agentConfigUi.days') }}</span></div>
      </div>
      <div class="section-label full-row">{{ t('adminAgentMemory.capability') }}</div>
      <div class="behavior-item full-row">
        <div class="behavior-label"><span>{{ t('adminAgentMemory.capability') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.capabilityHint') }}</span></div>
        <ToggleSwitch v-model="capabilityRagEnabled" :aria-label="t('adminAgentMemory.toggleCapability')" />
      </div>
      <div class="behavior-item full-row" :class="{ 'is-disabled': !capabilityRagEnabled }">
        <div class="behavior-label"><span>{{ t('adminAgentMemory.shadow') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.shadowHint') }}</span></div>
        <ToggleSwitch v-model="capabilityRagShadow" :aria-label="t('adminAgentMemory.toggleShadow')" :disabled="!capabilityRagEnabled" />
      </div>
      <div class="behavior-item full-row" :class="{ 'is-disabled': !capabilityRagEnabled }">
        <div class="behavior-label"><span>{{ t('adminAgentMemory.limit') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.limitHint') }}</span></div>
        <input v-model.number="capabilityRagLimit" class="behavior-input compact-input" type="number" min="1" max="20" step="1" :disabled="!capabilityRagEnabled" />
      </div>
      <div class="behavior-item full-row">
        <div class="behavior-label"><span>{{ t('adminAgentMemory.embedding') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.embeddingHint') }}</span></div>
        <ToggleSwitch v-model="embeddingDraft.enabled" :aria-label="t('adminAgentMemory.toggleEmbedding')" />
      </div>
      <div class="behavior-item full-row">
        <div class="behavior-label"><span>{{ t('adminAgentMemory.multimodal') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.multimodalHint') }}</span></div>
        <ToggleSwitch v-model="embeddingDraft.multimodal" :aria-label="t('adminAgentMemory.toggleMultimodal')" />
      </div>
      <div class="behavior-item full-row"><div class="behavior-label"><span>{{ t('adminAgentMemory.provider') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.providerHint') }}</span></div><AdminSelect :model-value="embeddingDraft.provider" :options="[{ value: 'bailian', label: $t('pageUi.bailian') }, { value: 'openai', label: 'OpenAI' }, { value: 'ollama', label: 'Ollama' }, { value: '', label: t('adminAgentMemory.genericProvider') }]" @update:model-value="embeddingDraft.provider = $event" /></div>
      <div class="behavior-item full-row"><div class="behavior-label"><span>{{ t('adminAgentMemory.model') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.modelHint') }}</span></div><input v-model="embeddingDraft.model" class="behavior-input" placeholder="qwen3-embedding:0.6b" /></div>
      <div class="behavior-item full-row"><div class="behavior-label"><span>{{ t('adminAgentMemory.baseUrl') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.baseUrlHint') }}</span></div><input v-model="embeddingDraft.base_url" class="behavior-input" placeholder="http://…:11434/v1" /></div>
      <div class="behavior-item full-row"><div class="behavior-label"><span>{{ t('adminAgentMemory.apiKey') }}<span v-if="configStore.secretSet.embeddingApiKey" class="secret-mark">· ✓</span></span><span class="behavior-desc">{{ t('adminAgentMemory.apiKeyHint') }}</span></div><input v-model="embeddingDraft.api_key" class="behavior-input" type="password" autocomplete="new-password" :placeholder="configStore.secretSet.embeddingApiKey ? t('adminAgentMemory.configuredKeep') : t('adminAgentMemory.ollamaEmpty')" /></div>
      <div class="behavior-item full-row"><div class="behavior-label"><span>{{ t('adminAgentMemory.dimensions') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.dimensionsHint') }}</span></div><input v-model.number="embeddingDraft.dimensions" class="behavior-input number-input" type="number" :placeholder="t('adminAgentMemory.defaultDimensions')" /></div>
      <div class="behavior-item full-row"><div class="behavior-label"><span>{{ t('adminAgentMemory.testConnection') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.testHint') }}</span></div><div class="action-row"><span v-if="embTest.msg" class="action-message" :class="{ error: !embTest.ok }">{{ embTest.msg }}</span><button class="btn-ghost" :disabled="embTest.loading" @click="testEmbedding">{{ embTest.loading ? t('adminAgentMemory.testing') : t('adminAgentMemory.test') }}</button></div></div>
      <div class="behavior-item full-row"><div class="behavior-label"><span>{{ t('adminAgentMemory.rebuild') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.rebuildHint') }}</span></div><div class="action-row"><span v-if="rebuild.msg" class="action-message" :class="{ error: rebuild.error }">{{ rebuild.msg }}</span><button class="btn-ghost" :disabled="rebuild.running" @click="startRebuild">{{ rebuild.running ? `${t('adminAgentMemory.rebuilding')} ${rebuild.done}/${rebuild.total}` : t('adminAgentMemory.rebuild') }}</button></div></div>
      <div class="behavior-item full-row"><div class="behavior-label"><span>{{ t('adminAgentMemory.indexRebuild') }}</span><span class="behavior-desc">{{ t('adminAgentMemory.indexRebuildHint') }}</span></div><div class="action-row"><span v-if="indexRebuild.msg" class="action-message" :class="{ error: indexRebuild.error }">{{ indexRebuild.msg }}</span><button class="btn-ghost" :disabled="indexRebuild.running" @click="startIndexRebuild">{{ indexRebuild.running ? `${t('adminAgentMemory.indexRebuilding')} ${indexRebuild.done}/${indexRebuild.total}` : t('adminAgentMemory.indexRebuild') }}</button></div></div>
    </div>
    <div class="card-actions"><span class="save-hint" :class="{ error: !!ragError || !!embeddingError }"><template v-if="ragSaved || embeddingSaved">{{ t('adminAgentMemory.saved') }}</template><template v-else>{{ ragError || embeddingError }}</template></span><button class="btn-ghost" @click="resetRag(); resetEmbedding()">{{ t('adminAgentMemory.undo') }}</button><button class="btn-primary" :disabled="ragSaving || embeddingSaving" @click="saveAll">{{ ragSaving || embeddingSaving ? t('adminAgentMemory.saving') : t('adminAgentMemory.save') }}</button></div>
  </section>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import Icon from '@/components/common/icons/Icon.vue'
import AdminSelect from '@/components/AdminSelect.vue'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import { useAdminStore } from '@/stores/admin'
import { useMemoryRecallConfig, RAG_SOURCE_KEYS } from '../useMemoryRecallConfig'
import { useIndexRebuild } from '../useIndexRebuild'
const { configStore, embeddingDraft, ragEnabled, ragAutoSources, toggleRagSource, capabilityRagEnabled, capabilityRagShadow, capabilityRagLimit, ragIndexTtlDays, ragSaving, ragSaved, ragError, embeddingSaving, embeddingSaved, embeddingError, embTest, rebuild, startRebuild, resetEmbedding, resetRag, syncFromStore, saveAll, testEmbedding } = useMemoryRecallConfig()
const { t } = useI18n()
const { rebuild: indexRebuild, startIndexRebuild, pollIndexRebuild } = useIndexRebuild(useAdminStore(), t)
onMounted(async () => { await configStore.fetchConfig(); syncFromStore() })
onMounted(() => { void pollIndexRebuild() })
</script>

<style scoped>
.config-card{background:var(--panel-glass-bg);border:1px solid var(--panel-glass-border);border-radius:var(--card-radius);padding:22px var(--space-xl);color:var(--content-primary);box-shadow:var(--elevation-card);backdrop-filter:var(--panel-glass-blur);-webkit-backdrop-filter:var(--panel-glass-blur)}
.card-head{display:flex;align-items:center;gap:13px;margin-bottom:calc(var(--space-lg) + var(--space-xs))}.card-icon{width:38px;height:38px;border-radius:11px;background:var(--selection-bg);color:var(--action-primary);display:flex;align-items:center;justify-content:center;flex:0 0 38px}.card-title-block{flex:1;min-width:0}.card-title-block h3{color:var(--content-primary);font-size:var(--font-size-md,14px);font-weight:700}.card-title-block p{margin-top:3px;color:var(--content-tertiary);font-size:var(--font-size-sm,12px);line-height:1.5}.behavior-grid{display:flex;flex-direction:column;gap:2px}.behavior-item{display:flex;align-items:center;justify-content:space-between;gap:var(--space-lg);padding:14px 0;border-bottom:1px solid var(--panel-divider)}.behavior-item:last-child{border-bottom:0}.full-row{grid-column:1/-1}.behavior-label{display:flex;flex-direction:column;gap:3px;min-width:0}.behavior-label>span:first-child{color:var(--content-primary);font-size:13px;font-weight:500}.behavior-desc{color:var(--content-tertiary);font-size:12px;line-height:1.5}.behavior-input{width:280px;box-sizing:border-box;padding:7px 10px;border:1px solid var(--border-subtle);border-radius:var(--radius-xs);background:var(--surface-glass);color:var(--content-primary);outline:none}.behavior-input:focus{border-color:var(--action-primary)}.secret-mark{margin-left:6px;color:var(--status-success);font-size:11px}.action-row,.card-actions{display:flex;align-items:center;justify-content:flex-end;gap:10px}.card-actions{margin-top:18px;padding-top:var(--space-lg);border-top:1px solid var(--panel-divider)}.action-message,.save-hint{max-width:420px;overflow:hidden;color:var(--status-success);font-size:12px;text-overflow:ellipsis;white-space:nowrap}.action-message.error,.save-hint.error{color:var(--status-danger)}.btn-ghost,.btn-primary{display:inline-flex;align-items:center;justify-content:center;min-height:30px;padding:6px 14px;border-radius:var(--radius-xs);font-size:13px;cursor:pointer;white-space:nowrap}.btn-ghost{border:1px solid var(--border-subtle);background:var(--surface-glass);color:var(--content-secondary)}.btn-primary{border:0;background:var(--action-primary-bg);color:var(--content-on-accent);font-weight:600}.btn-ghost:disabled,.btn-primary:disabled{opacity:.5;cursor:default}@media(max-width:720px){.behavior-item{align-items:flex-start;flex-direction:column}.behavior-input{width:100%}.card-actions{justify-content:flex-start;flex-wrap:wrap}}
.section-label{padding:18px 0 var(--space-xs);color:var(--content-secondary);font-size:12px;font-weight:700;letter-spacing:.02em}.behavior-item.is-disabled{opacity:.58}.compact-input,.number-input{width:96px;flex:0 0 96px;text-align:center}.behavior-input:disabled{cursor:not-allowed}
.source-stack{flex-direction:column;align-items:stretch;gap:10px}.source-stack .behavior-label{flex-direction:row;align-items:baseline;gap:10px}.source-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;justify-content:flex-start}.source-chip{cursor:pointer;border:1px solid var(--choice-chip-border);font:500 12px var(--font-sans);user-select:none;transition:color var(--motion-hover-control) var(--motion-ease-standard),background-color var(--motion-hover-control) var(--motion-ease-standard),border-color var(--motion-hover-control) var(--motion-ease-standard)}.source-chip.active{font-weight:600}.source-chip:disabled{opacity:.45;cursor:not-allowed;pointer-events:none}.source-bulk{display:flex;gap:6px;margin-left:auto}.source-bulk-btn{white-space:nowrap}
.ttl-control{display:flex;align-items:center;gap:var(--space-sm)}
</style>
