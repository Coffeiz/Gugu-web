<template>
  <BaseModal :show="props.show" width="800px" background="var(--panel-bg)" @close="emit('close')">
    <div class="sched-modal">
      <div class="sched-form-grid">
        <div class="sched-column sched-prompt-column">
          <input v-model="form.name" ref="nameRef" class="title-input" :placeholder="t('schedules.taskName')" :aria-label="t('schedules.taskName')" maxlength="100" />
          <div class="divider divider-full"></div>

          <TaskModeSwitch v-model="executionMode" class="sched-mode" />
          <div v-if="executionMode === 'instruction' && scheduleAccess?.listModels" class="field">
            <span>{{ t('scheduleUi.runModel') }}</span>
            <SelectPopup v-model="modelId" class="schedule-model-select" :options="modelOptions"
              :aria-label="t('scheduleUi.runModel')" :placeholder="t('scheduleUi.chooseRunModel')" auto-flip>
              <template #options="{ select }">
                <template v-for="(group, index) in modelGroups" :key="group.label">
                  <div class="chat-model-section chat-model-group-title" :class="{ 'chat-model-group-title--divided': index > 0 }">{{ t(group.label) }}</div>
                  <button v-for="option in group.options" :key="option.value" type="button"
                    class="popup-menu-item chat-composer-option" :class="{ active: modelId === option.value }"
                    :disabled="option.disabled" @mousedown.prevent @click="select(option.value)"><span>{{ option.label }}</span></button>
                </template>
              </template>
            </SelectPopup>
          </div>
          <div v-if="!props.desktop" class="divider"></div>

          <div class="field reminder-field">
            <span>{{ t(executionMode === 'reminder' ? 'schedules.reminder' : 'scheduleUi.taskDescription') }}</span>
            <textarea v-model="form.payload" ref="payloadRef" rows="3" :placeholder="t(executionMode === 'reminder' ? 'scheduleUi.reminderExample' : 'scheduleUi.taskExample')" :aria-label="t(executionMode === 'reminder' ? 'schedules.reminder' : 'scheduleUi.taskDescription')" @input="resizePayload"></textarea>
          </div>

        </div>

        <div class="sched-column sched-settings-column">
          <div v-if="props.workspaceSupported && executionMode === 'instruction'" class="field workspace-field">
            <div class="field-heading">
              <span>{{ t('schedules.workspace') }}</span>
              <small>{{ t('schedules.workspaceHint') }}</small>
            </div>
            <AdminSelect
              v-model="workspaceSelectValue"
              class="workspace-select"
              :options="workspaceOptions"
              :placeholder="t('schedules.workspaceRoot')"
            />
          </div>
          <div v-if="executionMode === 'instruction' && props.workspaceSupported && props.filesystemAuthorizationEnabled" class="field authorization-field">
            <Checkbox v-model="form.filesystemAuthorized">
              {{ t('schedules.fullSandboxAccess') }}
            </Checkbox>
            <small>{{ t('schedules.fullSandboxAccessHint') }}</small>
          </div>
          <div v-if="props.workspaceSupported && executionMode === 'instruction'" class="divider"></div>
          <div class="field">
            <span>{{ t('schedules.repeat') }}</span>
            <div class="repeat-tabs">
              <button v-for="opt in REPEAT_OPTS" :key="opt.v" type="button" class="repeat-tab"
                :class="{ on: repeatMode === opt.v }" @click="setRepeatMode(opt.v)">{{ opt.label }}</button>
            </div>
            <div v-if="repeatMode === 'weekly'" class="weekly-days" data-testid="schedule-weekly-days">
              <button v-for="weekday in weekdayOptions" :key="weekday.day" type="button" class="repeat-tab"
                :class="{ on: weeklyDays.includes(weekday.day) }" @click="toggleWeeklyDay(weekday.day)">{{ weekday.name }}</button>
            </div>
            <div v-if="repeatMode === 'interval'" class="interval-presets">
                <button v-for="minutes in INTERVAL_PRESETS" :key="minutes" type="button" class="interval-preset"
                :class="{ on: intervalPreset === String(minutes) }" @click="selectIntervalPreset(minutes)">{{ minutes }}{{ t('schedules.intervalUnit') }}</button>
              <button type="button" class="interval-preset" :class="{ on: intervalPreset === 'custom' }"
                @click="selectIntervalPreset('custom')">{{ t('schedules.custom') }}</button>
              </div>
          </div>
          <div class="divider"></div>

          <div v-if="repeatMode !== 'once' && (repeatMode !== 'interval' || intervalPreset === 'custom')" class="field time-field">
            <span>{{ repeatMode === 'interval' ? t('schedules.minutes') : t('schedules.time') }}</span>
            <input v-if="repeatMode === 'interval' && intervalPreset === 'custom'" v-model.number="intervalMinutes" type="number" min="1" max="60" step="1" :placeholder="t('scheduleUi.intervalPlaceholder')" :aria-label="t('schedules.minutes')" />
            <TimeInput v-else v-model="form.time" />
          </div>
          <div v-if="repeatMode !== 'once' && (repeatMode !== 'interval' || intervalPreset === 'custom')" class="divider"></div>

          <div v-if="repeatMode === 'once'" class="field once-field" data-testid="schedule-once-boundary">
            <div class="field-heading">
              <span>{{ t('schedules.onceAt') }}</span>
              <small>{{ t('schedules.onceHint') }}</small>
            </div>
            <div class="once-controls">
              <DatePicker :model-value="startDate" :placeholder="t('schedules.selectDate')" :show-clear="false"
                @update:model-value="setStartDate" />
              <TimeInput :model-value="startTime" @update:model-value="setStartTime" />
              <button v-if="startDate || startTime" type="button" class="boundary-clear"
                :aria-label="t('schedules.clearBoundary')" @click="clearStart">
                <Icon name="action.close" :size="20" />
              </button>
            </div>
          </div>

          <div v-if="repeatMode !== 'once'" class="field schedule-window-field">
            <div class="field-heading">
              <span>{{ t('schedules.scheduleWindow') }}</span>
              <small>{{ t('schedules.scheduleWindowHint') }}</small>
            </div>
            <div class="boundary-row" data-testid="schedule-start-boundary">
              <span class="boundary-label">{{ t('schedules.startAt') }}</span>
              <div class="boundary-controls">
                <DatePicker :model-value="startDate" :placeholder="t('schedules.selectDate')" :show-clear="false"
                  @update:model-value="setStartDate" />
                <TimeInput :model-value="startTime" @update:model-value="setStartTime" />
                <button v-if="startDate || startTime" type="button" class="boundary-clear"
                  :aria-label="t('schedules.clearBoundary')" @click="clearStart">
                  <Icon name="action.close" :size="20" />
                </button>
              </div>
            </div>
            <div class="boundary-row" data-testid="schedule-end-boundary">
              <span class="boundary-label">{{ t('schedules.endAt') }}</span>
              <div class="boundary-controls">
                <DatePicker :model-value="endDate" :placeholder="t('schedules.selectDate')" :show-clear="false"
                  @update:model-value="setEndDate" />
                <TimeInput :model-value="endTime" @update:model-value="setEndTime" />
                <button v-if="endDate || endTime" type="button" class="boundary-clear"
                  :aria-label="t('schedules.clearBoundary')" @click="clearEnd">
                  <Icon name="action.close" :size="20" />
                </button>
              </div>
            </div>
          </div>
          <div v-if="repeatMode !== 'once'" class="divider"></div>

          <div class="field">
            <span>{{ t('schedules.sendTo') }}</span>
            <div class="chans">
              <template v-for="channel in CHANNELS" :key="channel.value">
                <Checkbox v-if="channel.value === 'web' || channel.value === 'email' || props.imChannels.includes(channel.value) || form.channels.includes(channel.value) || (channel.value === 'wechat' && props.wechatNeedsMessage)"
                  :disabled="channel.value === 'wechat' && props.wechatNeedsMessage && !form.channels.includes('wechat')"
                  :model-value="form.channels.includes(channel.value)"
                  @update:model-value="toggleChannel(channel.value, $event)">
                  <span>{{ channel.label }}</span>
                  <span v-if="form.channels.includes(channel.value) && channel.value !== 'web' && channel.value !== 'email' && !props.imChannels.includes(channel.value)" class="channel-unavailable-note">
                    {{ t('scheduleUi.channelUnavailablePreserved') }}
                  </span>
                </Checkbox>
              </template>
            </div>
            <p v-if="props.wechatNeedsMessage" class="channel-unavailable-note">{{ t('scheduleUi.wechatNeedsMessage') }}</p>
            <div v-for="platform in destinationPlatforms" :key="platform"
              v-show="form.channels.includes(platform)" class="im-delivery-field"
              :data-testid="`schedule-${platform}-delivery`">
              <span>{{ deliveryPlatformLabel(platform) }}</span>
              <SelectPopup :model-value="deliveryTargets[platform]" :options="deliveryTargetOptions(platform)" popup-class="im-target-popup"
                auto-flip @update:model-value="setDeliveryTarget(platform, $event)" />
            </div>
          </div>

        </div>
      </div>

      <div v-if="formErr || props.externalError" class="form-err">{{ formErr || props.externalError }}</div>
      <div class="modal-actions app-card-actions">
        <ActionButton fit variant="secondary" @click="emit('close')">{{ t('schedules.cancel') }}</ActionButton>
        <ActionButton fit :disabled="props.busy" @click="submit">{{ props.task ? t('schedules.save') : t('schedules.createAction') }}</ActionButton>
      </div>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import TaskModeSwitch from '@/components/common/controls/TaskModeSwitch.vue'
