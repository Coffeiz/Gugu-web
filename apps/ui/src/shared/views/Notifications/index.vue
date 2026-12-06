<template>
  <ScrollableCardLayout class="notifications-page" :aria-label="t('navigation.notifications')">
    <template #actions>
      <div class="notifications-toolbar">
        <div class="notification-actions">
          <ActionButton v-if="!desktop && !inAppOnly && pushAvailable" fit variant="secondary" :disabled="pushBusy" @click="changePush">
            {{ t(pushEnabled ? 'pageUi.disablePush' : 'pageUi.enablePush') }}
          </ActionButton>
          <ActionButton fit variant="secondary" :disabled="!visible.some(item => item.unread)" @click="markAllRead">
            <Icon name="status.check-circle" size="sm" />
            {{ t('layout.markAllRead') }}
          </ActionButton>
          <ActionButton v-if="canDismiss" fit variant="danger" :disabled="dismissing || !visible.length" @click="dismissNotifications()">
            <Icon name="action.delete" size="sm" />
            {{ t('layout.clearNotifications') }}
          </ActionButton>
        </div>
        <SegmentedTabs class="notification-tabs" :model-value="category" :tabs="tabs" :aria-label="t('navigation.notifications')"
          size="compact" @update:model-value="selectCategory" />
      </div>
    </template>
    <template v-if="!loading && !currentFailed && !visible.length" #empty>
      <FirstUseEmptyState :title="t('layout.noNotifications')">
        <template #icon><Icon name="admin.bell" :size="24" /></template>
      </FirstUseEmptyState>
    </template>
    <PageLoadingState v-if="loading && !showingRemote" />
    <p v-else-if="currentFailed" role="alert">{{ t('errors.requestFailed') }}</p>
    <p v-if="dismissError" role="alert">{{ dismissError }}</p>
    <div v-if="(!loading || showingRemote) && !currentFailed" class="notifications-list">
      <article v-for="notice in visible.slice(0, shown)" :key="notice.id" class="notification-entry glass-card">
        <header>
          <h2>{{ notice.title }}</h2>
          <time :datetime="notice.time.toISOString()">{{ notice.time.toLocaleString(locale) }}</time>
          <ActionButton v-if="notice.unread && notice.id != null" fit variant="secondary" @click="markRead(notice.id)">
            <Icon name="status.check-circle" size="sm" />
            {{ t('notificationCenter.markRead') }}
          </ActionButton>
          <ActionButton v-if="canDismiss && notice.id != null" fit variant="danger"
            :disabled="dismissing" @click="dismissNotifications(notice.id)">
            <Icon name="action.delete" size="sm" />
            {{ t('common.actions.delete') }}
          </ActionButton>
        </header>
        <MarkdownView v-if="notice.content" class="notification-body" :text="notice.content" render-math />
      </article>
      <ActionButton v-if="shown < visible.length" class="notifications-more" fit variant="secondary" @click="shown += 30">
        {{ t('notificationCenter.more') }}
      </ActionButton>
    </div>
  </ScrollableCardLayout>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PageLoadingState from '@/components/common/feedback/PageLoadingState.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import SegmentedTabs from '@/components/common/controls/SegmentedTabs.vue'
import Icon from '@/components/common/icons/Icon.vue'
import FirstUseEmptyState from '@/components/common/layout/FirstUseEmptyState.vue'
import ScrollableCardLayout from '@/components/common/layout/ScrollableCardLayout.vue'
import MarkdownView from '@/components/common/content/MarkdownView.vue'
import { browserReminderControls, toggleBrowserPush } from '@/composables/schedules/browserNotifications'
import { useAuthStore } from '@/stores/auth'
import { useUiStore } from '@/stores/ui'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { accountBoundaryEpoch, getAccountBoundaryEpoch } from '@/utils/accountBoundary'

