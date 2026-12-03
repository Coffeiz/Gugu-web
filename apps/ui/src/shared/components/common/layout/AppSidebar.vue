<template>
  <aside class="sidebar">
    <Brand />

    <nav class="nav">
      <div class="nav-divider"></div>
      <div class="nav-section">
        <span class="nav-label">{{ t('navigation.workspace') }}</span>
        <NavItem to="/projects" icon="navigation.projects">{{ t('navigation.projects') }}<template #badge>{{ projectStore.activeCount }}</template></NavItem>
        <NavItem to="/calendar" icon="navigation.calendar">{{ t('navigation.calendar') }}</NavItem>
        <NavItem to="/notes" icon="canvas.note">{{ t('mind.notes') }}</NavItem>
        <NavItem to="/canvases" icon="canvas.graph">{{ t('mind.canvases') }}</NavItem>
        <NavItem to="/schedules" icon="admin.alarm">{{ t('navigation.schedules') }}</NavItem>
      </div>

      <div class="nav-divider"></div>
      <div class="nav-section">
        <span class="nav-label">{{ t('navigation.resources') }}</span>
        <NavItem to="/files" icon="file.folder">{{ t('navigation.files') }}</NavItem>
        <NavItem to="/skills" icon="resource.skill">{{ t('navigation.skills') }}</NavItem>
        <NavItem v-if="mcpVisible" to="/mcp" icon="resource.mcp">{{ t('navigation.mcp') }}</NavItem>
        <NavItem v-if="terminalVisible" to="/terminals" icon="admin.terminal">{{ t('navigation.terminals') }}</NavItem>
      </div>

      <div class="nav-divider"></div>
      <div class="nav-section">
        <span class="nav-label">{{ t('navigation.collaboration') }}</span>
        <NavItem to="/mail" icon="admin.mail">{{ t('navigation.mail') }}<template v-if="unreadTotal" #badge>{{ unreadTotal }}</template></NavItem>
        <NavItem to="/contacts" icon="communication.customer">{{ t('navigation.customers') }}</NavItem>
        <div class="nav-item soon-item"><Icon name="communication.team" class="nav-icon" size="sm" /><span class="nav-label-text">{{ t('navigation.team') }}</span><span class="soon-badge">{{ t('common.states.comingSoon') }}</span></div>
      </div>

      <div class="nav-divider"></div>
      <div class="nav-section">
        <span class="nav-label">{{ t('navigation.notifications') }}</span>
        <NavItem to="/notifications" icon="admin.bell">{{ t('navigation.notifications') }}<template v-if="uiStore.notifCount" #badge>{{ uiStore.notifCount }}</template></NavItem>
      </div>
    </nav>

    <div ref="userCardRef" class="user-card" :class="{ open: settingsOpen }" @click.stop="toggleSettings">
      <div class="avatar" :class="{ 'avatar--fallback': !authStore.user?.avatarUrl }">
        <img v-if="authStore.user?.avatarUrl" :src="authStore.user.avatarUrl" class="avatar-img" />
        <template v-else>{{ userInitial }}</template>
      </div>
      <div class="user-info"><div class="user-name">{{ userLabel }}</div></div>
      <div class="theme-mode-quick" role="group" :aria-label="t('layout.themeMode')" @click.stop>
        <button
          :title="themeModeTitle"
          :aria-label="t('layout.switchTheme')"
          :aria-pressed="true"
          @click="cycleTheme"
        ><Icon v-if="preference === 'system'" name="theme.system" size="sm" tone="inherit" /><Icon v-else-if="resolved === 'light'" name="theme.light" size="sm" tone="inherit" /><Icon v-else name="theme.dark" size="sm" tone="inherit" /></button>
      </div>

    </div>
  </aside>

  <FeedbackModal :show="feedbackOpen" @close="feedbackOpen = false" />
  <SupportModal :show="supportModalOpen" @close="supportModalOpen = false" />

  <Teleport to="body">
    <Transition name="popup">
      <div v-if="settingsOpen" class="settings-popup" :style="settingsStyle" @click.stop>
        <button v-if="supportAvailable" class="settings-menu-item" @click="supportModalOpen = true; settingsOpen = false"><Icon name="user.gugu" size="sm" tone="inherit" />{{ t('layout.support') }}</button>
        <div class="settings-menu-sep"></div>
        <button class="settings-menu-item" @click="feedbackOpen = true; settingsOpen = false"><Icon name="status.info" size="sm" tone="inherit" />{{ t('layout.submitFeedback') }}</button>
        <div class="settings-menu-sep"></div>
        <button class="settings-menu-item" @click="uiStore.openProfile = true; settingsOpen = false"><Icon name="user.default" size="sm" tone="inherit" />{{ t('layout.profile') }}</button>
        <div class="settings-menu-sep"></div>
        <button class="settings-menu-item danger" @click="handleLogout"><Icon name="user.sign-out" size="sm" tone="inherit" />{{ t('layout.logout') }}</button>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { useMailInboxStatus } from '@/views/Mail/useMailInboxStatus'
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useProjectStore } from '@/stores/projects'
import { useUiStore } from '@/stores/ui'
import { useAuthStore } from '@/stores/auth'
import { useTheme } from '@/composables/core/useTheme'
import { useLiveStore } from '@/stores/live'
import NavItem from './NavItem.vue'
import Icon from '@/components/common/icons/Icon.vue'
import FeedbackModal from '@/components/common/feedback/FeedbackModal.vue'
import SupportModal from '@/components/common/feedback/SupportModal.vue'
import Brand from './Brand.vue'
import { canAccessTerminals, mcpApi, workspacesApi } from '@/services/api'
import { RESOURCE_REFRESH_EVENTS } from '@/services/resourceRefreshEvents'
import { SUPPORT_ALIPAY_QR_URL, SUPPORT_KOFI_URL, SUPPORT_WECHAT_QR_URL } from '@/config/support'
import { useI18n } from 'vue-i18n'
import { showAppError } from '@/composables/core/useAppToast'