import { computed, nextTick, reactive, ref, watch, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import BaseModal from '@/components/common/overlays/BaseModal.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Checkbox from '@/components/common/controls/Checkbox.vue'
import DatePicker from '@/components/common/controls/DatePicker.vue'
import TimeInput from '@/components/common/controls/TimeInput.vue'
import Icon from '@/components/common/icons/Icon.vue'
import AdminSelect from '@/components/AdminSelect.vue'
import SelectPopup from '@/components/common/controls/SelectPopup.vue'
import { useScheduleAccess } from '@/services/scheduleAccess'
import { usePreferencesStore } from '@/stores/preferences'
import {
  buildCron,
  combineScheduleDateTime,
  parseCron,
  scheduleDateTimeValue,
  splitScheduleDateTime,
  type RepeatMode,
} from '../utils/scheduleCron'
import { buildImDeliveryFields, buildImTargetOptions, IM_DELIVERY_PLATFORMS, type ImDeliveryPlatform, type ImDeliveryGroup } from '@/utils/imDelivery'

const scheduleAccess = useScheduleAccess()
const props = defineProps({
  desktop: Boolean,
  show: { type: Boolean, default: false },
  task: { type: Object as PropType<Record<string, any> | null>, default: null },
  imChannels: { type: Array as PropType<string[]>, default: () => [] },
  wechatNeedsMessage: Boolean,
  workspaces: { type: Array as PropType<Array<{ id: number; name: string }>>, default: () => [] },
  busy: { type: Boolean, default: false },
  externalError: { type: String, default: '' },
  filesystemAuthorizationEnabled: { type: Boolean, default: false },
  workspaceSupported: { type: Boolean, default: false },
})
const emit = defineEmits<{
  (event: 'close'): void
  (event: 'save', data: Record<string, any>): void
}>()
const { t, tm } = useI18n()
const prefsStore = usePreferencesStore()
const modelId = ref('')
const availableModels = ref<Array<{ value: string; label: string }>>([])
const modelOptions = computed<Array<{ value: string; label: string; disabled?: boolean }>>(() => [
  ...availableModels.value,
  ...(modelId.value && !availableModels.value.some(item => item.value === modelId.value)
    ? [{ value: modelId.value, label: t('scheduleUi.modelUnavailable'), disabled: true }] : []),
])
const modelGroups = computed(() => {
  const server = (id: string) => id === 'platform' || /^web_[a-f0-9]{20}_platform$/.test(id)
  const cloud = (id: string) => /^cloud_[a-f0-9]{20}_/.test(id)
  return [
    { label: 'chatComposer.cloudModels', options: modelOptions.value.filter(option => cloud(option.value)) },
    { label: 'chatComposer.serverModels', options: modelOptions.value.filter(option => server(option.value)) },
    { label: 'chatComposer.customModels', options: modelOptions.value.filter(option => !cloud(option.value) && !server(option.value)) },
  ].filter(group => group.options.length)
})


const REPEAT_OPTS = computed<{ v: RepeatMode; label: string }[]>(() => [
  { v: 'once', label: t('schedules.once') }, { v: 'interval', label: t('schedules.minutes') }, { v: 'daily', label: t('schedules.daily') },
  { v: 'weekly', label: t('schedules.weekly') },
])
const INTERVAL_PRESETS = [1, 5, 10, 30, 60]
const CHANNELS = computed(() => [
  { value: 'web', label: t(props.desktop ? 'schedules.desktopNotice' : 'schedules.webNotice') },
  ...(!props.desktop ? [{ value: 'email', label: t('schedules.email') }] : []),
  { value: 'feishu', label: t('schedules.feishu') },
  { value: 'qq', label: t('schedules.qq') },
  { value: 'wechat', label: t('schedules.wechat') },
  { value: 'telegram', label: t('schedules.telegram') },
])
const workspaceOptions = computed(() => [
  { value: '', label: t('schedules.workspaceRoot') },
  ...props.workspaces.map(workspace => ({ value: String(workspace.id), label: workspace.name })),
])
const repeatMode = ref<RepeatMode>('daily')
const weeklyDays = ref<number[]>([1])
type DestinationPlatform = ImDeliveryPlatform | 'wechat'
const destinationPlatforms = computed<DestinationPlatform[]>(() => props.desktop ? [...IM_DELIVERY_PLATFORMS, 'wechat'] : [...IM_DELIVERY_PLATFORMS])
const deliveryTargets = reactive<Record<DestinationPlatform, string>>({ qq: 'private', feishu: 'private', telegram: 'private', wechat: 'private' })
const initialDeliveryTargets = reactive<Record<DestinationPlatform, string>>({ qq: 'private', feishu: 'private', telegram: 'private', wechat: 'private' })
const deliveryGroups = reactive<Record<DestinationPlatform, ImDeliveryGroup[]>>({ qq: [], feishu: [], telegram: [], wechat: [] })
const privateAvailable = reactive<Record<DestinationPlatform, boolean>>({ qq: true, feishu: false, telegram: false, wechat: false })
const deliveryLoadFailed = reactive<Partial<Record<DestinationPlatform, boolean>>>({})
const intervalMinutes = ref(5)
const intervalPreset = ref('5')
const startDate = ref('')
const startTime = ref('')
const endDate = ref('')
const endTime = ref('')
const formErr = ref('')
const nameRef = ref<HTMLInputElement | null>(null)
const executionMode = ref<'reminder' | 'instruction'>('reminder')
const payloadRef = ref<HTMLTextAreaElement | null>(null)
const form = reactive({
  name: '', payload: '', time: '09:00', channels: ['web'] as string[],
  workspaceId: null as number | null, filesystemAuthorized: false,
})
const workspaceSelectValue = computed({
  get: () => form.workspaceId === null ? '' : String(form.workspaceId),
  set: (value: string) => { form.workspaceId = value ? Number(value) : null },
})

function pad(value: number) { return String(value).padStart(2, '0') }
function todayIso() {
  const date = new Date()
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}
function onceDefault() {
  const date = new Date()
  date.setSeconds(0, 0)
  date.setMinutes(date.getMinutes() + 5)
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  }
}
function blankForm() {
  return {
    name: '', payload: '', time: '09:00', channels: ['web'] as string[],
    workspaceId: null as number | null, filesystemAuthorized: false,
  }
}
function resetForm() {
  const parsed = props.task ? parseCron(props.task.cron) : { mode: 'daily' as RepeatMode, time: '09:00' }
  const taskKind = props.task?.schedule_kind
  const channels: string[] = props.task
    ? [...new Set<string>((props.task.channels || []).flatMap((channel: string) =>
      channel === 'chat' ? ['web'] : channel === 'im' ? ['feishu', 'qq', 'wechat', 'telegram'] : [channel]))]
    : ['web']
  Object.assign(form, props.task
    ? { name: props.task.name, payload: props.task.payload, time: parsed.time, channels }
    : blankForm())
  weeklyDays.value = parsed.weeklyDays?.length ? [...parsed.weeklyDays] : [new Date().getDay()]
  const targets = props.task?.delivery_targets as Record<string, any> | undefined
  for (const platform of destinationPlatforms.value) {
    const target = targets?.[platform]
    deliveryTargets[platform] = target?.chat_type === 'group' && target.chat_id ? String(target.chat_id)
      : target?.chatType === 'group' && target.recipient ? String(target.recipient) : 'private'
    initialDeliveryTargets[platform] = deliveryTargets[platform]
    deliveryGroups[platform] = []
    privateAvailable[platform] = platform === 'qq'
    deliveryLoadFailed[platform] = false
  }
  repeatMode.value = taskKind === 'once' ? 'once' : (taskKind === 'interval' ? 'interval' : parsed.mode)
  intervalMinutes.value = parsed.intervalMinutes ?? 5
  intervalPreset.value = INTERVAL_PRESETS.includes(intervalMinutes.value) ? String(intervalMinutes.value) : 'custom'
  const start = splitScheduleDateTime(props.task?.start_at)
  const end = splitScheduleDateTime(props.task?.end_at)
  startDate.value = start.date
  startTime.value = start.time
  endDate.value = end.date
  endTime.value = end.time
  executionMode.value = props.task ? props.task.execution_mode ?? 'instruction' : 'reminder'
  form.workspaceId = props.workspaceSupported ? (props.task?.workspace_id ?? null) : null
  form.filesystemAuthorized = Boolean(props.task?.filesystem_authorized)
  formErr.value = ''
  nextTick(() => { nameRef.value?.focus(); resizePayload() })
}
watch([() => props.show, () => props.task], async ([show, task], _, onCleanup) => {
  let stale = false
  onCleanup(() => { stale = true })
  modelId.value = show && typeof task?.model_id === 'string' ? task.model_id : ''
  availableModels.value = []
  if (!show || !scheduleAccess?.listModels) return
  try {
    const catalog = await scheduleAccess.listModels()
    if (stale) return
    availableModels.value = [
      ...(!props.desktop ? [{ value: 'platform', label: t('chatComposer.defaultModel') }] : []),
      ...catalog.items.map(item => ({ value: item.id, label: item.model })),
    ]
    if (!modelId.value) modelId.value = catalog.defaultId ?? (props.desktop ? '' : 'platform')
  } catch {
    if (!stale) formErr.value = t('scheduleUi.modelUnavailable')
  }
}, { immediate: true })
watch(() => props.show, show => {
  if (!show) return
  resetForm()
})
watch([() => props.show, () => props.imChannels], ([show], _previous, onCleanup) => {
  if (!show) return
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  void loadDeliveryTargets(controller.signal)
})
async function loadDeliveryTargets(signal: AbortSignal) {
  const platforms = destinationPlatforms.value.filter(platform => props.imChannels.includes(platform))
  await Promise.all(platforms.map(async platform => {
    try {
      if (!scheduleAccess?.listDeliveryTargets) return
      const res = await scheduleAccess.listDeliveryTargets(platform)
      if (signal.aborted) return
      deliveryGroups[platform] = res.groups
      privateAvailable[platform] = res.private_available
    } catch {
      if (!signal.aborted) deliveryLoadFailed[platform] = true
    }
  }))
}
function deliveryPlatformLabel(platform: DestinationPlatform) {
  return t(`schedules.${platform}`)
}
function deliveryTargetOptions(platform: DestinationPlatform) {
  const privateLabel = deliveryLoadFailed[platform] ? t('scheduleUi.targetLoadFailed')
    : privateAvailable[platform] ? t('schedules.qqPrivate') : t('schedules.privateUnavailable')
  return buildImTargetOptions(deliveryGroups[platform], deliveryTargets[platform], privateLabel,
    chatId => t('scheduleUi.groupUnavailable', { chatId }))
}
function setDeliveryTarget(platform: DestinationPlatform, value: string) {
  deliveryTargets[platform] = value
}
function resizePayload() {
  const element = payloadRef.value
  if (!element) return
  element.style.height = 'auto'
  const min = 96
  const max = 160
  element.style.height = `${Math.min(max, Math.max(min, element.scrollHeight))}px`
  element.style.overflowY = element.scrollHeight > max ? 'auto' : 'hidden'
}
function selectIntervalPreset(value: number | 'custom') {
  intervalPreset.value = String(value)
  if (value !== 'custom') intervalMinutes.value = value
}
function setRepeatMode(mode: RepeatMode) {
  if (mode === 'once') {
    const fallback = onceDefault()
    if (!startDate.value) startDate.value = fallback.date
    if (!startTime.value) startTime.value = fallback.time
    endDate.value = ''
    endTime.value = ''
  } else if (repeatMode.value === 'once') {
    startDate.value = ''
    startTime.value = ''
  }
  repeatMode.value = mode
}
const weekdayOptions = computed(() => {
  const names = tm('sharedUi.weekdays') as string[]
  const firstDay = prefsStore.calendarWeekStart === 'sunday' ? 0 : 1
  return Array.from({ length: 7 }, (_, offset) => {
    const day = (firstDay + offset) % 7
    return { day, name: names[day] }
  })
})
function toggleWeeklyDay(day: number) {
  const days = new Set(weeklyDays.value)
  if (days.has(day)) days.delete(day)
  else days.add(day)
  weeklyDays.value = [...days]
}
function setStartDate(value: string) {
  startDate.value = value
  if (value && !startTime.value) startTime.value = repeatMode.value === 'interval' ? '09:00' : form.time
}
function setStartTime(value: string) {
  startTime.value = value
  if (value && !startDate.value) startDate.value = todayIso()
}
function setEndDate(value: string) {
  endDate.value = value
  if (value && !endTime.value) endTime.value = '23:59'
}
function setEndTime(value: string) {
  endTime.value = value
  if (value && !endDate.value) endDate.value = todayIso()
}
function clearStart() {
  startDate.value = ''
  startTime.value = ''
}
function clearEnd() {
  endDate.value = ''
  endTime.value = ''
}
function toggleChannel(channel: string, checked: boolean) {
  const channels = new Set(form.channels)
  if (checked) channels.add(channel)
  else channels.delete(channel)
  form.channels = [...channels]
}
function imDeliveryFields() {
  return buildImDeliveryFields(
    Boolean(props.task), initialDeliveryTargets, deliveryTargets, form.channels,
  )
}
function submit() {
  const instruction = executionMode.value === 'instruction'
  if (instruction && scheduleAccess?.listModels && !availableModels.value.some(item => item.value === modelId.value)) {
    formErr.value = t('scheduleUi.chooseRunModel'); return
  }
  if (!form.name.trim()) { formErr.value = t('schedules.nameRequired'); return }
  if (executionMode.value === 'reminder' && !form.payload.trim()) { formErr.value = t('scheduleUi.reminderRequired'); return }
  if (!props.desktop && !form.channels.length) { formErr.value = t('schedules.channelRequired'); return }
  if (repeatMode.value === 'once') {
    const startAt = combineScheduleDateTime(startDate.value, startTime.value)
    if (!startAt) { formErr.value = t('schedules.boundaryIncomplete'); return }
    const startValue = scheduleDateTimeValue(startDate.value, startTime.value)
    if (startValue !== null && startValue <= Date.now()) { formErr.value = t('scheduleUi.onceInPast'); return }
    formErr.value = ''
    emit('save', {
      name: form.name.trim(), payload: form.payload,
      schedule_kind: 'once', cron: null, interval_minutes: null,
      start_at: startAt, end_at: null,
      channels: [...form.channels], enabled: props.task ? props.task.enabled : true,
      ...imDeliveryFields(),
      ...(instruction && modelId.value ? { model_id: modelId.value } : {}),
      execution_mode: executionMode.value,
      workspace_id: executionMode.value === 'instruction' ? form.workspaceId : null,
      filesystem_authorized: executionMode.value === 'instruction' && form.filesystemAuthorized,
    })
    return
  }
  {
    const startAt = combineScheduleDateTime(startDate.value, startTime.value)
    const endAt = combineScheduleDateTime(endDate.value, endTime.value)
    if ((startDate.value || startTime.value) && !startAt) { formErr.value = t('schedules.boundaryIncomplete'); return }
    if ((endDate.value || endTime.value) && !endAt) { formErr.value = t('schedules.boundaryIncomplete'); return }
    const startValue = scheduleDateTimeValue(startDate.value, startTime.value)
    const endValue = scheduleDateTimeValue(endDate.value, endTime.value)
    if (startValue !== null && endValue !== null && endValue < startValue) {
      formErr.value = t('schedules.endBeforeStart')
      return
    }
    formErr.value = ''
    if (repeatMode.value === 'weekly' && !weeklyDays.value.length) {
      formErr.value = t('schedules.weeklyDayRequired')
      return
    }
    const scheduleKind = repeatMode.value === 'interval' ? 'interval' : 'cron'
    emit('save', {
      name: form.name.trim(), payload: form.payload,
      schedule_kind: scheduleKind,
      cron: scheduleKind === 'cron' ? buildCron({ mode: repeatMode.value, time: form.time, weeklyDays: weeklyDays.value }) : null,
      interval_minutes: scheduleKind === 'interval' ? intervalMinutes.value : null,
      start_at: startAt,
      end_at: endAt,
      channels: [...form.channels], enabled: props.task ? props.task.enabled : true,
      ...imDeliveryFields(),
      ...(instruction && modelId.value ? { model_id: modelId.value } : {}),
      execution_mode: executionMode.value,
      workspace_id: executionMode.value === 'instruction' ? form.workspaceId : null,
      filesystem_authorized: executionMode.value === 'instruction' && form.filesystemAuthorized,
    })
  }
}
</script>

