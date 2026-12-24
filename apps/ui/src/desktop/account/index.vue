<script setup lang="ts">
import Checkbox from '@/components/common/controls/Checkbox.vue'
import LegalLinks from '@/components/common/auth/LegalLinks.vue'
import ProfileMembershipCredits from '@/components/common/profile/ProfileMembershipCredits.vue'
import { callDesktopBridge } from '@desktop/bridge/bridge'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import MacPrivacyPermissionGuide from '../shared/components/MacPrivacyPermissionGuide.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import { getRegistrationValidationError } from '@/utils/registrationValidation'
import { DesktopBridgeError, desktopLoginAccountKey, desktopRemoteAccount, hasRemoteAccountBridge, hasRemoteRegistrationBridge } from '@desktop/bridge/bridge'
import { errorMessage, showAppError } from '@/composables/core/useAppToast'
import type { RemoteAccountState, RemoteCapabilities } from '@gugu/auth/contracts'

const props = defineProps<{ inDialog?: boolean }>()
const emit = defineEmits<{ signedIn: [account: RemoteAccountState]; accountState: [state: RemoteAccountState] }>()
const available = hasRemoteAccountBridge()
const registrationAvailable = hasRemoteRegistrationBridge()
const registering = defineModel<boolean>('registering', { default: false })
const { t } = useI18n()
const account = ref<RemoteAccountState | null>(null)
const busy = ref(false)
const error = ref('')
const server = ref('')
const selection = ref<'default' | 'custom'>('default')
const serverOptions = [
  { key: 'default', label: 'pageUi.cloudServerOption' },
  { key: 'custom', label: 'auth.customServer' },
] as const
const serverAddress = computed(() => {
  if (selection.value === 'default') return undefined
  const address = server.value.trim()
  return address && (address.includes('://') ? address : 'https://' + address)
})
const capabilities = ref<RemoteCapabilities | null>(null)
const discoveryError = ref('')
const localNetworkBlocked = ref(false)
const discovering = ref(false)
const isMacPlatform = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)
function isIncompleteServerAddress(address: string | undefined): boolean {
  if (!address) return false
  const trimmed = address.trim()
  return trimmed.endsWith('://') || trimmed.endsWith(':')
}
function isLocalNetworkAddress(address: string | undefined): boolean {
  if (!address) return false
  try {
    const host = new URL(address).hostname.toLowerCase()
    if (host.endsWith('.local')) return true
    const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/u.exec(host)
    if (!m) return false
    const a = Number(m[1]), b = Number(m[2])
    return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
  } catch {
    return false
  }
}
function openLocalNetworkSettings() {
  void desktopRemoteAccount.openLocalNetworkSettings().catch(reason => showAppError(errorMessage(reason)))
}
function startAppBundleDrag() {
  void desktopRemoteAccount.startAppBundleDrag().catch(reason => showAppError(errorMessage(reason)))
}
const discoveryMessage = computed(() => discovering.value ? t('pageUi.checkingRemote') : discoveryError.value)
const verificationRequired = computed(() => capabilities.value?.registration === 'email-code')
const canRegister = computed(() => registrationAvailable && capabilities.value !== null && capabilities.value.registration !== 'closed')
const verificationCode = ref('')
const codeSending = ref(false)
const codeCountdown = ref(0)
let disposed = false
let codeTimer: ReturnType<typeof setInterval> | undefined

function resetCode() {
  clearInterval(codeTimer)
  codeCountdown.value = 0
  verificationCode.value = ''
}

watch([selection, serverAddress], ([mode, address]) => {
  if (!available || !isMacPlatform || mode !== 'custom' || !isLocalNetworkAddress(address)) {
    localNetworkBlocked.value = false
    return
  }
  let active = true
  void desktopRemoteAccount.checkLocalNetworkPermission()
    .then(status => { if (active) localNetworkBlocked.value = status === 'denied' })
    .catch(() => { if (active) localNetworkBlocked.value = false })
  return () => { active = false }
}, { immediate: true })

