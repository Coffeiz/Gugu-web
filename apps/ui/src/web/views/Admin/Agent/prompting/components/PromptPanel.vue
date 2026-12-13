<template>
  <section class="config-card prompts-card">
    <div class="card-head">
      <div class="card-icon" style="--ic:rgba(122,184,200,0.14);--stroke:#7ab8c8"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 6h12M4 10h8M4 14h6"/></svg></div>
      <div class="card-title-block"><h3>{{ t('adminAgentPrompt.title') }}</h3><p>{{ t('adminAgentPrompt.description') }}</p></div>
      <div class="profile-switcher">
        <button v-for="profile in profiles" :key="profile.profile" class="toggle-btn" :class="{ active: activeProfile === profile.profile }" :data-label="profile.profile" @click="switchProfile(profile.profile)">{{ profileLabels[profile.profile] || profile.profile }}</button>
      </div>
    </div>
    <div v-if="cautions[activeProfile]" class="persona-caution" :class="`persona-caution--${activeProfile}`">{{ cautions[activeProfile] }}</div>
    <div class="prompt-editor-wrap">
      <textarea ref="textarea" v-model="promptContent" class="prompt-textarea control-resizable scroll-surface scroll-surface--editor" :placeholder="t('adminAgentPrompt.inputPlaceholder')" spellcheck="false" />
      <div class="placeholder-panel"><div class="placeholder-title">{{ t('adminAgentPrompt.placeholders') }}</div><div v-for="placeholder in placeholders" :key="placeholder.key" class="placeholder-item" :title="t('adminAgentPrompt.insert')" @click="insertPlaceholder(placeholder.key, textarea)"><code>{{ placeholder.key }}</code><span>{{ placeholder.desc }}</span></div></div>
    </div>
    <div class="card-actions"><span class="save-hint" :class="{ error: !!promptError, muted: !promptSaved && !promptError }"><template v-if="promptSaved">{{ t('adminAgentPrompt.saved') }}</template><template v-else-if="promptError">{{ promptError }}</template><template v-else>{{ t('adminAgentPrompt.saveHint') }}</template></span><button class="btn-primary" :class="{ loading: promptSaving }" :disabled="promptSaving" @click="savePrompt">{{ promptSaving ? t('adminAgentPrompt.saving') : t('adminAgentPrompt.save') }}</button></div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { usePromptConfig } from '../usePromptConfig'
import { useI18n } from 'vue-i18n'
const { activeProfile, profiles, placeholders, promptContent, promptSaving, promptSaved, promptError, refreshProfiles, switchProfile, insertPlaceholder, savePrompt } = usePromptConfig()
const { t } = useI18n()
const textarea = ref<HTMLTextAreaElement | null>(null)
const profileLabels = computed<Record<string, string>>(() => ({ persona: t('adminAgentPrompt.persona'), skills: t('adminAgentPrompt.skills'), policy: t('adminAgentPrompt.policy'), reflection: t('adminAgentPrompt.reflection'), compress: t('adminAgentPrompt.compress') }))
const cautions = computed<Record<string, string>>(() => ({
  persona: t('adminAgentPrompt.personaCaution'),
  skills: t('adminAgentPrompt.skillsCaution'),
  policy: t('adminAgentPrompt.policyCaution'),
  reflection: t('adminAgentPrompt.reflectionCaution'),
  compress: t('adminAgentPrompt.compressCaution'),
}))
onMounted(refreshProfiles)
</script>