<style scoped>
/* 全套表面/边框/选中态消费语义 token（--input-* / --option-* / --action-*），与
   TimeInput.boxed、活动弹窗输入框同一契约，亮暗主题自动适配；
   亮色下这些 token 的原始值与旧硬编码（黑 10% 描边、白 72% 底、品牌紫渐变）几乎一致。 */
.sched-modal { max-height: min(88vh, 820px); min-height: 0; box-sizing: border-box; display: flex; flex-direction: column; --card-actions-inset: var(--space-lg); padding: var(--space-lg) var(--card-actions-inset) 0; }
.sched-form-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: var(--space-xl); flex: 1 1 auto; min-height: 0; }
.sched-column { min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; padding: var(--space-xs) var(--space-sm) var(--space-md) var(--space-xs); }
.sched-mode { margin-bottom: var(--space-md); }
.sched-prompt-column { display: flex; flex-direction: column; }
.divider { height: 1px; background: var(--divider-line); margin: var(--space-xs) 0 var(--space-sm); }
.divider-full { margin-left: 0; margin-right: 0; }
.title-input { width: 100%; box-sizing: border-box; outline: none; font-size: 16px; font-weight: 700; color: var(--text-primary); font-family: var(--font-sans); padding: var(--space-xs) var(--space-md); margin-bottom: var(--space-sm); border: 1px solid transparent; border-radius: var(--radius-xs); background: transparent; transition: background-color 0.15s, border-color 0.15s, box-shadow 0.15s; }

