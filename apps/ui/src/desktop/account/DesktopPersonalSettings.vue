<script setup lang="ts">
import DesktopLogs from './DesktopLogs.vue'
import DesktopUpdatePane from './DesktopUpdatePane.vue'
import DesktopAuxiliaryModels from './DesktopAuxiliaryModels.vue'
import TelegramTokenDialog from '@/components/common/gugu-chat/im/TelegramTokenDialog.vue'
import type { TelegramBindingStep } from '@/components/common/gugu-chat/im/useChatImConnect'
import ProfileModal from '@/components/common/profile/ProfileModal.vue'
import ProfileDevicePane from '@/components/common/profile/ProfileDevicePane.vue'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import { showAppError } from '@/composables/core/useAppToast'
import type { RemoteAccountState } from '@gugu/auth/contracts'
import { hasDesktopAgentModelBridge, hasDesktopAuxiliaryModelBridge, requestDesktopAgentModel } from './agent-model-transport'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { callDesktopBridge, desktopRemoteAccount, hasDesktopTelegramGateway, hasRemoteAccountBridge, requestDesktopTelegram, type DesktopTelegramSnapshot } from '@desktop/bridge/bridge'
import DesktopTelegramGateway from '../im/connect/platforms/telegram/DesktopTelegramGateway.vue'
import DesktopAgentModel from './DesktopAgentModel.vue'
import DesktopSyncSettings from './DesktopSyncSettings.vue'
import DesktopFileOpenSettings from './DesktopFileOpenSettings.vue'
import DesktopWorkspaceSettings from './DesktopWorkspaceSettings.vue'
import RemoteAccountPane from './index.vue'
import { desktopImSettingsAdapter } from '../im/connect/adapter'

const props = defineProps<{ show: boolean; initialNav: 'info' | 'prefs'; refreshImportedData?: () => void }>()
const emit = defineEmits<{ close: [] }>()

const { t } = useI18n()
const accountAvailable = hasRemoteAccountBridge()
const accountState = ref<RemoteAccountState>()
let accountVersion = 0
let refreshSeq = 0
function setAccountState(state: RemoteAccountState | undefined) {
  accountVersion += 1
  refreshSeq += 1
  accountState.value = state
}
const canLogout = computed(() => accountAvailable && accountState.value?.state !== 'signed-out' && accountState.value?.state !== 'expired')
const remoteDisplayName = computed(() => {
  const state = accountState.value
  return state?.state === 'connected' ? state.user.displayName || state.user.username : undefined
})
const remoteOrigin = computed(() => accountState.value?.state === 'connected' ? accountState.value.origin : undefined)
const remoteId = computed(() => accountState.value?.state === 'connected' ? accountState.value.user.id : undefined)
const emailSubBusy = ref(false)
async function saveEmailSubscription(emailSubscribed: boolean) {
  const current = accountState.value
  if (current?.state !== 'connected' || emailSubBusy.value) return
  emailSubBusy.value = true
  try {
    const result = await desktopRemoteAccount.profile({
      action: 'save-profile', origin: current.origin, accountId: current.user.id, emailSubscribed,
    })
    setAccountState(result)
  } catch (reason) {
    showAppError(reason instanceof Error ? reason.message : t('subscriptionUi.preferenceLabel'))
  } finally {
    emailSubBusy.value = false
  }
}
const deleteRemoteAccount = computed(() => {
  const origin = remoteOrigin.value
  const accountId = remoteId.value
  if (!origin || !accountId) return undefined
  return async (password: string) => {
    setAccountState(await desktopRemoteAccount.deleteAccount({
      action: 'delete-account', origin, accountId, password,
    }))
    window.dispatchEvent(new Event('gugu-chat-models-changed'))
    emit('close')
  }
})
const changeRemotePassword = computed(() => {
  const origin = remoteOrigin.value
  const accountId = remoteId.value
  if (!origin || !accountId) return undefined
  return async (currentPassword: string, newPassword: string) => {
    setAccountState(await desktopRemoteAccount.changePassword({
      action: 'change-password', origin, accountId, currentPassword, newPassword,
    }))
    window.dispatchEvent(new Event('gugu-chat-models-changed'))
    emit('close')
  }
})
const signingOut = ref(false)
async function refreshSecurityAccount() {
  if (!accountAvailable || accountState.value?.state === 'connected') return
  const requestVersion = accountVersion
  const seq = ++refreshSeq
  try {
    const result = await desktopRemoteAccount.status()
    if (props.show && !signingOut.value && accountVersion === requestVersion && seq === refreshSeq) accountState.value = result
  } catch { /* 无法确认账号时仍可退出。 */ }
}
watch(() => props.show, (show, _previous, onCleanup) => {
  if (!show) return
  setAccountState(accountAvailable ? desktopRemoteAccount.cachedStatus() : undefined)
  if (!accountAvailable) return
  const requestVersion = accountVersion
  const seq = ++refreshSeq
  let current = true
  onCleanup(() => { current = false })
  void desktopRemoteAccount.status().then(state => {
    if (current && !signingOut.value && accountVersion === requestVersion && seq === refreshSeq) accountState.value = state
  }).catch(() => { /* 无法确认账号时仍可退出。 */ })
}, { immediate: true })

