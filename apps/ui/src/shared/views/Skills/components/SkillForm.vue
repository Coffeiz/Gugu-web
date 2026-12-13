<template>
  <BaseModal :show="show" width="620px" background="var(--panel-bg)" @close="emit('close')">
    <div class="skill-form card-close-anchor">
      <div class="form-head">
        <div><h2>{{ skill ? t('skills.editTitle') : t('skills.create') }}</h2><p>{{ t('skills.formHint') }}</p></div>
        <CloseButton card-corner @click="emit('close')" />
      </div>
      <div class="form-field">
        <span id="skill-name-label" class="field-label">{{ t('skills.name') }}</span>
        <input v-model="form.name" maxlength="120" :placeholder="t('skills.namePlaceholder')" aria-labelledby="skill-name-label" />
      </div>
      <div class="form-field description-field">
        <span class="field-label"><span id="skill-description-label">{{ t('skills.description') }}</span><small>{{ t('skills.descriptionCount', { count: form.description_short.length }) }}</small></span>
        <textarea ref="descriptionRef" v-model="form.description_short" class="short-description" maxlength="100" rows="2" :placeholder="t('skills.descriptionPlaceholder')" aria-labelledby="skill-description-label" @input="resizeDescription" />
      </div>
      <div class="form-field">
        <span id="skill-body-label" class="field-label">{{ t('skills.body') }}</span>
        <textarea ref="bodyRef" v-model="form.body" class="skill-body" maxlength="20000" rows="8" :placeholder="t('skills.bodyPlaceholder')" aria-labelledby="skill-body-label" @input="resizeBody" />
      </div>
      <div class="form-label tool-label"><span><b>{{ t('skills.related') }}</b><em>{{ t('skills.relatedHint') }}</em></span><button type="button" class="tool-toggle" @click="toggleTools">{{ toolsExpanded ? t('skills.collapse') : t('skills.expand') }}</button></div>
      <div v-if="toolsExpanded" class="tool-grid">
        <p v-if="toolsLoading" class="tool-state">{{ t('skills.loadingTools') }}</p>
        <div v-else-if="toolsError" class="tool-state tool-state--error">
          <span>{{ toolsError }}</span>
          <button type="button" class="tool-toggle" @click="$emit('load-tools')">{{ t('skills.retry') }}</button>
        </div>
        <p v-else-if="toolsLoaded && !tools.length" class="tool-state">{{ t('skills.noTools') }}</p>
        <template v-else>
          <div v-for="tool in tools" :key="tool.name" class="tool-option" @click="toggleTool(tool.name, !form.related_tools.includes(tool.name))">
          <span class="tool-copy"><b :title="tool.name">{{ tool.name }}</b><small :title="tool.description_short">{{ tool.description_short }}</small></span>
            <Checkbox :model-value="form.related_tools.includes(tool.name)" :aria-label="tool.name" @click.stop @update:model-value="setTool(tool.name, $event)" />
          </div>
        </template>
      </div>
      <p v-if="error || props.externalError" class="form-error">{{ error || props.externalError }}</p>
      <div class="form-actions app-card-actions"><Checkbox v-model="form.enabled" class="enabled-row">{{ t('skills.enableOption') }}</Checkbox><span class="form-action-spacer" /><ActionButton fit variant="secondary" @click="emit('close')">{{ t('common.actions.cancel') }}</ActionButton><ActionButton fit :disabled="busy" @click="submit">{{ busy ? t('common.status.saving') : t('common.actions.save') }}</ActionButton></div>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import { nextTick, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from '@/components/common/overlays/BaseModal.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Checkbox from '@/components/common/controls/Checkbox.vue'
import CloseButton from '@/components/common/overlays/CloseButton.vue'
import type { SkillToolItem, UserSkillItem, UserSkillWrite } from '@/services/api'

const props = defineProps<{
  show: boolean
  skill: UserSkillItem | null
  tools: SkillToolItem[]
  toolsLoaded?: boolean
  toolsLoading?: boolean
  toolsError?: string
  busy?: boolean
  externalError?: string
}>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'load-tools'): void
  (e: 'save', data: UserSkillWrite): void
}>()
const { t } = useI18n()
const error = ref('')
const toolsExpanded = ref(false)
const descriptionRef = ref<HTMLTextAreaElement | null>(null)
const bodyRef = ref<HTMLTextAreaElement | null>(null)
const form = reactive({
  name: props.skill?.name ?? '',
  description_short: props.skill?.description_short ?? '', description_long: props.skill?.description_long ?? '',
  category: props.skill?.category ?? 'personal', related_tools: [...(props.skill?.related_tools ?? [])],
  body: props.skill?.body ?? '', enabled: props.skill?.enabled ?? true,
})