const router = useRouter()
const route = useRoute()
const projectStore = useProjectStore()
const uiStore = useUiStore()
const authStore = useAuthStore()
const { preference, resolved, setTheme } = useTheme()
const liveStore = useLiveStore()
const { t } = useI18n()
const { unreadTotal } = useMailInboxStatus()

const userLabel = computed(() => authStore.user?.displayName || authStore.user?.username || t('layout.unknownUser'))
const userInitial = computed(() => (userLabel.value[0] ?? '?').toUpperCase())
const currentModeLabel = computed(() => resolved.value === 'dark' ? t('layout.dark') : t('layout.light'))
const themeModeTitle = computed(() => preference.value === 'system'
  ? t('layout.currentDisplay', { mode: `${currentModeLabel.value}${t('layout.followSystem')}` })
  : `${t('layout.currentDisplay', { mode: currentModeLabel.value })}${t('layout.clickToSwitch')}`)
const feedbackOpen = ref(false)
const terminalVisible = ref(false)
const mcpVisible = ref(false)
const supportModalOpen = ref(false)
const supportAvailable = computed(() => Boolean(SUPPORT_KOFI_URL || SUPPORT_ALIPAY_QR_URL || SUPPORT_WECHAT_QR_URL))

async function refreshMcpVisibility() {
  try {
    const status = await mcpApi.status()
    mcpVisible.value = status.enabled
    if (!status.enabled && router.currentRoute.value.name === 'SkillsMcp') {
      await router.replace('/skills')
    }
  } catch {
    mcpVisible.value = false
  }
}

function cycleTheme() {
  setTheme(preference.value === 'light' ? 'dark' : preference.value === 'dark' ? 'system' : 'light')
}

