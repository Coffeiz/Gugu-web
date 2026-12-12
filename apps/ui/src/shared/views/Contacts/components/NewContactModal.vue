<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue'
import type { ClientFields } from '@gugu/core'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import BaseModal from '@/components/common/overlays/BaseModal.vue'
import CloseButton from '@/components/common/overlays/CloseButton.vue'
import ContactInformation from './ContactInformation.vue'

const props = defineProps<{ show: boolean; busy: boolean; teleportTo?: string }>()
const emit = defineEmits<{ close: []; save: [] }>()
const fields = defineModel<ClientFields>({ required: true })
const formId = useId()
const nameInput = ref<HTMLInputElement>()
watch(() => props.show, async show => {
  if (show) {
    await nextTick()
    nameInput.value?.focus()
  }
})
</script>

<template>
  <BaseModal :show="show" :teleport-to="teleportTo" width="480px" background="var(--panel-bg)" @close="emit('close')">
    <div class="new-contact-modal" role="dialog" aria-modal="true" :aria-label="$t('pageUi.newContact')">
      <header class="new-contact-header">
        <h2>{{ $t('pageUi.newContact') }}</h2>
        <CloseButton :disabled="busy" @click="emit('close')" />
      </header>
      <input ref="nameInput" v-model="fields.name" class="form-input" :form="formId"
        :aria-label="$t('pageUi.contactName')" :placeholder="$t('pageUi.enterContactName')"
        required maxlength="200" :disabled="busy" />
      <ContactInformation v-model="fields" :form-id="formId" editing hide-actions :busy="busy" @save="emit('save')" />
      <footer class="new-contact-actions app-card-actions">
        <ActionButton fit variant="secondary" :disabled="busy" @click="emit('close')">{{ $t('common.actions.cancel') }}</ActionButton>
        <ActionButton fit type="submit" :form="formId" :disabled="busy || !fields.name.trim()">{{ $t('common.actions.save') }}</ActionButton>
      </footer>
    </div>
  </BaseModal>
</template>

<style scoped>
.new-contact-modal {
  --card-actions-inset: var(--space-lg);
  padding: var(--space-lg) var(--card-actions-inset) 0;
}
.new-contact-actions { margin-block-start: var(--space-lg); }
.new-contact-header { display: flex; align-items: center; justify-content: space-between; gap: var(--space-md); margin-block-end: var(--space-md); }
.new-contact-header h2 { margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: var(--font-size-title); }
</style>
