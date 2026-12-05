<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Byok from './Byok.vue'
import ProjectSync from './ProjectSync.vue'
import { desktopRemoteAccount, hasRemoteAccountBridge, hasRemoteByokBridge } from '@desktop/bridge/bridge'
import type { RemoteAccountState } from '@gugu/auth/contracts'

const props = defineProps<{ inDialog?: boolean }>()
const emit = defineEmits<{ signedIn: [account: RemoteAccountState] }>()
const available = hasRemoteAccountBridge()
const { t } = useI18n()
const byokAvailable = hasRemoteByokBridge()
const account = ref<RemoteAccountState | null>(null)
const busy = ref(false)
const error = ref('')
const server = ref('')
const provider = ref<'official-saas' | 'self-hosted'>('official-saas')
const cloudOrigin = import.meta.env.VITE_GUGU_CLOUD_ORIGIN?.trim() ?? ''
const username = ref('')
const password = ref('')
const displayName = ref('')
const profileSaved = ref(false)

function applyAccount(next: RemoteAccountState) {
  const previous = account.value
  if (next.state === 'connected' && previous?.state === 'connected' && next.user.id === previous.user.id && next.origin === previous.origin) {
    if (displayName.value === (previous.user.displayName ?? '')) displayName.value = next.user.displayName ?? ''
    account.value = { ...previous, ...next }
  } else {
    account.value = next
    displayName.value = next.state === 'connected' ? next.user.displayName ?? '' : ''
    profileSaved.value = false
  }
}

function refreshProfile() {
  const current = account.value
  if (busy.value || document.visibilityState !== 'visible' || current?.state !== 'connected' || current.provider !== 'official-saas') return
  void perform(async () => {
    const result = await desktopRemoteAccount.profile({ action: 'refresh-profile', origin: current.origin, accountId: current.user.id })
    return result.state === 'offline' ? current : result
  })
}

function saveProfile() {
  const current = account.value
  if (current?.state !== 'connected' || current.provider !== 'official-saas') return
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
  const address = (provider.value === 'official-saas' && cloudOrigin ? cloudOrigin : server.value).trim()
  if (busy.value || !address || !username.value.trim() || !password.value) return
  const input = {
    provider: provider.value,
    server: !address.includes('://') ? 'https://' + address : address,
    username: username.value.trim(), password: password.value,
  }
  password.value = ''
  await perform(async () => {
    const result = await desktopRemoteAccount.login(input)
    if (result.state === 'connected') emit('signedIn', result)
    return result
  })
}

function enableSync() {
  const current = account.value
  if (current?.state !== 'connected') return
  const target = { origin: current.origin, accountId: current.user.id }
  return perform(() => desktopRemoteAccount.projectSync({ ...target, action: 'enable-all' }))
}

async function perform(action: () => Promise<RemoteAccountState>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await action()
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
    void perform(desktopRemoteAccount.status)
    window.addEventListener('focus', refreshProfile)
    document.addEventListener('visibilitychange', refreshProfile)
  }
})
onUnmounted(() => {
  window.removeEventListener('focus', refreshProfile)
  document.removeEventListener('visibilitychange', refreshProfile)
})
</script>

