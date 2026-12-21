<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RemoteAccountState } from '@gugu/auth/contracts'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import { desktopRemoteAccount, hasRemoteAccountBridge } from '@desktop/bridge/bridge'
import DesktopTrackSettings from './DesktopTrackSettings.vue'
import ProjectSync from './ProjectSync.vue'

const { t } = useI18n()
const available = hasRemoteAccountBridge()
const account = ref<RemoteAccountState>(desktopRemoteAccount.cachedStatus())
const busy = ref(false)
const error = ref('')

async function load(action?: 'enable-all' | 'disable-all' | { memory: boolean }) {
  if (!available || busy.value) return
  const current = account.value
  busy.value = true
  error.value = ''
  try {
    if (action && current?.state === 'connected') {
      const target = { origin: current.origin, accountId: current.user.id }
      const result = typeof action === 'string'
        ? await desktopRemoteAccount.projectSync({ ...target, action })
        : await desktopRemoteAccount.memorySync({ ...target, action: 'set-memory-sync', enabled: action.memory })
      account.value = typeof action !== 'string' && result.state === 'connected'
        ? { ...current, ...result } : result
    } else {
      let confirmed = false
      if (current?.state !== 'connected' || !current.projectSync) {
        void desktopRemoteAccount.cachedSyncStatus().then(cached => {
          if (!confirmed && cached.state === 'connected' && cached.projectSync) account.value = cached
        }).catch(() => { /* 由远程检查返回当前状态。 */ })
      }
      try { account.value = await desktopRemoteAccount.status() }
      finally { confirmed = true }
    }
  } catch {
    error.value = t('pageUi.remoteOperationFailed')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  const fresh = desktopRemoteAccount.recentSyncStatus()
  if (fresh) account.value = fresh
  else void load()
})
</script>

<template>
  <template v-if="available && account?.state === 'connected' && account.provider === 'managed'">
    <DesktopTrackSettings />
    <div class="pm-sep" aria-hidden="true"></div>
  </template>
  <section v-if="available" class="pm-section sync-settings">
    <p v-if="error" class="pm-field-hint" role="alert">{{ error }}</p>
    <ProjectSync
      v-if="account?.state === 'connected' && (account.projectSync || account.memorySyncEnabled !== undefined)"
      :sync="account.projectSync" :busy="busy"
      :projects-only="account.enterpriseProjects && !account.enterpriseWorkspace"
      @toggle="enabled => load(enabled ? 'enable-all' : 'disable-all')" @refresh="load()"
    >
      <div v-if="account.memorySyncEnabled !== undefined" :class="{ 'memory-sync': account.projectSync }">
        <div class="pm-field-row">
          <div class="pm-field-desc">
            <span class="pm-field-name">{{ $t('pageUi.memorySync') }}</span>
            <span class="pm-field-hint">{{ $t('pageUi.memorySyncHint') }}</span>
          </div>
          <ToggleSwitch :model-value="account.memorySyncEnabled" :disabled="busy" :aria-label="$t('pageUi.memorySync')"
            @update:model-value="value => load({ memory: value })" />
        </div>
      </div>
    </ProjectSync>
    <template v-else>
      <h3 class="pm-section-label">{{ $t('pageUi.projectSyncHeading') }}</h3>
      <p v-if="busy" class="pm-field-hint" role="status">{{ $t('pageUi.checkingRemote') }}</p>
      <template v-else-if="account?.state === 'connected' && account.provider === 'managed'">
        <p class="pm-field-hint">{{ $t(account.projectsUnavailable ? 'pageUi.cloudReadFailed' : account.projects?.length ? 'pageUi.cloudProjects' : 'pageUi.noCloudProjects') }}</p>
        <ul v-if="account.projects?.length">
          <li v-for="project in account.projects" :key="project.id">
            <strong>{{ project.name }}</strong>
            <p v-if="project.summary" class="pm-field-hint">{{ project.summary }}</p>
          </li>
        </ul>
        <ActionButton fit variant="secondary" @click="load()">{{ $t('pageUi.refreshCloud') }}</ActionButton>
      </template>
      <ActionButton v-else-if="error || account?.state === 'offline'" fit variant="secondary" @click="load()">{{ $t('pageUi.retry') }}</ActionButton>
      <p v-else-if="account?.state === 'signed-out' || account?.state === 'expired'" class="pm-field-hint">{{ $t('pageUi.syncSignIn') }}</p>
    </template>
  </section>
</template>

<style scoped>
.sync-settings { min-width: 0; }
.memory-sync { margin-block: var(--space-sm); padding-inline-start: var(--space-md); border-inline-start: 2px solid var(--content-divider); }
</style>
