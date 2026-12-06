<template>
  <form class="pm-section" @submit.prevent="save">
    <div class="pm-section-label">{{ t('profileAccountUi.changePassword') }}</div>
    <div class="pm-field"><span class="pm-field-name">{{ t('profileAccountUi.currentPassword') }}</span><input v-model="currentPwd" :aria-label="t('profileAccountUi.currentPassword')" type="password" class="form-input" autocomplete="current-password" :disabled="saving || !passwordAvailable" /></div>
    <div class="pm-field"><span class="pm-field-name">{{ t('profileAccountUi.newPassword') }}</span><input v-model="newPwd" :aria-label="t('profileAccountUi.newPassword')" type="password" class="form-input" autocomplete="new-password" :placeholder="passwordHint" :disabled="saving || !passwordAvailable" /></div>
    <div class="pm-field"><span class="pm-field-name">{{ t('profileAccountUi.confirmPassword') }}</span><input v-model="confirmPwd" :aria-label="t('profileAccountUi.confirmPassword')" type="password" class="form-input" autocomplete="new-password" :disabled="saving || !passwordAvailable" /></div>
    <p v-if="desktop && !passwordAvailable" class="pm-field-hint">{{ t('auth.accountSecuritySignIn') }}</p>
    <p v-else-if="desktop" class="pm-field-hint">{{ t('auth.passwordChangeSignInAgain') }}</p>
    <div class="pm-footer">
      <span v-if="msg" :role="msgType === 'err' ? 'alert' : 'status'" class="pm-msg" :class="msgType">{{ msg }}</span>
      <button type="submit" class="pm-save-btn" :disabled="!currentPwd || !newPwd || !confirmPwd || saving || !passwordAvailable">
        {{ saving ? t('sharedUi.saving') : t('profileAccountUi.changePassword') }}
      </button>
    </div>
  </form>

  <div v-if="showEmailChange" class="pm-sep email-change-divider" />
  <div v-if="showEmailChange" class="pm-section email-change-section">
    <div class="pm-section-label">{{ t('emailChangeUi.title') }}</div>
    <div class="pm-field"><label>{{ t('emailChangeUi.newEmail') }}</label><input v-model="newEmail" type="email" class="form-input" :placeholder="t('emailChangeUi.newEmailPlaceholder')" autocomplete="email" :disabled="emailSaving" /></div>
    <div class="pm-field"><label>{{ t('emailChangeUi.currentPassword') }}</label><input v-model="emailCurrentPwd" type="password" class="form-input" :placeholder="t('emailChangeUi.currentPasswordPlaceholder')" autocomplete="current-password" :disabled="emailSaving" /></div>
    <div class="pm-footer">
      <span v-if="emailMsg" class="pm-msg" :class="emailMsgType">{{ emailMsg }}</span>
      <div v-if="emailPending" class="email-change-actions">
        <button class="pm-style-chip" :disabled="emailSaving" @click="resendEmailChange">{{ emailSaving ? t('emailChangeUi.sending') : t('emailChangeUi.resend') }}</button>
        <button class="pm-style-chip" :disabled="emailSaving" @click="cancelEmailChange">{{ t('emailChangeUi.cancel') }}</button>
      </div>
      <button v-else class="pm-save-btn" :disabled="!newEmail || !emailCurrentPwd || emailSaving" @click="requestEmailChange">
        {{ emailSaving ? t('emailChangeUi.sending') : t('emailChangeUi.submit') }}
      </button>
    </div>
    <p v-if="emailPending" class="email-change-hint">{{ t('emailChangeUi.sentHint') }}</p>
  </div>
</template>

<script setup lang="ts">
import { useDesktopProfile } from './desktopProfile'
import { computed, onActivated, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePreferencesStore } from '@/stores/preferences'
import { newPasswordSchema } from '@gugu/auth/contracts'
import { authApi } from '@/api/auth'

const props = defineProps<{
  passwordOnly?: boolean
  changePassword?: (current: string, next: string) => Promise<void>
}>()
const desktop = useDesktopProfile()
const passwordAvailable = computed(() => !desktop || !!props.changePassword)
const prefsStore = usePreferencesStore()
const { t } = useI18n()
const passwordHint = computed(() => t('profileAccountUi.minPassword'))
const currentPwd = ref('')
const newPwd = ref('')
const confirmPwd = ref('')
const saving = ref(false)
const msg = ref('')
const msgType = ref('ok')
const newEmail = ref('')
const emailCurrentPwd = ref('')
const emailSaving = ref(false)
const emailPending = ref(false)
const emailMsg = ref('')
const emailMsgType = ref('ok')
const emailCapabilityReady = ref(false)
const showEmailChange = computed(() => !desktop && !props.passwordOnly && emailCapabilityReady.value && prefsStore.emailChangeEnabled)
const showEmailChange = computed(() => !props.passwordOnly && (desktop || (emailCapabilityReady.value && prefsStore.emailChangeEnabled)))
let emailCapabilityRefresh: Promise<void> | null = null