.title-input:hover { background: var(--input-bg-hover); border-color: var(--input-border-hover); }
.title-input:focus { background: var(--input-bg-focus); border-color: var(--input-border-focus); }
.field { display: block; margin-bottom: var(--space-md); }
.field > span { display: block; font-size: 12px; font-weight: 700; color: var(--text-secondary); margin-bottom: var(--space-xs); }
.schedule-model-select,
.schedule-model-select :deep(.select-popup-trigger) { width: 100%; }
.field-heading { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-sm); margin-bottom: var(--space-sm); }
.field-heading > span { font-size: 12px; font-weight: 700; color: var(--text-secondary); }
  .field-heading small { color: var(--content-tertiary); font-size: 11px; text-align: right; }
.workspace-select { display: block; width: 100%; margin-bottom: var(--space-sm); }
.workspace-select :deep(.asel-trigger) { width: 100%; box-sizing: border-box; }
.authorization-field > small { display: block; margin-top: var(--space-xs); color: var(--content-tertiary); font-size: 11px; line-height: 1.45; }
.authorization-field { padding: var(--space-sm) var(--space-sm); border: 1px solid var(--option-border); border-radius: var(--radius-xs); background: var(--option-bg); }
.authorization-field :deep(.app-checkbox) { margin: 0; }
.once-controls { display: grid; grid-template-columns: minmax(0, 1fr) 82px 24px; align-items: center; gap: var(--space-xs); }
.once-controls :deep(.dp-wrap), .once-controls :deep(.time-input) { min-width: 0; }
.once-controls :deep(.dp-input) { min-width: 0; min-height: 34px; padding-left: var(--space-sm); padding-right: var(--space-sm); }
.once-controls :deep(.dp-input span) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.boundary-row { display: grid; grid-template-columns: 58px minmax(0, 1fr); align-items: center; gap: var(--space-sm); margin-top: var(--space-sm); }
.boundary-label { color: var(--text-secondary); font-size: 12px; white-space: nowrap; }
.boundary-controls { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) 82px 24px; align-items: center; gap: var(--space-xs); }
.boundary-controls :deep(.dp-wrap) { min-width: 0; }
.boundary-controls :deep(.dp-input) { min-width: 0; min-height: 34px; padding-left: var(--space-sm); padding-right: var(--space-sm); }
.boundary-controls :deep(.dp-input span) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.boundary-controls :deep(.time-input) { min-width: 0; }
/* 面与前景跟 DateSpanPicker 的清除键（adoption/date-picker.css 的 .drp-clear）同源
   （--option-bg / --option-bg-hover + --content-*），过渡也要走 hover 时长令牌，否则
   这一颗会瞬跳。清除符必须是居中盒里的 <Icon>：× 字形在当前字体的
   ascent/descent 20/5 下，墨迹中心比 24px 盒中心高 2.4px，改 font-size/line-height
   都对不齐。 */
