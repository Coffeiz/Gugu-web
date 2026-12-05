<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { onlineDevicesSchema, type OnlineDevices } from '@gugu/auth/contracts'
import type { DesktopOnlineDevices } from '@gugu/desktop-contracts'
import { request } from '@/api/client'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import RefreshButton from '@/components/common/controls/RefreshButton.vue'
import Icon from '@/components/common/icons/Icon.vue'
import { fmtLocalDateTime } from '@/utils/dateAttribution'

type Device = Omit<OnlineDevices['items'][number], 'last_seen_at'> & { last_seen_at: string | null }

const props = defineProps<{
  loadDevices?: (page: number) => Promise<DesktopOnlineDevices>
}>()
const { t } = useI18n()
const headingId = useId()
const platformLabels = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' } as const
const devices = ref<Device[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(50)
const pages = computed(() => Math.ceil(total.value / pageSize.value))
const loading = ref(true)
const failed = ref(false)
const localOnly = ref(false)
let timer: number | undefined
let pending: AbortController | undefined

async function load(next = page.value) {
  pending?.abort()
  const controller = new AbortController()
  pending = controller
  loading.value = true
  failed.value = false
  try {
    const result = props.loadDevices
      ? await props.loadDevices(next)
      : onlineDevicesSchema.parse(await request('GET', '/auth/online-devices?page=' + next, null, false, controller.signal))
    if (controller.signal.aborted) return
    if ('localDevice' in result) {
      localOnly.value = true
      devices.value = [{ ...result.localDevice, client: 'desktop', current: true, last_seen_at: null }]
      total.value = 1
      page.value = 1
      return
    }
    localOnly.value = false
    total.value = result.total
    pageSize.value = result.page_size
    if (!result.items.length && next > Math.max(1, pages.value)) {
      void load(Math.max(1, pages.value))
      return
    }
    devices.value = result.items
    page.value = result.page
  } catch {
    if (!controller.signal.aborted) {
      devices.value = []
      total.value = 0
      localOnly.value = false
      failed.value = true
    }
  } finally {
    if (pending === controller) loading.value = false
  }
}

function reloadAccount() {
  devices.value = []
  total.value = 0
  localOnly.value = false
  page.value = 1
  void load(1)
}

onMounted(() => {
  void load()
  if (props.loadDevices) window.addEventListener('gugu-chat-models-changed', reloadAccount)
  timer = window.setInterval(() => {
    if (document.visibilityState === 'visible' && !loading.value && !localOnly.value) void load()
  }, 30_000)
})
onUnmounted(() => {
  pending?.abort()
  window.clearInterval(timer)
  window.removeEventListener('gugu-chat-models-changed', reloadAccount)
})
</script>

<template>
  <section class="pm-section online-devices" :aria-labelledby="headingId">
    <header class="pm-field-row">
      <div class="device-heading">
        <h3 :id="headingId" class="pm-section-label">{{ t('profileDevices.title') }}</h3>
        <p class="pm-field-hint">{{ t(localOnly ? 'profileDevices.signIn' : 'profileDevices.hint') }}</p>
      </div>
      <RefreshButton :loading="loading" :title="t('profileDevices.refresh')" @click="load()" />
    </header>
    <p v-if="failed" class="pm-field-hint" role="alert">{{ t('sharedUi.deviceUnavailable') }}</p>
    <p v-else-if="!devices.length" class="pm-field-hint" role="status">{{ t(loading ? 'sharedUi.deviceLoading' : 'profileDevices.empty') }}</p>
    <ul v-else class="device-list" role="list">
      <li v-for="(device, index) in devices" :key="device.device_id ?? index" class="device-row">
        <span class="device-icon">
          <Icon :name="device.client === 'desktop' ? 'admin.computer' : 'navigation.browser'" size="sm" />
        </span>
        <div class="device-info">
          <div class="device-name">
            <span>{{ t(device.client === 'desktop' ? 'sharedUi.deviceDesktop' : 'sharedUi.deviceWeb') }}</span>
            <span v-if="device.platform" class="device-platform" :title="t('sharedUi.devicePlatform')">{{ platformLabels[device.platform] }}</span>
            <span v-if="device.current" class="device-current">{{ t('sharedUi.currentDevice') }}</span>
          </div>
          <code v-if="device.device_id" class="device-id" :aria-label="t('sharedUi.deviceId')">{{ device.device_id }}</code>
          <span v-else class="device-detail">{{ t('profileDevices.browser') }}</span>
        </div>
        <div v-if="device.last_seen_at" class="device-seen">
          <span class="device-detail">{{ t('profileDevices.recent') }}</span>
          <time :datetime="device.last_seen_at">{{ fmtLocalDateTime(device.last_seen_at, { seconds: true }) }}</time>
        </div>
      </li>
    </ul>
    <footer v-if="pages > 1" class="pm-footer">
      <ActionButton fit variant="secondary" :disabled="loading || page <= 1" @click="load(page - 1)">{{ t('profileDevices.previous') }}</ActionButton>
      <span>{{ page }} / {{ pages }}</span>
      <ActionButton fit variant="secondary" :disabled="loading || page >= pages" @click="load(page + 1)">{{ t('profileDevices.next') }}</ActionButton>
    </footer>
  </section>
</template>
<style scoped>
.online-devices { container-type: inline-size; }
.device-heading h3, .online-devices p { margin: 0; }
.device-heading { display: grid; gap: var(--space-xs); }
.device-list {
  list-style: none;
  margin: 0;
  padding: 0 var(--space-md);
  border: 1px solid var(--control-border);
  border-radius: var(--radius-sm);
  background: var(--glass-card-background);
}
.device-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-sm);
  padding-block: var(--space-sm);
}
.device-row + .device-row { border-block-start: 1px solid var(--panel-divider); }
.device-icon {
  display: grid;
  place-items: center;
  width: var(--control-height-md);
  height: var(--control-height-md);
  border-radius: var(--radius-xs);
  background: var(--control-bg);
  color: var(--content-secondary);
}
.device-info, .device-seen { display: grid; gap: var(--space-xs); }
.device-name { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-sm); font-size: var(--font-size-sm); font-weight: var(--font-weight-semibold); }
.device-detail, .device-id, .device-seen time { font-size: var(--font-size-xs); color: var(--content-secondary); }
.device-id { font-family: var(--font-family-mono); overflow-wrap: anywhere; user-select: text; }
.device-current, .device-platform {
  padding-inline: var(--space-xs);
  border-radius: var(--radius-pill);
  background: var(--action-soft);
  font-size: var(--font-size-xs);
  font-weight: var(--font-weight-medium);
}
.device-platform { background: var(--control-bg); color: var(--content-secondary); }
.device-seen { text-align: end; white-space: nowrap; }
@container (max-width: 360px) {
  .device-row { grid-template-columns: auto minmax(0, 1fr); }
  .device-seen { grid-column: 2; grid-template-columns: auto 1fr; text-align: start; white-space: normal; }
}
</style>
