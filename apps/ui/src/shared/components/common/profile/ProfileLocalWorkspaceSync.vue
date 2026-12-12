<template>
  <div v-if="targetWorkspace && local?.syncLocalWorkspace">
    <div class="pm-sep" aria-hidden="true" />
    <section class="pm-section">
      <h3 class="pm-section-label">{{ t('profileDataUi.syncLocalWorkspace') }}</h3>
      <p class="pm-field-hint">{{ t('profileDataUi.localWorkspaceHint') }}</p>
      <ActionButton fit variant="secondary" :disabled="archiveBusy || syncingLocal" @click="syncLocalWorkspace">
        {{ t(syncingLocal ? 'profileDataUi.syncingLocalWorkspace' : 'profileDataUi.syncLocalWorkspace') }}
      </ActionButton>
      <p v-if="localSyncResult" class="pm-field-hint" role="status">{{ t('profileDataUi.localWorkspaceResult', localSyncResult) }}</p>
      <p v-if="error" class="pm-field-hint" role="alert">{{ error }}</p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, type PropType } from 'vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import { useI18n } from 'vue-i18n'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { useLocalPreferencesAccess } from '@/services/localPreferencesAccess'

const props = defineProps({ archiveBusy: Boolean, refreshImportedData: Function as PropType<() => void> })
const { t } = useI18n()
const local = useLocalPreferencesAccess()
const error = ref('')
const targetWorkspace = ref<{ origin: string; accountId: string; username: string } | null>(null)
const syncingLocal = defineModel<boolean>('busy', { required: true })
const localSyncResult = ref<{ sent: number; skipped: number; rejected: number } | null>(null)

onMounted(async () => {
  try {
    targetWorkspace.value = await local?.connectedWorkspace?.() ?? null
  } catch {
    targetWorkspace.value = null
  }
})

async function syncLocalWorkspace() {
  const account = targetWorkspace.value
  if (!account || !local?.syncLocalWorkspace || syncingLocal.value || props.archiveBusy) return
  const confirmed = await confirmDialog({
    title: t('profileDataUi.syncLocalWorkspace'),
    message: t('profileDataUi.localWorkspaceTarget', account),
    tone: 'warning',
    confirmText: t('profileDataUi.syncLocalWorkspace'),
  })
  if (!confirmed || syncingLocal.value || props.archiveBusy) return
  syncingLocal.value = true
  localSyncResult.value = null
  error.value = ''
  try {
    localSyncResult.value = await local.syncLocalWorkspace({ origin: account.origin, accountId: account.accountId })
    props.refreshImportedData?.()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : t('profileDataUi.localWorkspaceSyncFailed')
  } finally { syncingLocal.value = false }
}

</script>
