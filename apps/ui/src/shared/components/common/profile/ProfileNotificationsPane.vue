<template>
  <div>
    <div class="pm-section">
      <div class="pm-section-label">{{ t(inboxOnly ? 'inbox' : 'chat') }}</div>
      <div class="pm-field-row">
        <div class="pm-field-desc">
          <span class="pm-field-name">{{ t('sound') }}</span>
          <span class="pm-field-hint">{{ t(inboxOnly ? 'inboxSoundHint' : 'soundHint') }}</span>
        </div>
        <ToggleSwitch :model-value="sound" :aria-label="t('sound')" @update:model-value="save('sound', $event)" />
      </div>
      <div class="pm-field-row">
        <div class="pm-field-desc">
          <span class="pm-field-name">{{ t('system') }}</span>
          <span class="pm-field-hint">{{ t(permission === 'native' || permission === 'granted' ? (inboxOnly ? 'inboxSystemHint' : 'systemHint') : permission) }}</span>
        </div>
        <ToggleSwitch :model-value="system && allowed" :disabled="busy || permission === 'unsupported' || permission === 'denied'"
          :aria-label="t('system')" @update:model-value="save('system', $event)" />
      </div>
    </div>
    <div v-if="!inboxOnly" class="pm-sep"></div>
    <div v-if="!inboxOnly" class="pm-section">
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
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onActivated, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import { useAuthStore } from '@/stores/auth'
import { showAppError } from '@/composables/core/useAppToast'
import { notificationPermission, replyEnabled, setReplyEnabled } from '../../../utils/chatReplySound'

const props = defineProps<{ desktop?: boolean; inboxOnly?: boolean }>()
const keys = props.inboxOnly ? { sound: 'inboxSound', system: 'inboxSystem' } as const
  : { sound: 'sound', system: 'system' } as const
const auth = useAuthStore()
const { t: translate } = useI18n({ useScope: 'global' })
const { t } = useI18n({ useScope: 'local', messages: {
  'zh-CN': {
    inbox: '站内通知 · 当前设备', inboxSoundHint: '收到站内气泡提醒时播放提示音。', inboxSystemHint: '网页在后台时显示通知，点击可打开通知中心。',
    chat: '咕咕聊天 · 当前设备', sound: '消息提示音', soundHint: '未聚焦当前会话时，收到回复播放提示音。',
    system: '系统通知', systemHint: '应用在后台时显示通知，点击可返回会话。通知不显示消息正文。',
    default: '开启后需要允许浏览器发送通知。', denied: '请在浏览器的站点设置中允许通知。',
    unsupported: '当前环境不支持通知，请使用 HTTPS 和支持通知的浏览器。', failed: '无法保存通知设置',
  },
  'en-US': {
    inbox: 'Inbox · This device', inboxSoundHint: 'Play a sound for in-app alerts.', inboxSystemHint: 'Show background alerts. Click to open notifications.',
    chat: 'Gugu Chat · This device', sound: 'Message sound', soundHint: 'Play a sound when the conversation is not focused.',
    system: 'System notifications', systemHint: 'Show a private notification in the background. Click to return to the chat.',
    default: 'Allow browser notifications when prompted.', denied: 'Allow notifications in your browser site settings.',
    unsupported: 'Use HTTPS and a browser that supports notifications.', failed: 'Could not save notification settings',
  },
  'ja-JP': {
    inbox: 'お知らせ · この端末', inboxSoundHint: 'アプリ内のお知らせで音を鳴らします。', inboxSystemHint: 'バックグラウンドで通知し、クリックで通知一覧を開きます。',
    chat: '咕咕チャット · この端末', sound: '通知音', soundHint: '会話にフォーカスがないときに通知音を鳴らします。',
    system: 'システム通知', systemHint: 'バックグラウンドで本文を隠して通知します。クリックで会話に戻ります。',
    default: 'ブラウザの通知を許可してください。', denied: 'ブラウザのサイト設定で通知を許可してください。',
    unsupported: 'HTTPS と通知対応ブラウザが必要です。', failed: '通知設定を保存できませんでした',
  },
} })
const sound = ref(replyEnabled(keys.sound))
const system = ref(replyEnabled(keys.system))
const permission = ref(notificationPermission())
const allowed = computed(() => permission.value === 'native' || permission.value === 'granted')
const busy = ref(false)
function refresh() {
  sound.value = replyEnabled(keys.sound)
  system.value = replyEnabled(keys.system)
  permission.value = notificationPermission()
}
onActivated(refresh)
onMounted(() => window.addEventListener('focus', refresh))
onUnmounted(() => window.removeEventListener('focus', refresh))
async function save(kind: 'sound' | 'system', value: boolean) {
  try {
    if (kind === 'system' && value && !allowed.value) {
      busy.value = true
      permission.value = await Notification.requestPermission()
      if (!allowed.value) return
    }
    setReplyEnabled(keys[kind], value)
    refresh()
  } catch { showAppError(t('failed')) }
  finally { if (kind === 'system') busy.value = false }
}
</script>