watch(serverAddress, (address, _previous, onCleanup) => {
  capabilities.value = null
  discoveryError.value = ''
  discovering.value = false
  resetCode()
  if (!available || address === '' || isIncompleteServerAddress(address)) return
  discovering.value = true
  let current = true
  const timer = setTimeout(async () => {
    try {
      const discovered = await desktopRemoteAccount.capabilities({ server: address })
      if (current) {
        capabilities.value = discovered
        if (discovered.registration === 'closed') showRegistration(false)
      }
    } catch (reason) {
      if (!current) return
      const code = reason instanceof DesktopBridgeError ? reason.code : undefined
      discoveryError.value = address === undefined && code === 'unsupported'
        ? t('auth.defaultServerUnavailable')
        : code === 'unavailable' || code === 'network_error'
          ? t('auth.serverUnreachable')
          : t('auth.serverDiscoveryFailed')
    } finally {
      if (current) discovering.value = false
    }
  }, address === undefined ? 0 : 350)
  onCleanup(() => { current = false; clearTimeout(timer) })
}, { immediate: true })
const username = ref('')
const password = ref('')
const rememberPassword = ref(false)
const filledPassword = ref('')
const rememberedAccountKey = computed(() => desktopLoginAccountKey(serverAddress.value))
watch(rememberedAccountKey, (key, _previous, onCleanup) => {
  if (registering.value) return
  password.value = filledPassword.value = ''
  rememberPassword.value = false
  try {
    username.value = key ? window.localStorage.getItem(key) ?? '' : ''
  } catch {
    username.value = ''
  }
  if (!available || !key) return
  const initial = username.value
  let current = true
  onCleanup(() => { current = false })
  void desktopRemoteAccount.rememberedLogin(serverAddress.value).then(result => {
    if (current && !registering.value && !password.value && username.value === initial && result.state === 'signed-out' && result.rememberedUsername) {
      username.value = result.rememberedUsername
      password.value = filledPassword.value = result.rememberedPassword ?? ''
      rememberPassword.value = Boolean(result.rememberedPassword)
    }
  }).catch(() => {})
}, { immediate: true })
const email = ref('')
watch(email, resetCode)
const confirmPassword = ref('')
const registrationNotice = ref(false)
const usernameLabel = computed(() => t(registering.value ? 'auth.username' : 'auth.usernameOrEmail'))
watch(username, () => {
  if (filledPassword.value && password.value === filledPassword.value) password.value = ''
  filledPassword.value = ''
}, { flush: 'sync' })
const displayName = ref('')
const profileSaved = ref(false)

function applyAccount(next: RemoteAccountState) {
  const previous = account.value
  if (!previous && next.state === 'signed-out' && next.lastCustomServer && !server.value) {
    server.value = next.lastCustomServer
    selection.value = 'custom'
  }
  if (next.state === 'connected' && previous?.state === 'connected' && next.user.id === previous.user.id && next.origin === previous.origin) {
    if (displayName.value === (previous.user.displayName ?? '')) displayName.value = next.user.displayName ?? ''
    account.value = { ...previous, ...next }
  } else {
    account.value = next
    displayName.value = next.state === 'connected' ? next.user.displayName ?? '' : ''
    profileSaved.value = false
  }
  emit('accountState', account.value)
}

function refreshProfile() {
  const current = account.value
  if (busy.value || document.visibilityState !== 'visible' || current?.state !== 'connected') return
  void perform(async () => {
    const result = await desktopRemoteAccount.profile({ action: 'refresh-profile', origin: current.origin, accountId: current.user.id })
    return result.state === 'offline' ? current : result
  })
}

function saveProfile() {
  const current = account.value
  if (current?.state !== 'connected') return
  return perform(async () => {
    const result = await desktopRemoteAccount.profile({
      action: 'save-profile', origin: current.origin, accountId: current.user.id, displayName: displayName.value.trim() || null,
    })
    if (result.state === 'connected') {
      displayName.value = result.user.displayName ?? ''
      profileSaved.value = true
    }
    return result
  })
}

async function login() {
  const address = serverAddress.value
  if (busy.value || !capabilities.value || !username.value.trim() || !password.value) return
  const input = {
    server: address,
    username: username.value.trim(), password: password.value, rememberPassword: rememberPassword.value,
  }
  password.value = ''
  registrationNotice.value = false
  await perform(async () => {
    const result = await desktopRemoteAccount.login(input)
    if (result.state === 'connected') emit('signedIn', result)
    return result
  })
}

function showRegistration(show: boolean) {
  accepted.value = false
  registering.value = show
  error.value = ''
  password.value = confirmPassword.value = ''
  registrationNotice.value = false
  resetCode()
}