// 登出带上当前页 redirect，重新登录后回到退出前的页面（如 /skills/mcp）。
async function handleLogout() {
  if (!await authStore.logout()) {
    showAppError(t('errors.requestFailed'))
    return
  }
  void router.push({ path: '/login', query: { redirect: router.currentRoute.value.fullPath } })
}

async function refreshTerminalVisibility() {
  try {
    const status = await workspacesApi.status()
    terminalVisible.value = canAccessTerminals(status)
    if (!terminalVisible.value && router.currentRoute.value.name === 'Terminals') {
      await router.replace('/projects')
    }
  } catch {
    terminalVisible.value = false
  }
}

const settingsOpen = ref(false)
const userCardRef = ref<HTMLElement | null>(null)
const settingsStyle = ref<Record<string, string>>({})
function updateSettingsPosition() {
  if (!settingsOpen.value) return
  const rect = userCardRef.value?.getBoundingClientRect()
  if (!rect) return
  settingsStyle.value = {
    position: 'fixed',
    left: `${rect.left}px`,
    bottom: `${window.innerHeight - rect.top + 8}px`,
    width: `${rect.width}px`,
    zIndex: '1000',
  }
}

function toggleSettings() {
  settingsOpen.value = !settingsOpen.value
  if (settingsOpen.value) nextTick(updateSettingsPosition)
}

function openNotifications() { void router.push('/notifications') }
function handlePushClick(event: MessageEvent) {
  if (event.data?.type === 'gugu:open-notifications') openNotifications()
}

watch(() => route.query.notifications, value => {
  if (value === 'open') void router.replace('/notifications')
}, { immediate: true })

function closeAll() { settingsOpen.value = false }

onMounted(() => {
  navigator.serviceWorker?.addEventListener('message', handlePushClick)
  document.addEventListener('click', closeAll)
})
watch(() => liveStore.resourceEvent, (event) => {
  if (event?.resource === 'terminals' && event.operation === 'refresh') {
    void refreshTerminalVisibility()
  }
})
onMounted(() => {
  refreshTerminalVisibility()
  window.addEventListener('focus', refreshTerminalVisibility)
  void refreshMcpVisibility()
  window.addEventListener(RESOURCE_REFRESH_EVENTS.mcp, refreshMcpVisibility)
  window.addEventListener('resize', updateSettingsPosition)
  window.addEventListener('scroll', updateSettingsPosition, true)
})
onUnmounted(() => {
  navigator.serviceWorker?.removeEventListener('message', handlePushClick)
  document.removeEventListener('click', closeAll)
  window.removeEventListener('focus', refreshTerminalVisibility)
  window.removeEventListener('resize', updateSettingsPosition)
  window.removeEventListener('scroll', updateSettingsPosition, true)
  window.removeEventListener(RESOURCE_REFRESH_EVENTS.mcp, refreshMcpVisibility)
})
</script>

<style scoped src="./app-sidebar.css"></style>