interface Notice { id: number | null; title?: string; content?: string; unread: boolean; time: Date; source?: string }
const props = defineProps<{
  inAppOnly?: boolean
  desktopSystem?: {
    list(cachedOnly?: boolean): Promise<{ scope: string; notices: Array<Omit<Notice, 'time'> & { time: string }> } | null>
    markRead(ids: number[], scope: string): Promise<unknown>
    dismiss(scope: string, id?: number): Promise<unknown>
    onChanged(listener: () => void): (() => void) | undefined
  }
  desktop?: { list(): Promise<Array<Omit<Notice, 'time'> & { time: string }>>; markRead(ids: number[]): Promise<unknown>; onChanged(listener: () => void): (() => void) | undefined }
}>()
const emit = defineEmits<{ read: [] }>()
const loading = ref(true)
const { t, locale } = useI18n()
const categories = ['system', 'scheduled_task'] as const
const categoryStorageKey = 'gugu.notifications.lastCategory'
function initialCategory(): typeof categories[number] {
  try {
    const saved = localStorage.getItem(categoryStorageKey)
    if (saved === 'system' || saved === 'scheduled_task') return saved
  } catch {
    // 存储不可用时使用当前宿主的默认标签。
  }
  return props.desktop && !props.desktopSystem ? 'scheduled_task' : 'system'
}
const category = ref(initialCategory())
const tabs = computed(() => categories.map(key => ({
  key, icon: key === 'system' ? 'admin.bell' : 'admin.alarm', label: t(key === 'system' ? 'notificationCenter.system' : 'navigation.schedules'),
})))
function selectCategory(key: string) {
  if (key !== 'system' && key !== 'scheduled_task') return
  category.value = key
  try {
    localStorage.setItem(categoryStorageKey, key)
  } catch {
    // 存储不可用时仍允许切换标签。
  }
}
const shown = ref(30)
const failed = ref(false)
const dismissing = ref(false)
const dismissError = ref('')
const local = ref<Notice[]>([])
const remote = ref<{ scope: string; notices: Notice[] } | null>(null)
const remoteFailed = ref(false)
const showingRemote = computed(() => category.value === 'system' && Boolean(remote.value))
const canDismiss = computed(() => category.value === 'system' && (!props.desktop || showingRemote.value))
const ui = useUiStore()
const auth = useAuthStore()
const { pushAvailable, pushEnabled, pushBusy } = browserReminderControls
const visible = computed(() => (showingRemote.value ? remote.value!.notices : props.desktop ? local.value : ui.notifications).filter(item =>
  (item.source ?? 'system') === category.value))
const currentFailed = computed(() => !visible.value.length &&
  (category.value === 'system' && remoteFailed.value || failed.value && !showingRemote.value))

watch(category, () => { shown.value = 30; dismissError.value = '' })
let unsubscribe: (() => void) | undefined
let stopSystemUpdates: (() => void) | undefined
let revision = 0
let remoteRevision = 0
async function reloadSystem() {
  const transport = props.desktopSystem
  if (!transport) return
  const current = ++remoteRevision
  const show = (snapshot: Awaited<ReturnType<typeof transport.list>>) => {
    remote.value = snapshot ? { scope: snapshot.scope, notices: snapshot.notices.map(item => ({ ...item, time: new Date(item.time) })) } : null
  }
  const snapshot = await transport.list(true).catch(() => null)
  if (current !== remoteRevision) return
  show(snapshot)
  remoteFailed.value = false
  try {
    const result = await transport.list()
    if (current !== remoteRevision) return
    show(result)
  } catch {
    // 鉴权失效会使宿主丢弃远端快照，重新读取后只展示本地可用的数据。
    const latest = await transport.list(true).catch(() => null)
    if (current === remoteRevision) { show(latest); remoteFailed.value = true }
  }
}
watch(accountBoundaryEpoch, () => {
  if (!props.desktopSystem) return
  remote.value = null
  remoteFailed.value = false
  void reloadSystem()
}, { flush: 'sync' })
async function reloadLocal() {
  if (!props.desktop) return
  const current = ++revision
  try {
    const items = await props.desktop.list()
    if (current !== revision) return
    local.value = items.map(item => ({ ...item, time: new Date(item.time) }))
    failed.value = false
  } catch { if (current === revision) failed.value = true }
  finally { if (current === revision) loading.value = false }
}
onMounted(() => {
  if (props.desktop) {
    unsubscribe = props.desktop.onChanged(() => { void reloadLocal() })
    stopSystemUpdates = props.desktopSystem?.onChanged(() => {
      void reloadSystem()
      if (!unsubscribe) void reloadLocal()
    })
    void reloadSystem()
    void reloadLocal()
  } else void ui.fetchNotifications().finally(() => { loading.value = false })
})
onUnmounted(() => { revision++; remoteRevision++; unsubscribe?.(); stopSystemUpdates?.() })