async function sendCode() {
  if (codeSending.value || busy.value || codeCountdown.value || !verificationRequired.value) return
  const address = serverAddress.value
  const recipient = email.value.trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    error.value = t('auth.invalidEmail')
    return
  }
  codeSending.value = true
  error.value = ''
  try {
    await desktopRemoteAccount.sendRegistrationCode({ server: address, email: recipient })
    if (disposed || !registering.value || address !== serverAddress.value || recipient !== email.value.trim()) return
    codeCountdown.value = 60
    codeTimer = setInterval(() => {
      if (--codeCountdown.value <= 0) clearInterval(codeTimer)
    }, 1000)
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : t('auth.operationFailed')
  } finally {
    codeSending.value = false
  }
}

const accepted = ref(false)
async function register() {
  if (!accepted.value) return
  const address = serverAddress.value
  if (busy.value || codeSending.value || !canRegister.value) return
  const fields = { username: username.value.trim(), email: email.value.trim(), password: password.value, confirmPassword: confirmPassword.value }
  const validation = getRegistrationValidationError(fields)
  if (validation) {
    error.value = t('auth.' + validation)
    return
  }
  busy.value = true
  error.value = ''
  try {
    await desktopRemoteAccount.register({
      server: address,
      username: fields.username, email: fields.email, password: fields.password,
      ...(verificationRequired.value ? { verificationCode: verificationCode.value } : {}),
    })
    showRegistration(false)
    email.value = ''
    username.value = fields.username.toLowerCase()
    registrationNotice.value = true
  } catch (reason) {
    error.value = reason instanceof DesktopBridgeError && reason.code === 'registration_conflict'
      ? t('auth.registrationConflict')
      : reason instanceof Error ? reason.message : t('auth.operationFailed')
  } finally {
    busy.value = false
  }
}

async function perform(action: () => Promise<RemoteAccountState>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await action()
    if (disposed) return
    applyAccount(result)
    window.dispatchEvent(new Event('gugu-chat-models-changed'))
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : t('pageUi.remoteOperationFailed')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  if (available) {
    const cached = desktopRemoteAccount.cachedStatus()
    if (cached) applyAccount(cached)
    void perform(desktopRemoteAccount.status)
    window.addEventListener('focus', refreshProfile)
    document.addEventListener('visibilitychange', refreshProfile)
  }
})
onUnmounted(() => {
  disposed = true
  clearInterval(codeTimer)
  window.removeEventListener('focus', refreshProfile)
  document.removeEventListener('visibilitychange', refreshProfile)
})
const loadCreditBalances = () => callDesktopBridge(bridge => bridge.remoteCreditBalances())
</script>