<style scoped>
.notif-anchor { position:relative; }
.notif-btn { width:100%; display:flex; align-items:center; gap:9px; padding:10px 12px; border-radius:var(--radius-xs); font-size:14px; font-family:var(--font-sans); color:#767980; background:none; border:1px solid transparent; cursor:pointer; text-align:left; transition:all .15s; }
.notif-btn:hover { background:color-mix(in srgb, var(--action-primary) 8%, transparent); color:var(--text-primary); }
.nav-icon { flex-shrink:0; }.nav-label-text { flex:1; }.badge { background:color-mix(in srgb, var(--action-primary) 42%, transparent); color:white; font-size:10px; font-weight:700; padding:1px 6px; border-radius:20px; min-width:18px; text-align:center; }
.avatar-img { width:100%; height:100%; object-fit:cover; border-radius:50%; }
.theme-mode-quick { flex-shrink:0; display:flex; gap:2px; padding:2px; border:1px solid var(--border-subtle); border-radius:var(--radius-xs); background:var(--surface-soft); }
.theme-mode-quick button { width:22px; height:22px; display:grid; place-items:center; border:0; border-radius:var(--radius-compact); color:var(--content-tertiary); background:transparent; cursor:pointer; transition:color var(--motion-hover-control) var(--motion-ease-standard),background-color var(--motion-hover-control) var(--motion-ease-standard),box-shadow var(--motion-hover-control) var(--motion-ease-standard); }
.theme-mode-quick button:hover { color:var(--content-primary); background:var(--surface-soft-hover); }
.theme-mode-quick button.current { color:var(--selection-fg); }
.theme-mode-quick button.active { color:var(--selection-fg); background:var(--surface-raised); box-shadow:none; }
/* settings-popup 保留原来的纯 translateY 淡入淡出；不要交给通用 popup scale cadence。 */
.popup-enter-active,.popup-leave-active { transition:opacity .15s,transform .15s; }.popup-enter-from,.popup-leave-to { opacity:0; transform:translateY(6px); }
.soon-item { width:100%; display:flex; align-items:center; gap:9px; padding:9px 4px 9px 10px; border-radius:var(--radius-xs); font-size:13px; font-family:var(--font-sans); color:rgba(30,32,40,.28); border:1px solid transparent; cursor:default; pointer-events:none; }.soon-badge { width:max-content; min-width:0; box-sizing:border-box; margin-left:auto; margin-right:0; font-size:9px; font-weight:600; letter-spacing:.04em; color:rgba(30,32,40,.22); background:rgba(0,0,0,.06); padding:2px 7px; border-radius:20px; flex-shrink:0; text-align:center; white-space:nowrap; }
</style>

<style>
/* Settings menu is not a generic popup-menu. It keeps its own geometry/paint contract while using
   the shared popup blur and theme-refinements.css only remaps --settings-popup-* values. */
.settings-popup {
  position:fixed; overflow:hidden; box-sizing:border-box;
  background:var(--settings-popup-bg,rgba(255,255,255,.44));
  border:1px solid var(--settings-popup-border,rgba(255,255,255,.72));
  border-radius:var(--radius-sm);
  box-shadow:var(--settings-popup-shadow,inset 0 1px 0 rgba(255,255,255,.95),0 4px 16px rgba(0,0,0,.08));
  backdrop-filter:var(--popup-surface-blur); -webkit-backdrop-filter:var(--popup-surface-blur);
  user-select:none;
}
.settings-popup .settings-menu-item {
  position:relative; z-index:0;
  display:flex; align-items:center; gap:8px; width:100%;
  padding:9px 12px; border:none; background:transparent; border-radius:0;
  font-size:13px; font-family:var(--font-family-ui);
  color:var(--settings-popup-item-fg,#1e2028); cursor:pointer; text-align:left; white-space:nowrap;
}
.settings-popup .settings-menu-item::before {
  content:''; position:absolute; z-index:-1; inset:-3px 0;
  background:var(--settings-popup-hover-bg,rgba(255,255,255,.55));
  opacity:0; pointer-events:auto; transition:opacity .15s ease;
}
.settings-popup .settings-menu-item:hover:not(:disabled) { background:transparent; }
.settings-popup .settings-menu-item:hover:not(:disabled)::before { opacity:1; }
.settings-popup .settings-menu-item.danger { color:var(--settings-popup-danger,#c84a4a); }
.settings-popup .settings-menu-item.danger:hover:not(:disabled) { background:transparent; }
.settings-popup .settings-menu-item.danger::before { background:var(--settings-popup-danger-hover-bg,rgba(200,90,90,.1)); opacity:0; transition:opacity .15s ease; }
.settings-popup .settings-menu-item.danger:hover:not(:disabled)::before { opacity:1; }
.settings-popup .settings-menu-sep { height:1px; background:var(--settings-popup-divider,rgba(0,0,0,.06)); margin:3px 0; pointer-events:none; }

</style>
