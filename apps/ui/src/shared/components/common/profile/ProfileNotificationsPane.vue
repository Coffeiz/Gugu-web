<template>
  <div>
    <div class="pm-section">
      <div class="pm-section-label">{{ t('device') }}</div>
      <div class="pm-field-row">
        <div class="pm-field-desc">
          <span class="pm-field-name">{{ t('sound') }}</span>
          <span class="pm-field-hint">{{ t(inboxOnly ? 'inboxHint' : 'soundHint') }}</span>
        </div>
        <ToggleSwitch :model-value="sound" :aria-label="t('sound')" @update:model-value="save('sound', $event)" />
      </div>
      <div class="pm-field-row">
        <div class="pm-field-desc">
          <span class="pm-field-name">{{ t(desktop ? 'system' : 'browser') }}</span>
          <span class="pm-field-hint">{{ t(statusHint('systemHint')) }}</span>
        </div>
        <ToggleSwitch :model-value="system && allowed" :disabled="busy || permission === 'unsupported' || permission === 'denied'"
          :aria-label="t(desktop ? 'system' : 'browser')" @update:model-value="save('system', $event)" />
      </div>
    </div>
    <template v-if="!inboxOnly">
      <div class="pm-sep"></div>
      <div class="pm-section">
        <div class="pm-section-label">{{ translate('preferences.notifications') }}</div>
        <div class="pm-field-row">
          <div class="pm-field-desc"><span class="pm-field-name">{{ translate('preferences.deadlineNotice') }}</span><span class="pm-field-hint">{{ translate('preferences.deadlineNoticeHint') }}</span></div>
          <div class="pm-coming">{{ translate('preferences.unavailable') }}</div>
        </div>
        <div v-if="!desktop" class="pm-field-row">
          <div class="pm-field-desc"><span class="pm-field-name">{{ translate('subscriptionUi.preferenceLabel') }}</span><span class="pm-field-hint">{{ translate('subscriptionUi.hint') }}</span></div>
          <ToggleSwitch :model-value="!!auth.user?.emailSubscribed" :aria-label="translate('subscriptionUi.preferenceLabel')"
            @update:model-value="auth.updateProfilePreference({ emailSubscribed: $event }, 'emailSubscribed')" />
        </div>
        <slot v-else name="email-subscription" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onActivated, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import { useAuthStore } from '@/stores/auth'
import { showAppError } from '@/composables/core/useAppToast'
import { notificationPermission, refreshNotificationPermission, replyEnabled, requestNotificationPermission, setReplyEnabled } from '../../../utils/chatReplySound'

const props = defineProps<{ desktop?: boolean; inboxOnly?: boolean }>()
const auth = useAuthStore()
const { t: translate } = useI18n({ useScope: 'global' })
const { t } = useI18n({ useScope: 'local', messages: {
  'zh-CN': {
    device: '当前设备', sound: '消息提示音', system: '系统通知', browser: '浏览器通知',
    soundHint: '收到站内提醒或未聚焦会话的回复时播放提示音。', inboxHint: '收到站内提醒时播放提示音。',
    systemHint: '在后台收到消息时显示通知，点击可查看详情。通知不显示正文。',
    default: '开启后需要允许浏览器发送通知。', desktopDefault: '开启后需要允许系统发送通知。',
    denied: '请在浏览器的站点设置中允许通知。', desktopDenied: '通知权限已关闭。请前往「系统设置 → 通知」允许咕咕发送通知。',
    unsupported: '当前环境不支持通知，请使用 HTTPS 和支持通知的浏览器。', failed: '无法保存通知设置',
  },
  'en-US': {
    device: 'This device', sound: 'Message sound', system: 'System notifications', browser: 'Browser notifications',
    soundHint: 'Play a sound for inbox alerts and replies to unfocused chats.', inboxHint: 'Play a sound for inbox alerts.',
    systemHint: 'Show notifications in the background without message content. Click to open.',
    default: 'Allow browser notifications when prompted.', desktopDefault: 'Allow system notifications when prompted.',
    denied: 'Allow notifications in your browser site settings.', desktopDenied: 'Notifications are off. Allow Gugu in System Settings → Notifications.',
    unsupported: 'Use HTTPS and a browser that supports notifications.', failed: 'Could not save notification settings',
  },
  'ja-JP': {
    device: 'この端末', sound: '通知音', system: 'システム通知', browser: 'ブラウザ通知',
    soundHint: 'お知らせや非表示の会話への返信が届くと音を鳴らします。', inboxHint: 'お知らせが届くと音を鳴らします。',
    systemHint: 'バックグラウンドで本文を隠して通知します。クリックで詳細を開きます。',
    default: 'ブラウザの通知を許可してください。', desktopDefault: 'システムの通知を許可してください。',
    denied: 'ブラウザのサイト設定で通知を許可してください。', desktopDenied: '「システム設定 → 通知」で咕咕の通知を許可してください。',
    unsupported: 'HTTPS と通知対応ブラウザが必要です。', failed: '通知設定を保存できませんでした',
  },
} })
const sound = ref(replyEnabled('sound'))
const system = ref(replyEnabled('system'))
const permission = ref(notificationPermission())
const allowed = computed(() => permission.value === 'granted')
const busy = ref(false)
function statusHint(hint: string) {
  if (permission.value === 'granted') return hint
  if (permission.value === 'default') return props.desktop ? 'desktopDefault' : 'default'
  if (permission.value === 'denied') return props.desktop ? 'desktopDenied' : 'denied'
  return 'unsupported'
}
function refresh() {
  sound.value = replyEnabled('sound')
  system.value = replyEnabled('system')
  permission.value = notificationPermission()
  void refreshNotificationPermission().then(value => { permission.value = value })
}
onActivated(refresh)
onMounted(() => {
  refresh()
  window.addEventListener('focus', refresh)
})
onUnmounted(() => window.removeEventListener('focus', refresh))
async function save(kind: 'sound' | 'system', value: boolean) {
  try {
    if ((kind === 'system') && value && !allowed.value) {
      busy.value = true
      permission.value = await requestNotificationPermission()
      if (!allowed.value) return
    }
    setReplyEnabled(kind, value)
    refresh()
  } catch { showAppError(t('failed')) }
  finally { if (kind === 'system') busy.value = false }
}
</script>
