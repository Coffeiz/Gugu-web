<template>
  <div class="admin-layout">
    <aside class="admin-sidebar">
      <!-- 品牌 -->
      <Brand variant="admin" :subtitle="t('adminExtraUi.adminLogin')" />

      <div class="sidebar-rule" />

      <!-- 导航 -->
      <nav class="sidebar-nav">
        <div class="nav-group-label">{{ t('admin.configGroup') }}</div>
        <div class="nav-item" :class="{ active: isActive('/config') }" role="link" tabindex="0" @click="go('/config')">
          <Icon name="admin.settings" size="sm" />
          {{ t('admin.systemConfig') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/agent') }" role="link" tabindex="0" @click="go('/agent')">
          <Icon name="admin.robot2" size="sm" />
          {{ t('admin.agentConfig') }}
        </div>
        <div class="nav-item nav-sub" :class="{ active: isActive('/agent-behavior') }" role="link" tabindex="0" @click="go('/agent-behavior')"><Icon name="admin.sliders" size="sm" />{{ t('admin.agentCapability') }}</div>
        <div class="nav-item nav-sub" :class="{ active: isActive('/agent-memory') }" role="link" tabindex="0" @click="go('/agent-memory')"><Icon name="admin.brain" size="sm" />{{ t('admin.agentMemory') }}</div>
        <div class="nav-item nav-sub" :class="{ active: isActive('/agent-usage') }" role="link" tabindex="0" @click="go('/agent-usage')"><Icon name="admin.analytics" size="sm" />{{ t('admin.agentUsage') }}</div>

        <div class="sidebar-rule" style="margin:14px 4px" />
        <div class="nav-group-label">{{ t('admin.dataGroup') }}</div>
        <div class="nav-item" :class="{ active: isActive('/analytics') }" role="link" tabindex="0" @click="go('/analytics')">
          <Icon name="admin.analytics" size="sm" />
          {{ t('admin.analytics') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/analytics-usage') }" role="link" tabindex="0" @click="go('/analytics-usage')">
          <Icon name="admin.bar-chart" size="sm" />
          {{ t('admin.usage') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/perception') }" role="link" tabindex="0" @click="go('/perception')">
          <Icon name="admin.brain" size="sm" />
          {{ t('admin.perception') }}
        </div>

        <div class="sidebar-rule" style="margin:14px 4px" />
        <div class="nav-group-label">{{ t('admin.managementGroup') }}</div>
        <div class="nav-item" :class="{ active: isActive('/feedback') }" role="link" tabindex="0" @click="go('/feedback')">
          <Icon name="admin.flag" size="sm" />
          {{ t('admin.feedback') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/users') }" role="link" tabindex="0" @click="go('/users')">
          <Icon name="communication.team" size="sm" />
          {{ t('admin.userManagement') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/quota') }" role="link" tabindex="0" @click="go('/quota')">
          <Icon name="admin.stack" size="sm" />
          {{ t('admin.quota') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/sandbox') }" role="link" tabindex="0" @click="go('/sandbox')">
          <Icon name="admin.computer" size="sm" />
          {{ t('admin.sandbox') }}
        </div>

        <div class="sidebar-rule" style="margin:14px 4px" />
        <div class="nav-group-label">{{ t('admin.opsGroup') }}</div>
        <div class="nav-item" :class="{ active: isActive('/services') }" role="link" tabindex="0" @click="go('/services')">
          <Icon name="admin.pulse" size="sm" />
          {{ t('admin.services') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/updates') }" role="link" tabindex="0" @click="go('/updates')">
          <Icon name="admin.stack" size="sm" />
          {{ t('admin.updates') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/ops') }" role="link" tabindex="0" @click="go('/ops')">
          <Icon name="admin.gauge" size="sm" />
          {{ t('admin.ops') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/storage-monitor') }" role="link" tabindex="0" @click="go('/storage-monitor')">
          <Icon name="admin.analytics" size="sm" />
          {{ t('admin.storageMonitor') }}
        </div>

        <div class="sidebar-rule" style="margin:14px 4px" />
        <div class="nav-group-label">{{ t('admin.operationGroup') }}</div>
        <div class="nav-item" :class="{ active: isActive('/notifications') }" role="link" tabindex="0" @click="go('/notifications')">
          <Icon name="admin.bell" size="sm" />
          {{ t('admin.publishNotifications') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/email') }" role="link" tabindex="0" @click="go('/email')">
          <Icon name="admin.mail" size="sm" />
          {{ t('adminEmailUi.title') }}
        </div>

        <div class="sidebar-rule" style="margin:14px 4px" />
        <div class="nav-group-label">{{ t('admin.logsGroup') }}</div>
        <div class="nav-item" :class="{ active: isActive('/audit-log') }" role="link" tabindex="0" @click="go('/audit-log')">
          <Icon name="admin.clipboard" size="sm" />
          {{ t('admin.auditLog') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/system-logs') }" role="link" tabindex="0" @click="go('/system-logs')">
          <Icon name="admin.terminal" size="sm" />
          {{ t('admin.systemLogs') }}
        </div>
        <div class="nav-item" :class="{ active: isActive('/debug') }" role="link" tabindex="0" @click="go('/debug')">
          <Icon name="admin.bug" size="sm" />
          {{ t('admin.debugLogs') }}
        </div>
      </nav>

      <!-- 底部 -->
      <div class="sidebar-footer">
        <!-- 用户卡片 — 对齐前端 user-card 风格 -->
        <div class="user-card">
          <div class="user-avatar">{{ initial }}</div>
          <div class="user-info">
            <div class="user-name">{{ adminStore.adminUser?.username ?? 'Admin' }}</div>
          </div>
          <button
            class="locale-btn"
            :aria-label="t('common.language')"
            :title="localeButtonTitle"
            @click.stop="cycleLocale"
          >
            {{ currentLocaleShortLabel }}
          </button>
          <button class="logout-btn" :title="t('admin.logout')" @click.stop="handleLogout">
            <Icon name="user.sign-out" size="sm" />
          </button>
        </div>
      </div>
    </aside>

    <main class="admin-main">
      <router-view />
    </main>
  </div>
</template>

<script setup lang="ts">
import Brand from '@/components/common/layout/Brand.vue'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAdminStore } from '@/stores/admin'
import { useI18n } from 'vue-i18n'
import { getLocale, localeOptions, setLocale, type SupportedLocale } from '@/i18n'
import { showAppError } from '@/composables/core/useAppToast'

const route = useRoute()
const router = useRouter()
const adminStore = useAdminStore()
const { t } = useI18n()
const currentLocale = computed<SupportedLocale>({
  get: () => getLocale(),
  set: value => { setLocale(value, true) },
})
const currentLocaleShortLabel = computed(() => {
  const value = localeOptions.find(option => option.value === currentLocale.value)?.value
  return value === 'ja-JP' ? '日' : value === 'en-US' ? 'EN' : '中'
})
const localeButtonTitle = computed(() => `${t('common.language')}: ${localeOptions.find(option => option.value === currentLocale.value)?.label ?? currentLocale.value}`)
const initial = computed(() => (adminStore.adminUser?.username?.[0] ?? 'A').toUpperCase())

function cycleLocale() {
  const currentIndex = localeOptions.findIndex(option => option.value === currentLocale.value)
  const next = localeOptions[(currentIndex + 1) % localeOptions.length]
  if (next) currentLocale.value = next.value
}

// 导航：编程式跳转，不渲染 <a href>，悬停时状态栏不暴露 URL
const isActive = (to: string) => route.path === to || route.path.startsWith(to + '/')
function go(to: string) {
  if (route.path !== to) router.push(to)
}
async function handleLogout() {
  if (!await adminStore.logout()) {
    showAppError(t('errors.requestFailed'))
    return
  }
  window.location.replace('/admin/login')
}
</script>

<style scoped src="./admin-layout.css"></style>
<style scoped src="./admin-page.css"></style>