.boundary-clear { width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%; background: var(--option-bg); color: var(--content-secondary); cursor: pointer; display: flex; align-items: center; justify-content: center; transition: color var(--hover-motion-control), background-color var(--hover-motion-control); }
.boundary-clear:hover { background: var(--option-bg-hover); color: var(--content-primary); }
.field input[type=text], .field input:not([type]), .field textarea, .field select, .field input[type=number] { width: 100%; box-sizing: border-box; padding: var(--space-sm) var(--space-md); border: 1px solid var(--input-border); border-radius: var(--radius-xs); background: var(--input-bg); font-size: 13px; font-family: var(--font-sans); color: var(--text-primary); outline: none; transition: border-color 0.15s, box-shadow 0.15s; }
.field input:focus, .field textarea:focus, .field select:focus { border-color: var(--input-border-focus); }
.reminder-field { display: flex; flex: 1 1 auto; flex-direction: column; min-height: 0; }
.reminder-field textarea { flex: 1 1 auto; min-height: 96px; max-height: none; resize: none; line-height: 1.6; overflow-y: hidden; }
.repeat-tabs { display: flex; gap: var(--space-xs); }
.repeat-tab { flex: 1; height: 34px; padding: 0; display: flex; align-items: center; justify-content: center; border-radius: var(--radius-xs); border: 1px solid var(--option-border); background: var(--option-bg); font-size: 13px; font-family: var(--font-sans); color: var(--option-fg); cursor: pointer; transition: all 0.15s; text-align: center; }
.repeat-tab:hover { border-color: var(--option-border-hover); }
.repeat-tab.on { background: var(--action-primary-bg); color: var(--content-on-accent); border-color: transparent; }
.weekly-days { display: flex; gap: var(--option-gap); margin-top: var(--space-sm); }
.weekly-days .repeat-tab { height: 30px; font-size: 12px; }
.time-field input { height: 34px; padding-top: var(--space-sm); padding-bottom: var(--space-sm); text-align: center; line-height: normal; font-size: 13px; }
.interval-presets { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: var(--option-gap); margin-top: var(--space-sm); }
.interval-preset { width: 100%; min-width: 0; height: 34px; padding: 0; border-radius: var(--radius-xs); border: 1px solid var(--option-border); background: var(--option-bg); color: var(--option-fg); font-size: 12px; font-family: var(--font-sans); cursor: pointer; transition: all 0.15s; }
.interval-preset:hover { border-color: var(--option-border-hover); }
.interval-preset.on { color: var(--content-on-accent); border-color: transparent; background: var(--action-primary-bg); }
.chans { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: var(--option-gap); }
.chans :deep(.app-checkbox) { min-width: 0; }
.chans :deep(.app-checkbox__label) { min-width: 0; white-space: normal; flex-wrap: wrap; }
.channel-unavailable-note { flex: 1 1 100%; min-width: 0; color: var(--content-tertiary); font-size: 10px; line-height: 1.3; }
.im-delivery-field {
  display: flex; flex-direction: column; gap: var(--space-xs); min-width: 0; margin-top: var(--space-sm);
  color: var(--content-secondary); font-size: 12px; line-height: 1.45;
}
.im-delivery-field > span { display: block; min-width: 0; line-height: 1.45; }
.im-delivery-field :deep(.select-popup) { display: block; }
.im-delivery-field :deep(.select-popup-trigger) { width: 100%; box-sizing: border-box; }
:global(.im-target-popup) { max-height: 260px; overflow-y: auto; }
.form-err { color: var(--status-danger); font-size: 12px; margin-bottom: var(--space-sm); }
.modal-actions.app-card-actions { display: flex; justify-content: flex-end; gap: var(--space-xs); align-items: center; margin-top: var(--space-xs); }
.modal-actions > button { width: 64px; min-height: 34px; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; }
@media (max-width: 760px) {
  .sched-form-grid { grid-template-columns: minmax(0, 1fr); gap: var(--space-sm); overflow-y: auto; overscroll-behavior: contain; }
  .sched-column { min-height: auto; overflow: visible; padding: 0; }
  .sched-prompt-column { display: block; }
}
@media (max-width: 460px) {
  .sched-modal { --card-actions-inset: var(--space-md); padding-block-start: var(--space-md); }
  .boundary-row { grid-template-columns: 1fr; gap: var(--space-xs); }
  .boundary-controls { grid-template-columns: minmax(0, 1fr) 78px 24px; }
  .field-heading { display: block; }
  .field-heading small { display: block; margin-top: var(--space-xs); text-align: left; }
}
</style>

<style scoped src="../../../components/common/controls/model-menu.css"></style>