function refreshEmailCapability() {
  if (emailCapabilityRefresh) return emailCapabilityRefresh
  emailCapabilityReady.value = false
  if (prefsStore.loaded && typeof prefsStore.refreshEmailChangeEnabled !== 'function') {
    emailCapabilityReady.value = true
    return Promise.resolve()
  }
  emailCapabilityRefresh = (async () => {
    try {
      if (!prefsStore.loaded) {
        prefsStore.emailChangeEnabled = false
        await prefsStore.fetch()
      } else if (typeof prefsStore.refreshEmailChangeEnabled === 'function') {
        await prefsStore.refreshEmailChangeEnabled()
      }
    } finally {
      emailCapabilityReady.value = true
      emailCapabilityRefresh = null
    }
  })()
  return emailCapabilityRefresh
}

onMounted(() => { if (!props.passwordOnly && !desktop) void refreshEmailCapability() })
onActivated(() => { if (!props.passwordOnly && !desktop) void refreshEmailCapability() })

async function save() {
  if (!passwordAvailable.value || saving.value || !currentPwd.value || !newPwd.value || !confirmPwd.value) return
  msg.value = ''
  if (!newPasswordSchema.safeParse(newPwd.value).success) {
    msg.value = passwordHint.value
    msgType.value = 'err'
    return
  }
  if (newPwd.value !== confirmPwd.value) { msg.value = t('profileAccountUi.passwordMismatch'); msgType.value = 'err'; return }
  saving.value = true
  try {
    if (props.changePassword) await props.changePassword(currentPwd.value, newPwd.value)
    else await authApi.changePassword({ currentPassword: currentPwd.value, newPassword: newPwd.value })
    msg.value = t('profileAccountUi.passwordUpdated')
    msgType.value = 'ok'
    currentPwd.value = newPwd.value = confirmPwd.value = ''
  } catch (error) {
    msg.value = (error instanceof Error ? error.message : '') || t('profileAccountUi.changeFailed')
    msgType.value = 'err'
  } finally {
    saving.value = false
  }
}

async function requestEmailChange() {
  emailMsg.value = ''
  emailSaving.value = true
  try {
    await authApi.requestEmailChange({ newEmail: newEmail.value.trim(), currentPassword: emailCurrentPwd.value })
    emailPending.value = true
    emailMsg.value = t('emailChangeUi.sent')
    emailMsgType.value = 'ok'
    newEmail.value = emailCurrentPwd.value = ''
  } catch (error) {
    emailMsg.value = (error instanceof Error ? error.message : '') || t('emailChangeUi.failed')
    emailMsgType.value = 'err'
  } finally { emailSaving.value = false }
}

async function resendEmailChange() {
  emailMsg.value = ''
  emailSaving.value = true
  try {
    await authApi.resendEmailChange()
    emailMsg.value = t('emailChangeUi.sent')
    emailMsgType.value = 'ok'
  } catch (error) {
    emailMsg.value = (error instanceof Error ? error.message : '') || t('emailChangeUi.failed')
    emailMsgType.value = 'err'
  } finally { emailSaving.value = false }
}

async function cancelEmailChange() {
  emailSaving.value = true
  try {
    await authApi.cancelEmailChange()
    emailPending.value = false
    emailMsg.value = t('emailChangeUi.canceled')
    emailMsgType.value = 'ok'
  } catch (error) {
    emailMsg.value = (error instanceof Error ? error.message : '') || t('emailChangeUi.failed')
    emailMsgType.value = 'err'
  } finally { emailSaving.value = false }
}
</script>

<style scoped>
.email-change-section { margin-top: 0; padding-top: var(--space-md); }
.email-change-divider { margin-top: var(--space-xs); }
.email-change-actions { display: flex; gap: var(--space-sm); justify-content: flex-end; }
.email-change-hint { margin: var(--space-sm) 0 0; color: var(--content-tertiary); font-size: 12px; }
</style>
