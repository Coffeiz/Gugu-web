<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RiUserAddLine } from '@remixicon/vue'
import type { ClientFields } from '@gugu/core'
import SelectPopup from '@/components/common/controls/SelectPopup.vue'
import FlipChevron from '@/components/common/controls/FlipChevron.vue'
import { useProjectAccess } from '@/api/projects'
import { errorMessage, showAppError } from '@/composables/core/useAppToast'
import NewContactModal from '@/views/Contacts/components/NewContactModal.vue'
import { normalizeContactFields } from '@/views/Contacts/contactFields'
const props = defineProps({ contactId: Number, modelValue: { type: String, default: '' } })
const emit = defineEmits<{ 'update:modelValue': [value: string]; selected: [id: number | null, name: string] }>()
const { t } = useI18n()
const access = useProjectAccess()
const contacts = ref<{ id: number; name: string }[]>([])
const loading = ref(true)
const creating = ref(false)
const saving = ref(false)
const draft = ref<ClientFields>({ name: '' })
let active = true
onScopeDispose(() => { active = false })
const options = computed(() => [{ value: '', label: t('projectContactUi.none') }, ...contacts.value.map(({ id, name }) => ({
  value: String(id), label: contacts.value.some(c => c.id !== id && c.name === name) ? `${name} · #${id}` : name,
}))])
const selectedId = computed(() => props.contactId == null ? '' : String(props.contactId))
function choose(value: string) {
  const contact = contacts.value.find(c => String(c.id) === value)
  emit('update:modelValue', contact?.name ?? '')
  emit('selected', contact?.id ?? null, contact?.name ?? '')
}
onMounted(async () => {
  try {
    const rows = await access.listContacts?.() ?? []
    if (active) contacts.value = rows
  } catch (error) { if (active) showAppError(errorMessage(error)) }
  finally { if (active) loading.value = false }
})

function startCreate(close: () => void) {
  close()
  draft.value = { name: '' }
  creating.value = true
}

async function createContact() {
  if (saving.value || !access.createContact || !draft.value.name.trim()) return
  saving.value = true
  try {
    const contact = await access.createContact(normalizeContactFields(draft.value))
    if (!active) return
    contacts.value = [...contacts.value, contact]
    choose(String(contact.id))
    creating.value = false
  } catch (error) { if (active) showAppError(errorMessage(error)) }
  finally { saving.value = false }
}
</script>

<template>
  <SelectPopup class="project-contact-select" :model-value="selectedId" :selected-label="modelValue || t('projectContactUi.none')"
    :options="options" :disabled="loading" :aria-label="t('projects.client')"
    @update:model-value="choose">
    <template #trigger="{ label, open }">
      <span class="project-contact-trigger-content">{{ label }}</span>
      <FlipChevron :open="open" :size="11" class="project-contact-chevron" />
    </template>
    <template #options="{ select, close }">
      <button v-for="option in options" :key="option.value" type="button" class="popup-menu-item project-contact-option"
        :class="{ active: selectedId === option.value }" @mousedown.prevent="select(option.value)">
        <span>{{ option.label }}</span>
      </button>
      <template v-if="access.createContact">
        <div class="popup-menu-sep" role="separator" />
        <button type="button" class="popup-menu-item project-contact-option"
          @mousedown.stop @click.stop="startCreate(close)">
          <RiUserAddLine size="15px" aria-hidden="true" />
          <span>{{ t('pageUi.newContact') }}</span>
        </button>
      </template>
    </template>
  </SelectPopup>
  <NewContactModal v-model="draft" :show="creating" :busy="saving" teleport-to="body"
    @close="!saving && (creating = false)" @save="createContact" />
</template>

<style scoped>
.project-contact-select { width: 100%; min-width: 0; }
.project-contact-select :deep(.select-popup-trigger) { position: relative; width: 100%; min-width: 0; min-height: var(--control-sm); justify-content: center; }
.project-contact-trigger-content { display: inline-block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.5; }
.project-contact-select :deep(.select-popup-trigger > .project-contact-chevron) { position: absolute; right: 12px; color: var(--popup-item-fg-muted); }
.project-contact-option { display: flex; align-items: center; justify-content: center; gap: var(--space-xs); text-align: center; }
.project-contact-option > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.project-contact-option > svg { flex-shrink: 0; }
</style>