<style scoped>
.config-card { background: rgba(255,255,255,.05); backdrop-filter: blur(24px); border: 1px solid rgba(255,255,255,.09); border-radius: 16px; padding: 22px var(--space-xl); color: rgba(255,255,255,.82); }
.card-head { display:flex; align-items:center; gap:13px; margin-bottom:calc(var(--space-lg) + var(--space-xs)); }.card-icon{width:38px;height:38px;border-radius:11px;background:var(--ic);display:flex;align-items:center;justify-content:center;flex-shrink:0}.card-icon svg{width:18px;height:18px;color:var(--stroke)}.card-title-block{flex:1}.card-title-block h3{font-size:14px;font-weight:700}.card-title-block p{font-size:12px;color:rgba(255,255,255,.38);margin-top:2px}.profile-switcher{display:flex;gap:6px;margin-left:auto}.toggle-btn{padding:6px var(--space-lg);border-radius:9px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.05);font-size:13px;color:rgba(255,255,255,.38);cursor:pointer;transition:background-color var(--motion-hover-control) var(--motion-ease-standard),border-color var(--motion-hover-control) var(--motion-ease-standard),color var(--motion-hover-control) var(--motion-ease-standard),filter var(--motion-hover-control) var(--motion-ease-standard)}.toggle-btn:hover:not(:disabled){background:rgba(255,255,255,.08);color:rgba(255,255,255,.72)}.toggle-btn.active{background:color-mix(in srgb, var(--action-primary) 20%, transparent);border-color:color-mix(in srgb, var(--action-primary) 35%, transparent);color:rgba(255,255,255,.88);font-weight:600}.toggle-btn.active:hover:not(:disabled){filter:brightness(1.12)}.persona-caution{margin:0 0 var(--space-md);padding:10px 14px;border-radius:10px;font-size:13px;line-height:1.6;background:rgba(214,138,90,.12);border:1px solid rgba(214,138,90,.3);color:#b07043}.persona-caution--skills{background:color-mix(in srgb, var(--action-primary) 12%, transparent);border-color:color-mix(in srgb, var(--action-primary) 30%, transparent);color:#8f93cc}.persona-caution--policy{background:rgba(214,90,90,.12);border-color:rgba(214,90,90,.3);color:#d08080}.prompt-editor-wrap{display:grid;grid-template-columns:1fr 200px;gap:14px;min-height:380px}.prompt-textarea{width:100%;min-height:380px;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.09);border-radius:10px;padding:14px var(--space-lg);font-family:monospace;font-size:13px;line-height:1.7;color:rgba(255,255,255,.82);outline:none;box-sizing:border-box}.prompt-textarea:focus{border-color:color-mix(in srgb, var(--action-primary) 40%, transparent)}.placeholder-panel{display:flex;flex-direction:column;gap:6px}.placeholder-title{font-size:11px;color:rgba(255,255,255,.25);margin-bottom:2px}.placeholder-item{display:flex;flex-direction:column;gap:2px;padding:var(--space-sm) 10px;border-radius:8px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);cursor:pointer}.placeholder-item:hover{background:color-mix(in srgb, var(--action-primary) 12%, transparent)}.placeholder-item code{font-family:monospace;font-size:12px;color:color-mix(in srgb, var(--action-primary-hover) 90%, transparent)}.placeholder-item span{font-size:11px;color:rgba(255,255,255,.3)}.card-actions{display:flex;align-items:center;gap:10px;margin-top:18px;padding-top:var(--space-lg);border-top:1px solid rgba(255,255,255,.07)}.save-hint{flex:1;font-size:12px;color:#5ab899}.save-hint.muted{color:rgba(255,255,255,.28)}.save-hint.error{color:#e07878}.btn-primary{padding:7px 18px;border:0;border-radius:9px;background:var(--action-primary-bg);color:#fff;font-size:13px;font-weight:600;cursor:pointer;transition:filter var(--motion-hover-control) var(--motion-ease-standard)}.btn-primary:hover:not(:disabled){filter:brightness(1.1)}.btn-primary:disabled{opacity:.5;cursor:default}@media(max-width:900px){.prompt-editor-wrap{grid-template-columns:1fr}.profile-switcher{flex-wrap:wrap;margin-left:0}}
.card-actions { border-top-color: var(--panel-divider); }
</style>