<template>
  <ProfileMembershipCredits v-if="available && !props.inDialog && account?.state === 'connected' && account.provider === 'managed'"
    :key="account.origin + account.user.id" :load="loadCreditBalances" />
  <section v-if="available" class="pm-section account-panel" :class="{ 'account-panel--dialog': props.inDialog }" :aria-label="t('desktopSettings.login')">
    <h3 v-if="!props.inDialog" class="pm-section-label">{{ t(registering ? 'auth.register' : account?.state === 'connected' ? 'sharedUi.info' : 'desktopSettings.login') }}</h3>
    <p v-if="error" class="account-error" role="alert">{{ error }}</p>
    <p v-if="!account && busy" role="status">{{ $t('pageUi.checkingRemote') }}</p>
    <ActionButton v-else-if="!account" fit variant="secondary" @click="perform(desktopRemoteAccount.status)">{{ $t('pageUi.retry') }}</ActionButton>
    <template v-else-if="account.state === 'connected' || account.state === 'offline'">
      <div v-if="account.state === 'offline'" class="account-summary">
        <strong>{{ $t('pageUi.remoteVerifyFailed') }}</strong>
        <span>{{ account.origin }}</span>
      </div>
      <form v-else-if="account.state === 'connected'" class="remote-profile" @submit.prevent="saveProfile">
        <div class="pm-field">
          <label class="pm-field-name" for="desktop-profile-display-name">{{ t('sharedUi.nickname') }}</label>
          <input id="desktop-profile-display-name" v-model="displayName" class="form-input" autocomplete="nickname" :placeholder="account.user.username" maxlength="100" :disabled="busy" @input="profileSaved = false" />
        </div>
        <div class="pm-field"><span class="pm-field-name">{{ t('sharedUi.username') }}</span><div class="pm-static">{{ account.user.username }}</div></div>
        <div class="pm-field"><span class="pm-field-name">{{ t('sharedUi.email') }}</span><div class="pm-static">{{ account.user.email }}</div></div>
        <div class="pm-field"><span class="pm-field-name">{{ t('sharedUi.uid') }}</span><div class="pm-static pm-uid">{{ account.user.id }}</div></div>
        <div class="pm-field"><span class="pm-field-name">{{ t('sharedUi.joinedAt') }}</span><div class="pm-static">{{ account.user.createdAt ?? '—' }}</div></div>
        <div v-if="account.provider !== 'managed'" class="pm-field">
          <span class="pm-field-name">{{ t('pageUi.serverAddress') }}</span>
          <div class="pm-static">{{ account.origin }}</div>
        </div>
        <div class="pm-footer">
          <span v-if="profileSaved" role="status">{{ t('sharedUi.saveSuccess') }}</span>
          <button class="pm-save-btn" type="submit" :disabled="busy || displayName === (account.user.displayName ?? '')">{{ t('sharedUi.save') }}</button>
        </div>
      </form>
      <div v-if="account.state === 'offline'" class="account-actions">
        <ActionButton fit :disabled="busy" @click="perform(desktopRemoteAccount.status)">{{ $t('pageUi.reconnect') }}</ActionButton>
      </div>
    </template>
    <form v-else class="account-login" @submit.prevent="registering ? register() : login()">
      <p v-if="registrationNotice" role="status">{{ t('auth.registrationReady') }}</p>
      <p v-else-if="account.state === 'expired' && !registering" role="status">{{ t('pageUi.remoteExpired') }}</p>
      <fieldset v-if="!registering" class="account-server-choice" :disabled="busy">
        <legend class="pm-field-name">
          <span class="account-address-heading">
            <span>{{ t('desktopSettings.loginServer') }}</span>
            <span v-if="discoveryMessage" class="account-discovery" :role="discovering ? 'status' : 'alert'" :title="discoveryMessage">
              {{ discoveryMessage }}
            </span>
          </span>
        </legend>
        <div class="account-server-buttons">
          <ActionButton v-for="option in serverOptions" :key="option.key" fit
            :variant="selection === option.key ? 'primary' : 'secondary'" :aria-pressed="selection === option.key"
            @click="selection = option.key; registrationNotice = false">
            {{ t(option.label) }}
          </ActionButton>
        </div>
      </fieldset>
      <div v-if="selection === 'custom'" class="account-login-field">
        <div class="pm-field-name account-address-heading">
          <span>{{ t('pageUi.serverAddress') }}</span>
          <span v-if="registering && discoveryMessage" class="account-discovery" :role="discovering ? 'status' : 'alert'" :title="discoveryMessage">{{ discoveryMessage }}</span>
        </div>
        <input v-model="server" class="form-input" type="text" inputmode="url" placeholder="https://gugu.example.com" maxlength="2048" required :disabled="busy" :aria-label="t('pageUi.serverAddress')" />
        <MacPrivacyPermissionGuide
          v-if="localNetworkBlocked"
          :description="t('auth.localNetworkDragHint')"
          :action-label="t('auth.openLocalNetworkSettings')"
          @drag-start="startAppBundleDrag"
          @open-settings="openLocalNetworkSettings"
        />
      </div>
      <div class="account-login-field">
        <span class="pm-field-name">{{ usernameLabel }}</span>
        <input v-model="username" class="form-input" autocomplete="username" :maxlength="registering ? 32 : 256"
          :pattern="registering ? '[A-Za-z0-9_]{3,32}' : undefined"
          :placeholder="registering ? t('auth.registrationUsernameRule') : undefined"
          required :disabled="busy" :aria-label="usernameLabel" />
      </div>
      <div v-if="registering" class="account-login-field">
        <span class="pm-field-name">{{ t('auth.email') }}</span>
        <input v-model="email" class="form-input" type="email" autocomplete="email" maxlength="254" required :disabled="busy" :aria-label="t('auth.email')" />
      </div>
      <div v-if="registering && verificationRequired" class="account-login-field">
        <span class="pm-field-name">{{ t('auth.emailVerificationCode') }}</span>
        <div class="account-code-row">
          <input v-model="verificationCode" class="form-input" inputmode="numeric" autocomplete="one-time-code"
            maxlength="6" pattern="[0-9]{6}" required :disabled="busy" :aria-label="t('auth.emailVerificationCode')" />
          <ActionButton fit variant="secondary" :disabled="busy || codeSending || codeCountdown > 0" @click="sendCode">
            {{ codeCountdown ? t('auth.emailCodeResend', { seconds: codeCountdown }) : t('auth.sendEmailCode') }}
          </ActionButton>
        </div>
      </div>
      <div class="account-login-field">
        <span class="pm-field-name">{{ t('auth.password') }}</span>
        <input v-model="password" class="form-input" type="password" :autocomplete="registering ? 'new-password' : 'current-password'"
          :minlength="registering ? 8 : undefined" :maxlength="registering ? 128 : 4096"
          :placeholder="registering ? t('auth.passwordRule') : undefined" required :disabled="busy" :aria-label="t('auth.password')" />
      </div>
      <div v-if="registering" class="account-login-field">
        <span class="pm-field-name">{{ t('auth.confirmPassword') }}</span>
        <input v-model="confirmPassword" class="form-input" type="password" autocomplete="new-password" maxlength="128" required :disabled="busy" :aria-label="t('auth.confirmPassword')" />
      </div>
      <Checkbox v-if="registering" v-model="accepted" :disabled="busy" class="desktop-agreement">
        <LegalLinks desktop inline />
      </Checkbox>
      <div :class="props.inDialog ? 'app-card-actions' : 'account-actions'">
        <label v-if="!registering" class="account-remember">
          <input v-model="rememberPassword" type="checkbox" :disabled="busy" />
          {{ t('auth.rememberPassword') }}
        </label>
        <div class="account-auth-buttons">
          <ActionButton v-if="registering" fit variant="secondary" :disabled="busy" @click="showRegistration(false)">
            {{ t('auth.backToLogin') }}
          </ActionButton>
          <ActionButton v-else fit variant="secondary" :disabled="busy || discovering || !canRegister" @click="showRegistration(true)">
            {{ t('auth.register') }}
          </ActionButton>
          <ActionButton class="account-submit" :class="{ 'account-submit--login': !registering }" fit type="submit" :disabled="busy || discovering || !capabilities || (registering && (!canRegister || !accepted))">
            <i v-if="!registering && !busy" class="ri-login-circle-line account-submit-icon" aria-hidden="true" />
            <span>{{ t(registering ? (busy ? 'auth.registering' : 'auth.register') : (busy ? 'auth.loggingIn' : 'auth.login')) }}</span>
          </ActionButton>
        </div>
      </div>
    </form>
  </section>