async function markRead(id: number) {
  if (!props.desktop) { ui.markRead(id); return }
  await markDesktopRead([id])
}
async function markAllRead() {
  if (!props.desktop) { ui.markAllRead(category.value); return }
  const ids = visible.value.flatMap(item => item.unread && item.id != null ? [item.id] : [])
  if (!ids.length) return
  await markDesktopRead(ids)
}
async function markDesktopRead(ids: number[]) {
  const scope = showingRemote.value ? remote.value?.scope : undefined
  try {
    if (scope) {
      await props.desktopSystem?.markRead(ids, scope)
      await reloadSystem()
    } else {
      await props.desktop?.markRead(ids)
      await reloadLocal()
    }
    emit('read')
  } catch {
    if (scope) await reloadSystem()
    else failed.value = true
  }
}
function changePush() {
  const ownerId = auth.user?.id
  if (ownerId) void toggleBrowserPush(ownerId, () => auth.user?.id === ownerId)
}

async function dismissNotifications(id?: number) {
  if (!canDismiss.value || dismissing.value) return
  dismissing.value = true
  dismissError.value = ''
  const epoch = getAccountBoundaryEpoch()
  const scope = remote.value?.scope
  try {
    if (id === undefined) {
      const title = t('layout.clearNotificationsTitle')
      const confirmed = await confirmDialog({ title, message: t('layout.clearNotificationsMessage'), confirmText: title, tone: 'danger' })
      if (!confirmed) return
    }
    if (!canDismiss.value || epoch !== getAccountBoundaryEpoch() || scope !== remote.value?.scope) return
    if (props.desktopSystem && scope) {
      await props.desktopSystem.dismiss(scope, id)
      await reloadSystem()
      emit('read')
    } else await ui.clearNotifications(id)
  } catch {
    dismissError.value = t(id === undefined ? 'layout.clearNotificationsFailed' : 'errors.requestFailed')
  } finally { dismissing.value = false }
}
</script>

<style scoped>
.notifications-page { height: 100%; }
.notifications-toolbar, .notification-entry header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-sm);
}
.notifications-toolbar { width: 100%; }
.notification-tabs { margin-inline-start: auto; }
.notification-actions { display: flex; flex-wrap: wrap; gap: var(--space-xs); }
.notifications-list { display: grid; gap: var(--space-xs); }
.notification-entry { display: grid; gap: var(--space-sm); padding: var(--space-md); overflow-wrap: anywhere; }
.notification-entry header { min-block-size: var(--control-height-md); column-gap: var(--space-xs); }
.notification-entry h2 {
  min-width: 0;
  margin: 0;
  color: var(--content-primary);
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
  line-height: 1.4;
}
.notification-body {
  border-block-start: 1px solid var(--content-divider);
  padding-block-start: var(--space-sm);
  color: var(--content-secondary);
  font-size: var(--font-size-md);
}
.notification-entry time { color: var(--content-secondary); font-size: var(--font-size-sm); margin-inline-start: auto; }
.notifications-more { justify-self: center; margin-block-start: var(--space-sm); }
</style>
