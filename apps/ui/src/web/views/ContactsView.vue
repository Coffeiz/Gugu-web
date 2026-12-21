<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ClientFields, ClientSummary } from '@gugu/core'
import ContactsPage from '@/views/Contacts/index.vue'
import WorkspaceRouteSkeleton from '@/components/common/feedback/skeleton/WorkspaceRouteSkeleton.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import { clientsApi } from '@/services/api'
import { useLiveStore } from '@/stores/live'
import { useAuthStore } from '@/stores/auth'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { errorMessage, showAppError } from '@/composables/core/useAppToast'

const { t } = useI18n()
defineProps<{ accountId?: string }>()
const auth = useAuthStore()
const live = useLiveStore()
const clients = ref<ClientSummary[]>([])
const loading = ref(true)
const failed = ref(false)
const busy = ref(false)

async function load() {
  loading.value = true
  failed.value = false
  try { clients.value = await clientsApi.list() }
  catch { failed.value = true }
  finally { loading.value = false }
}

async function saveContact(fields: ClientFields, id?: number) {
  if (busy.value) return
  busy.value = true
  try {
    const row = id === undefined ? await clientsApi.create(fields) : await clientsApi.update(id, fields)
    // 推送刷新可能先于创建请求返回。
    clients.value = id === undefined ? [row, ...clients.value.filter(item => item.id !== row.id)]
      : clients.value.map(item => item.id === id ? row : item)
    return row
  } catch (error) { showAppError(errorMessage(error)) }
  finally { busy.value = false }
}

async function remove(client: ClientSummary) {
  if (busy.value) return
  busy.value = true
  try {
    const confirmed = await confirmDialog({
      title: t('pageUi.deleteContactTitle'),
      message: t('pageUi.deleteContactDescription', { name: client.name }),
      tone: 'danger',
      confirmText: t('common.actions.delete'),
    })
    if (!confirmed) return
    await clientsApi.delete(client.id)
    clients.value = clients.value.filter(item => item.id !== client.id)
  } catch (error) { showAppError(errorMessage(error)) }
  finally { busy.value = false }
}

onMounted(load)
watch(() => live.rev.clients, async () => {
  try {
    clients.value = await clientsApi.list()
    failed.value = false
  } catch (error) { showAppError(errorMessage(error)) }
})
</script>

<template>
  <WorkspaceRouteSkeleton v-if="loading" route-name="contacts" delayed />
  <div v-else-if="failed" role="alert">
    <p>{{ $t('pageUi.contactsLoadFailed') }}</p>
    <ActionButton variant="secondary" @click="load">{{ $t('skills.retry') }}</ActionButton>
  </div>
  <ContactsPage v-else :clients="clients" :busy="busy" :save-contact="saveContact"
    :read-related="clientsApi.related" :starred-key="`gugu.web.contacts.starred.${accountId ?? auth.user?.id}`" @remove="remove" />
</template>