async function signOut() {
  if (signingOut.value) return
  signingOut.value = true
  try {
    const result = await desktopRemoteAccount.logout()
    setAccountState(result)
    window.dispatchEvent(new Event('gugu-chat-models-changed'))
    emit('close')
  } catch (error) {
    showAppError(error instanceof Error ? error.message : t('pageUi.remoteOperationFailed'))
  } finally {
    signingOut.value = false
  }
}
const loadDevices = (page: number) => callDesktopBridge(bridge => bridge.onlineDevices(page))
const missingModel = ref(false)
const telegramSnapshot = ref<DesktopTelegramSnapshot>()
const telegramBindingStep = ref<TelegramBindingStep>()
const bindingBusy = ref(false)
const bindingError = ref('')
async function generateTelegramBinding() {
  if (bindingBusy.value) return
  telegramBindingStep.value = {}
  bindingBusy.value = true
  bindingError.value = ''
  try {
    const snapshot = await requestDesktopTelegram({ action: 'bindingCode' })
    if (!snapshot.binding) throw new Error('未取得 Telegram 绑定码')
    telegramSnapshot.value = snapshot
    telegramBindingStep.value = { code: snapshot.binding }
  } catch {
    bindingError.value = t('desktopTelegram.failed')
  } finally {
    bindingBusy.value = false
  }
}
const connectTelegram = hasDesktopTelegramGateway() ? async (token: string) => {
  telegramSnapshot.value = await requestDesktopTelegram({ action: 'save', input: { token } })
  await generateTelegramBinding()
} : undefined

onMounted(async () => {
  if (!hasDesktopAgentModelBridge()) return
  try { missingModel.value = (await requestDesktopAgentModel({ action: 'get' })) === null }
  catch { /* 只在明确未配置时显示提示。 */ }
})
</script>

<template>
  <ProfileModal desktop :desktop-display-name="remoteDisplayName" :desktop-logout="canLogout ? signOut : undefined" :desktop-delete="deleteRemoteAccount" :desktop-change-password="changeRemotePassword" :desktop-im-adapter="desktopImSettingsAdapter" :connect-telegram="connectTelegram" :show="show" :initial-nav="initialNav" @close="$emit('close')" @open-security="refreshSecurityAccount" :refresh-imported-data="refreshImportedData">
    <template #device-info><ProfileDevicePane :load-devices="loadDevices" /></template>
    <template #desktop-update>
      <DesktopUpdatePane />
    </template>
    <template #telegram-status="{ setConfigured }">
      <DesktopTelegramGateway :saved-snapshot="telegramSnapshot" @configured="setConfigured" />
    </template>
    <template #im-notice>
      <p v-if="missingModel" class="pm-field-hint" role="status">{{ t('profileImUi.desktopMissingModel') }}</p>
    </template>
    <template #desktop-model>
      <DesktopAgentModel />
      <div v-if="hasDesktopAgentModelBridge() && hasDesktopAuxiliaryModelBridge()" class="pm-sep" aria-hidden="true"></div>
      <DesktopAuxiliaryModels />
    </template>
    <template #email-subscription>
      <div v-if="accountState?.state === 'connected'" class="pm-field-row">
        <div class="pm-field-desc">
          <span class="pm-field-name">{{ t('subscriptionUi.preferenceLabel') }}</span>
          <span class="pm-field-hint">{{ t('subscriptionUi.hint') }}</span>
        </div>
        <ToggleSwitch :model-value="!!accountState.user.emailSubscribed" :disabled="emailSubBusy"
          :aria-label="t('subscriptionUi.preferenceLabel')"
          @update:model-value="saveEmailSubscription" />
      </div>
    </template>
    <template #desktop-privacy>
      <DesktopSyncSettings />
    </template>
    <template #desktop-file-settings><DesktopFileOpenSettings /></template>
    <template #desktop-workspaces><DesktopWorkspaceSettings /></template>
    <template #desktop-logs><DesktopLogs /></template>
    <template #remote><RemoteAccountPane @account-state="setAccountState($event)" /></template>
  </ProfileModal>
  <TelegramTokenDialog :show="show && !!telegramBindingStep" :busy="bindingBusy" :error="bindingError"
    :binding-step="telegramBindingStep" @close="!bindingBusy && (telegramBindingStep = undefined)" @generate="generateTelegramBinding" />
</template>