<template>
  <section v-if="available" class="pm-section account-panel" :aria-label="t('desktopSettings.login')">
    <h3 v-if="!props.inDialog" class="pm-section-label">{{ t(account?.state === 'connected' && account.provider === 'official-saas' ? 'sharedUi.info' : 'desktopSettings.login') }}</h3>
    <p v-if="error" class="account-error" role="alert">{{ error }}</p>
    <p v-if="!account && busy" role="status">{{ $t('pageUi.checkingRemote') }}</p>
    <ActionButton v-else-if="!account" fit variant="secondary" @click="perform(desktopRemoteAccount.status)">{{ $t('pageUi.retry') }}</ActionButton>
    <template v-else-if="account.state === 'connected' || account.state === 'offline'">
      <div v-if="account.state !== 'connected' || account.provider !== 'official-saas'" class="account-summary">
        <strong v-if="account.state === 'connected'">{{ account.user.displayName || account.user.username }}</strong>
        <strong v-else>{{ $t('pageUi.remoteVerifyFailed') }}</strong>
        <span>{{ account.origin }}</span>
      </div>
      <form v-if="account.state === 'connected' && account.provider === 'official-saas'" class="remote-profile" @submit.prevent="saveProfile">
        <div class="pm-field">
          <label class="pm-field-name" for="desktop-saas-display-name">{{ t('sharedUi.nickname') }}</label>
          <input id="desktop-saas-display-name" v-model="displayName" class="form-input" autocomplete="nickname" maxlength="100" :disabled="busy" @input="profileSaved = false" />
        </div>
        <div class="pm-field"><span class="pm-field-name">{{ t('sharedUi.username') }}</span><div class="pm-static">{{ account.user.username }}</div></div>
        <div class="pm-field"><span class="pm-field-name">{{ t('sharedUi.email') }}</span><div class="pm-static">{{ account.user.email }}</div></div>
        <div class="pm-field"><span class="pm-field-name">{{ t('sharedUi.uid') }}</span><div class="pm-static pm-uid">{{ account.user.id }}</div></div>
        <div class="pm-field"><span class="pm-field-name">{{ t('sharedUi.joinedAt') }}</span><div class="pm-static">{{ account.user.createdAt ?? '—' }}</div></div>
        <div class="pm-footer">
          <span v-if="profileSaved" role="status">{{ t('sharedUi.saveSuccess') }}</span>
          <button class="pm-save-btn" type="submit" :disabled="busy || displayName === (account.user.displayName ?? '')">{{ t('sharedUi.save') }}</button>
        </div>
      </form>
      <div class="account-actions">
        <ActionButton v-if="account.state === 'offline'" fit :disabled="busy" @click="perform(desktopRemoteAccount.status)">{{ $t('pageUi.reconnect') }}</ActionButton>
      </div>
      <ProjectSync
        v-if="account.state === 'connected' && account.projectSync"
        :sync="account.projectSync" :busy="busy" :task-notices-enabled="account.taskNoticesEnabled" :projects-only="account.enterpriseProjects && !account.enterpriseWorkspace" :without-task-notices="account.enterpriseProjects && !account.enterpriseTaskNotices"
        @enable="enableSync()"
        @refresh="perform(desktopRemoteAccount.status)"
      />
      <section v-else-if="account.state === 'connected' && account.provider === 'official-saas'">
        <h4>{{ $t('pageUi.cloudProjects') }}</h4>
        <ActionButton fit variant="secondary" :disabled="busy" @click="perform(desktopRemoteAccount.status)">{{ $t('pageUi.refreshCloud') }}</ActionButton>
        <p v-if="account.projectsUnavailable" role="status">{{ $t('pageUi.cloudReadFailed') }}</p>
        <p v-else-if="!account.projects?.length">{{ $t('pageUi.noCloudProjects') }}</p>
        <ul v-else>
          <li v-for="project in account.projects" :key="project.id">
            <strong>{{ project.name }}</strong>
            <p v-if="project.summary">{{ project.summary }}</p>
          </li>
        </ul>
      </section>
      <Byok v-if="account.state === 'connected' && account.provider !== 'official-saas' && byokAvailable && !busy" :key="account.origin + account.user.id" :origin="account.origin" :account-id="account.user.id" />
    </template>
    <form v-else class="account-login" @submit.prevent="login">
      <p v-if="account.state === 'expired'" role="status">{{ $t('pageUi.remoteExpired') }}</p>
      <fieldset class="account-server-choice" :disabled="busy">
        <legend class="pm-field-name">{{ t('desktopSettings.loginServer') }}</legend>
        <label><input v-model="provider" type="radio" value="official-saas"> {{ t('pageUi.cloudServerOption') }}</label>
        <label><input v-model="provider" type="radio" value="self-hosted"> {{ t('pageUi.enterpriseServerOption') }}</label>
      </fieldset>
      <div v-if="provider === 'self-hosted' || !cloudOrigin" class="account-login-field">
        <span class="pm-field-name">{{ $t('pageUi.serverAddress') }}</span>
        <input v-model="server" class="form-input" type="text" inputmode="url" placeholder="https://gugu.example.com" maxlength="2048" required :disabled="busy" :aria-label="t('pageUi.serverAddress')" />
      </div>
      <div class="account-login-field">
        <span class="pm-field-name">{{ t('auth.usernameOrEmail') }}</span>
        <input v-model="username" class="form-input" autocomplete="username" maxlength="256" required :disabled="busy" :aria-label="t('auth.usernameOrEmail')" />
      </div>
      <div class="account-login-field">
        <span class="pm-field-name">{{ t('auth.password') }}</span>
        <input v-model="password" class="form-input" type="password" autocomplete="current-password" maxlength="4096" required :disabled="busy" :aria-label="t('auth.password')" />
      </div>
      <ActionButton fit type="submit" :disabled="busy">{{ busy ? t('auth.loggingIn') : t('auth.login') }}</ActionButton>
    </form>
  </section>
</template>

<style scoped>
.account-server-choice { display: flex; flex-wrap: wrap; gap: var(--space-sm); border: 0; padding: 0; margin: 0; }
.account-server-choice legend { margin-bottom: var(--space-xs); }
.account-login { display: grid; justify-items: start; gap: var(--space-sm); }
.account-login-field { display: grid; gap: var(--space-xs); width: min(100%, 360px); min-width: 0; }
.account-panel p, .account-summary span { color: var(--text-secondary); font-size: 13px; }
.account-panel .account-error { color: var(--danger, var(--text-primary)); margin-block: 0 14px; }
.account-summary { display: grid; gap: var(--space-md); min-width: 0; }
.account-summary span { overflow-wrap: anywhere; }
.account-actions { display: flex; gap: var(--space-sm); margin-top: var(--space-md); flex-wrap: wrap; }
</style>