function submit() {
  error.value = ''
  if (!form.name.trim() || !form.description_short.trim() || !form.body.trim()) {
    error.value = t('skills.fillRequired')
    return
  }
  emit('save', { ...form, description_long: props.skill?.description_long ?? null })
}

function resizeTextarea(textarea: HTMLTextAreaElement, maxHeight: number, minHeight: number) {
  textarea.style.height = 'auto'
  textarea.style.height = `${Math.min(Math.max(textarea.scrollHeight, minHeight), maxHeight)}px`
}
function resizeDescription(event: Event) {
  resizeTextarea(event.currentTarget as HTMLTextAreaElement, 90, 54)
}
function resizeBody(event: Event) {
  resizeTextarea(event.currentTarget as HTMLTextAreaElement, 320, 128)
}
function setTool(name: string, checked: boolean) {
  const tools = new Set(form.related_tools)
  if (checked) tools.add(name)
  else tools.delete(name)
  form.related_tools = [...tools]
}
function toggleTool(name: string, checked: boolean) { setTool(name, checked) }
function toggleTools() {
  toolsExpanded.value = !toolsExpanded.value
  if (toolsExpanded.value && !props.toolsLoaded) emit('load-tools')
}
onMounted(() => {
  nextTick(() => {
    if (descriptionRef.value) resizeTextarea(descriptionRef.value, 90, 54)
    if (bodyRef.value) resizeTextarea(bodyRef.value, 320, 128)
  })
})
</script>