</template>

<style scoped>
.desktop-agreement { font-size: 13px; color: var(--text-secondary); }
.account-remember { display: inline-flex; align-items: center; gap: var(--space-xs); margin-inline-end: auto; font-size: var(--font-size-sm); }
.account-panel--dialog { padding: 0; border: 0; }
.account-server-choice { min-width: 0; border: 0; padding: 0; margin: 0; }
.account-server-choice legend { width: 100%; margin-bottom: var(--space-xs); }
.account-server-buttons { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-sm); }
.account-server-buttons :deep(.app-action-button) { width: 100%; }
.account-auth-buttons {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: var(--space-sm);
  max-width: 100%;
}
.account-submit--login :deep(.app-action-button-content) {
  display: grid;
  grid-template-columns: 1em auto 1em;
}
.account-submit--login .account-submit-icon { grid-column: 1; grid-row: 1; }
.account-submit--login span { grid-column: 2; grid-row: 1; }
.account-login { display: flex; flex-direction: column; gap: var(--space-md); }
.account-login-field { display: grid; gap: var(--space-xs); min-width: 0; }
.account-login-field :deep(input) { width: 100%; min-width: 0; }
.account-code-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--space-sm); align-items: center; }
.account-panel p, .account-summary span { color: var(--text-secondary); font-size: 13px; }
.account-panel .account-error {
  margin: 0 0 var(--space-md);
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-xs);
  background: var(--status-danger-bg);
  color: var(--status-danger);
}
.account-address-heading { display: flex; justify-content: space-between; gap: var(--space-sm); }
.account-address-heading > :first-child { flex: none; }
.account-discovery {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: normal;
  color: var(--text-secondary);
}
.account-discovery[role='alert'] { color: var(--status-danger); }
.account-discovery-link {
  margin-inline-start: var(--space-xs);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--action-primary);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.account-discovery-link:hover { opacity: 0.85; }
.account-summary { display: grid; gap: var(--space-md); min-width: 0; }
.account-summary span { overflow-wrap: anywhere; }
.account-actions { display: flex; gap: var(--space-sm); margin-top: var(--space-md); flex-wrap: wrap; }
</style>