<style scoped>
.skill-form { position:relative; z-index:1; isolation:isolate; --card-actions-inset: var(--space-xl); padding: var(--space-xl) var(--card-actions-inset) 0; color:var(--content-primary); max-height:calc(100vh - 48px); overflow-y:auto; scrollbar-gutter:auto; scrollbar-width:thin; scrollbar-color:var(--scrollbar-thumb) transparent; }
.form-head { display:flex; justify-content:space-between; align-items:flex-start; padding-right:calc(var(--card-close-safe-area) - var(--space-xl)); margin-bottom:var(--space-lg); }.form-head h2 { font-size:20px; margin:0; }.form-head p { color:var(--content-secondary); font-size:12px; margin:var(--space-xs) 0 0; }
.form-field, .form-label { display:flex; flex-direction:column; gap:var(--space-xs); color:var(--content-secondary); font-size:12px; margin-top:var(--space-md); }.form-label span { font-size:11px; color:var(--content-tertiary); font-weight:400; }.field-label { display:flex; align-items:baseline; justify-content:space-between; gap:var(--space-md); }.field-label small { color:var(--content-tertiary); font-size:11px; font-weight:400; }
input:not([type="checkbox"]), textarea { box-sizing:border-box; width:100%; border:1px solid var(--input-border); background:var(--input-bg); color:var(--input-fg); border-radius:var(--radius-xs); padding:var(--space-sm) var(--space-sm); font:inherit; outline:none; resize:none; box-shadow:var(--input-hover-shadow); transition:background-color var(--motion-hover-control) var(--motion-ease-standard), border-color var(--motion-hover-control) var(--motion-ease-standard), box-shadow var(--motion-hover-control) var(--motion-ease-standard), color var(--motion-hover-control) var(--motion-ease-standard); }.short-description { min-height:54px; max-height:90px; overflow-y:auto; line-height:1.5; }.skill-body { min-height:128px; max-height:320px; overflow-y:auto; line-height:1.55; }.skill-form input:not([type="checkbox"]):hover, .skill-form textarea:hover { background:var(--input-bg-hover); border-color:var(--input-border-hover); box-shadow:var(--input-hover-shadow); }.skill-form input:not([type="checkbox"]):focus, .skill-form textarea:focus { background:var(--input-bg-focus); border-color:var(--input-border-focus); box-shadow:var(--input-hover-shadow); }.skill-form input:disabled { opacity:.55; }
.tool-label { flex-direction:row; align-items:center; justify-content:space-between; }.tool-label > span { display:flex; flex-direction:column; gap:var(--space-xs); }.tool-label b { color:var(--content-secondary); font-weight:500; }.tool-label em { color:var(--content-tertiary); font-size:11px; font-style:normal; font-weight:400; }.tool-toggle { min-height:28px; border:1px solid var(--action-outline); padding:var(--space-xs) var(--space-sm); border-radius:var(--radius-xs); color:var(--selection-fg); background:var(--action-soft); cursor:pointer; font:500 11px var(--font-sans); transition:background-color var(--motion-hover-control) var(--motion-ease-standard),border-color var(--motion-hover-control) var(--motion-ease-standard),color var(--motion-hover-control) var(--motion-ease-standard); }.tool-toggle:hover { color:var(--content-primary); border-color:var(--action-primary); background:var(--action-soft-hover); }
.tool-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:var(--space-sm); margin-top:var(--space-sm); }.tool-option { display:flex; flex-direction:row; align-items:center; gap:var(--space-sm); padding:var(--space-sm); margin:0; border:1px solid var(--border-default); border-radius:var(--control-radius); background:color-mix(in srgb,var(--surface-card-solid) 88%,var(--surface-glass)); box-shadow:var(--elevation-card); color:var(--content-secondary); cursor:pointer; transition:background-color var(--motion-hover-control) var(--motion-ease-standard),border-color var(--motion-hover-control) var(--motion-ease-standard),box-shadow var(--motion-hover-control) var(--motion-ease-standard); }.tool-option:hover { background:color-mix(in srgb,var(--surface-card-solid) 96%,var(--surface-glass-hover)); border-color:var(--border-hover); box-shadow:var(--elevation-card-hover); }.tool-option:has(input:checked) { background:color-mix(in srgb,var(--surface-card-solid) 88%,var(--surface-glass)); border-color:var(--action-outline); color:var(--content-secondary); }.tool-copy { order:1; display:flex; flex:1; flex-direction:column; gap:var(--space-xs); min-width:0; }.tool-option > .app-checkbox { order:2; margin-left:auto; }.tool-option b,.tool-option small { display:block; width:100%; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }.tool-option b { color:var(--content-primary); font-size:12px; line-height:1.5; }.tool-option small { color:var(--content-tertiary); line-height:1.5; }
.tool-state { grid-column:1 / -1; margin:0; padding:var(--space-md); color:var(--content-secondary); font-size:12px; }.tool-state--error { display:flex; align-items:center; justify-content:space-between; gap:var(--space-md); color:var(--danger-fg); }
.enabled-row { flex:0 0 auto; flex-direction:row; align-items:center; gap:var(--space-sm); min-height:34px; box-sizing:border-box; padding:var(--space-sm) 0; margin:0; color:var(--content-secondary); }.form-action-spacer { flex:1; }.form-error { color:var(--danger-fg); font-size:12px; margin:var(--space-md) 0 0; }.form-actions.app-card-actions { display:flex; align-items:center; justify-content:flex-end; gap:var(--space-xs); margin-top:var(--space-xl); }
:global(html[data-theme][data-family] .skill-form::-webkit-scrollbar) { width:var(--scrollbar-size-editor); height:var(--scrollbar-size-editor); background:transparent; }
:global(html[data-theme][data-family] .skill-form::-webkit-scrollbar-track), :global(html[data-theme][data-family] .skill-form::-webkit-scrollbar-track-piece), :global(html[data-theme][data-family] .skill-form::-webkit-scrollbar-corner) { background:transparent; }
:global(html[data-theme][data-family] .skill-form::-webkit-scrollbar-thumb) { min-height:var(--scrollbar-min-thumb); border:0; border-radius:var(--radius-pill); background:var(--scrollbar-thumb); transition:background-color var(--scrollbar-overlay-transition); }
:global(html[data-theme][data-family] .skill-form::-webkit-scrollbar-thumb:hover) { background:var(--scrollbar-thumb-hover); }
@media(max-width:620px){.tool-grid{grid-template-columns:1fr}}
</style>
