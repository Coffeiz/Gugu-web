<template>
  <template v-if="access">
    <button type="button" class="calendar-entry" aria-haspopup="dialog" @click="openManager">
      <Icon name="navigation.calendar" :size="18" />
      <span class="calendar-entry-text">管理日历</span>
      <Icon name="action.next" :size="14" class="calendar-entry-arrow" />
    </button>
    <BaseModal :show="show" width="480px" background="var(--surface-card-solid)" teleport-to="body" @close="show = false">
    <section class="external-calendar" aria-label="外部日历">
      <h2>外部日历</h2>
      <p v-if="provider === null" class="calendar-hint">选择要连接的日历来源</p>
      <div v-if="provider === null" class="calendar-providers" aria-label="日历来源">
        <ProviderOption @choose="provider = 'google'">
          <template #icon>
          <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
            <path fill="#4285f4" d="M43.6 24.5c0-1.4-.1-2.7-.4-4H24v7.6h11a9.4 9.4 0 0 1-4.1 6.2v5h6.6c3.9-3.6 6.1-8.7 6.1-14.8Z"/>
            <path fill="#34a853" d="M24 44c5.5 0 10.1-1.8 13.5-4.7l-6.6-5c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8V33A20 20 0 0 0 24 44Z"/>
            <path fill="#fbbc05" d="M12.6 27.9a12 12 0 0 1 0-7.8V15H5.8a20 20 0 0 0 0 18Z"/>
            <path fill="#ea4335" d="M24 11.7c3 0 5.7 1 7.8 3.1l5.8-5.8A19 19 0 0 0 24 4 20 20 0 0 0 5.8 15l6.8 5.1c1.6-4.8 6.1-8.4 11.4-8.4Z"/>
          </svg>
          </template>
          Google 日历
        </ProviderOption>
        <ProviderOption @choose="provider = 'ics'">
          <template #icon><Icon name="navigation.calendar-add" :size="18" /></template>
          其他日历
        </ProviderOption>
        <ProviderOption v-if="eventKitEnabled" @choose="provider = 'eventkit'">
          <template #icon><Icon name="navigation.calendar" :size="18" /></template>
          Apple 系统日历
        </ProviderOption>
      </div>
      <div v-else class="calendar-selected-provider">
        <Icon :name="provider === 'google' ? 'navigation.calendar' : 'navigation.calendar-add'" :size="18" />
        <strong>{{ provider === 'google' ? 'Google 日历' : provider === 'eventkit' ? 'Apple 系统日历' : '其他日历' }}</strong>
        <ActionButton fit variant="secondary" type="button" :disabled="busy" @click="changeProvider">更换</ActionButton>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <section v-if="provider === 'google'" class="calendar-group">
        <p v-if="!googleEnabled" class="calendar-hint">当前环境尚未启用 Google 授权。</p>
        <button type="button" class="calendar-primary" :disabled="busy || !googleEnabled" @click="run(authorize)">连接 Google 日历</button>
      </section>
      <section v-if="provider === 'eventkit'" class="calendar-group">
        <button type="button" class="calendar-primary" :disabled="busy" @click="run(connectEventKit)">连接系统日历</button>
      </section>
      <p v-if="provider === 'ics'" class="calendar-hint">Apple 日历、滴答清单等来源可使用其提供的 ICS 订阅链接。</p>
      <p v-if="provider === 'ics' && !icsEnabled" class="calendar-hint">当前环境尚未启用 ICS 订阅。</p>
      <form v-if="provider === 'ics' && icsEnabled" class="calendar-group" @submit.prevent="run(subscribe)">
        <h3>ICS 订阅</h3>
        <span :id="feedLabelId" class="calendar-field-title">订阅名称</span>
        <input v-model="feedLabel" class="form-input" :aria-labelledby="feedLabelId" required maxlength="120" :disabled="busy" />
        <span :id="feedUrlId" class="calendar-field-title">ICS 订阅地址</span>
        <input v-model="feedUrl" class="form-input" :aria-labelledby="feedUrlId" type="password" required maxlength="4096" autocomplete="off" :disabled="busy" />
        <button type="submit" class="calendar-primary" :disabled="busy">添加 ICS 订阅</button>
      </form>
      <CalendarIcsImport v-if="show && provider === 'ics'" :import-ics="access.importIcs" />
      <section v-for="account in provider === null ? connections : []" :key="account.id" class="calendar-group">
        <h3>{{ account.label }}</h3>
        <div class="calendar-actions">
          <button v-if="account.provider !== 'ics'" type="button" :disabled="busy" @click="run(() => loadCalendars(account.id, true))">选择日历</button>
          <button type="button" :disabled="busy" @click="disconnect(account.id)">{{ account.provider === 'ics' ? '取消订阅' : '断开' }}</button>
        </div>
        <template v-for="calendar in calendars[account.id]?.available" :key="calendar.id">
          <button v-if="!calendars[account.id]?.selected.some(item => item.calendar_id === calendar.id)"
            type="button" :disabled="busy" @click="run(() => select(account.id, calendar.id))">
            同步 {{ calendar.label }}
          </button>
        </template>
        <section v-for="calendar in calendars[account.id]?.selected" :key="calendar.calendar_id" class="calendar-source">
          <strong v-if="account.provider !== 'ics'">{{ calendar.label }}</strong>
          <span v-if="calendar.synced_at" class="calendar-hint">上次同步：{{ new Date(calendar.synced_at).toLocaleString() }}</span>
          <button type="button" :disabled="busy" @click="run(() => refresh(account.id, calendar.calendar_id))">立即同步</button>
          <ul>
            <li v-for="event in dayEvents(account.id, calendar.calendar_id)" :key="event.id">
              <details>
                <summary>{{ event.title }}</summary>
                <div>{{ timeLabel(event.start) }} → {{ timeLabel(event.end) }}</div>
                <div v-if="event.location">{{ event.location }}</div>
                <p v-if="event.description">{{ event.description }}</p>
              </details>
            </li>
          </ul>
        </section>
      </section>
      <p v-if="busy" role="status">正在读取日历…</p>
    </section>
    </BaseModal>
  </template>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import type { ExternalCalendarEvent } from '@/api/calendar'
import { calendarSyncAccessKey, type CalendarSyncAccess } from '@/services/calendarSyncAccess'
import { browserDayKey } from '@/utils/dateAttribution'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { useLiveStore } from '@/stores/live'
import BaseModal from '@/components/common/overlays/BaseModal.vue'
import Icon from '@/components/common/icons/Icon.vue'
import ProviderOption from '@/components/common/controls/ProviderOption.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import { externalEventRows } from '../domain/externalEvents'
import type { CalendarRenderItem } from '../domain/calendarTypes'

import CalendarIcsImport from './CalendarIcsImport.vue'

const props = defineProps<{ date?: string | null }>()
const access = inject(calendarSyncAccessKey)
const api = access?.api
const live = useLiveStore()
const connections = ref<Awaited<ReturnType<CalendarSyncAccess['api']['connections']>>>([])
const calendars = ref<Record<string, Awaited<ReturnType<CalendarSyncAccess['api']['calendars']>>>>({})
const mirrors = ref<Record<string, ExternalCalendarEvent[]>>({})
const emit = defineEmits<{ events: [items: CalendarRenderItem[]] }>()
const projected = computed(() => Object.entries(calendars.value).flatMap(([id, model]) =>
  model.selected.flatMap(calendar => {
    const identity = key(id, calendar.calendar_id)
    return externalEventRows(mirrors.value[identity] ?? [], calendar.label, identity)
  })))
watch(projected, items => emit('events', items))
const busy = ref(false)
const enabled = ref(false)
const googleEnabled = ref(false)
const icsEnabled = ref(false)
const eventKitEnabled = ref(false)
const feedLabel = ref('')
const feedUrl = ref('')
const show = ref(false)
const provider = ref<'google' | 'ics' | 'eventkit' | null>(null)
const feedLabelId = useId()
const feedUrlId = useId()
const error = ref('')
let refreshPending = false
let unsubscribeChanged: (() => void) | undefined

const key = (connectionId: string, calendarId: string) => JSON.stringify([connectionId, calendarId])
const day = (time: ExternalCalendarEvent['start']) => 'date' in time ? time.date : browserDayKey(new Date(time.dateTime))
const timeLabel = (time: ExternalCalendarEvent['start']) => 'date' in time ? time.date : new Date(time.dateTime).toLocaleString()

function dayEvents(connectionId: string, calendarId: string) {
  const date = props.date
  if (!date) return []
  return (mirrors.value[key(connectionId, calendarId)] ?? []).filter(event => {
    const endDay = day(event.end)
    const exclusiveEnd = 'date' in event.end || new Date(event.end.dateTime).getHours() === 0 &&
      new Date(event.end.dateTime).getMinutes() === 0 && endDay !== day(event.start)
    return day(event.start) <= date && (exclusiveEnd ? endDay > date : endDay >= date)
  })
}

async function run(action: () => Promise<void>) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try { await action() }
  catch (reason) { error.value = reason instanceof Error ? reason.message : '外部日历操作失败' }
  finally {
    busy.value = false
    if (refreshPending) {
      refreshPending = false
      void run(loadMirrors)
    }
  }
}

async function loadMirror(connectionId: string, calendarId: string) {
  if (!api) return
  const events: ExternalCalendarEvent[] = []
  const visited = new Set<string>()
  let after: string | undefined
  for (;;) {
    const page = await api.events(connectionId, calendarId, after)
    events.push(...page.events)
    if (!page.nextPage) break
    if (visited.has(page.nextPage) || visited.size >= 200) throw new Error('外部日历事件分页异常')
    visited.add(page.nextPage)
    after = page.nextPage
  }
  mirrors.value[key(connectionId, calendarId)] = events
}

async function loadMirrors() {
  for (const [id, model] of Object.entries(calendars.value)) {
    if (model.selected.length) await loadCalendars(id)
  }
}

async function loadCalendars(id: string, discover = false) {
  if (!api) return
  const model = await api.calendars(id, discover)
  if (!discover) model.available = calendars.value[id]?.available ?? []
  calendars.value[id] = model
  for (const calendar of model.selected) await loadMirror(id, calendar.calendar_id)
}

async function select(id: string, calendarId: string) {
  if (!api) return
  await api.select(id, calendarId)
  await loadCalendars(id)
}

async function refresh(id: string, calendarId: string) {
  if (!api) return
  await api.refresh(id, calendarId)
  await loadCalendars(id)
}

let lastForegroundRefresh = 0
async function refreshStaleCalendars() {
  if (!api || !enabled.value || !access?.refreshOnFocus || Date.now() - lastForegroundRefresh < 15 * 60_000) return
  lastForegroundRefresh = Date.now()
  for (const [id, model] of Object.entries(calendars.value)) {
    for (const calendar of model.selected) {
      if (calendar.synced_at && Date.now() - Date.parse(calendar.synced_at) < 15 * 60_000) continue
      try { await api.refresh(id, calendar.calendar_id) }
      catch { continue }
      await loadMirror(id, calendar.calendar_id)
    }
  }
}

const onFocus = () => {
  if (enabled.value && access?.refreshOnFocus && !busy.value) void run(refreshStaleCalendars)
}

async function disconnect(id: string) {
  if (!api) return
  const title = connections.value.find(item => item.id === id)?.provider === 'ics' ? '取消订阅' : '断开日历'
  if (!await confirmDialog({ title, message: '此操作会清除咕咕中的外部日历副本。', confirmText: title, tone: 'danger' })) return
  await run(async () => {
    await api.disconnect(id)
    for (const calendar of calendars.value[id]?.selected ?? []) delete mirrors.value[key(id, calendar.calendar_id)]
    delete calendars.value[id]
    connections.value = connections.value.filter(item => item.id !== id)
  })
}

async function subscribe() {
  if (!access?.subscribeFeed) return
  const { id } = await access.subscribeFeed(feedLabel.value.trim(), feedUrl.value.trim())
  feedUrl.value = ''
  feedLabel.value = ''
  connections.value = await access.api.connections()
  await loadCalendars(id)
  provider.value = null
}

async function connectEventKit() {
  if (!access?.authorizeEventKit) return
  const { id } = await access.authorizeEventKit()
  await loadConnections()
  await loadCalendars(id, true)
  provider.value = null
}

function changeProvider() {
  provider.value = null
  error.value = ''
}

function openManager() {
  changeProvider()
  show.value = true
}

async function authorize() {
  if (!access) return
  const { authorizationUrl } = await access.api.authorize()
  if (authorizationUrl) await access.openAuthorization(authorizationUrl)
  else {
    await loadConnections()
    provider.value = null
  }
}

async function loadConnections() {
  if (!api) return
  connections.value = await api.connections()
  for (const account of connections.value) await loadCalendars(account.id)
}

function onSyncChanged() {
  if (!enabled.value) return
  if (busy.value) refreshPending = true
  else void run(loadMirrors)
}

onMounted(() => {
  if (!access) return
  unsubscribeChanged = access.onChanged?.(onSyncChanged)
  const { api } = access
  void run(async () => {
    const status = await api.status()
    googleEnabled.value = status.google
    icsEnabled.value = status.ics === true && !!access.subscribeFeed
    eventKitEnabled.value = status.eventkit === true && !!access.authorizeEventKit
    enabled.value = googleEnabled.value || icsEnabled.value || eventKitEnabled.value
    if (!enabled.value) return
    const authorization = access.consumeAuthorization()
    if (authorization) {
      provider.value = 'google'
      show.value = true
      const { state, code } = authorization
      if (!code) throw new Error('Google 日历授权未完成')
      await api.complete(code, state)
      provider.value = null
    }
    await loadConnections()
    await refreshStaleCalendars()
  })
  if (access.refreshOnFocus) window.addEventListener('focus', onFocus)
})
onUnmounted(() => {
  unsubscribeChanged?.()
  window.removeEventListener('focus', onFocus)
})

watch(() => live.rev.calendar, onSyncChanged)
</script>

<style scoped>
.external-calendar {
  padding: var(--space-lg);
  max-height: 75vh;
  overflow: auto;
}
.external-calendar h2 { margin: 0 0 var(--space-md); font-size: var(--font-size-lg); }
.calendar-providers { display: grid; gap: var(--option-gap); }
.calendar-selected-provider {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  padding: var(--space-sm);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs);
  background: var(--surface-soft);
}
.calendar-selected-provider strong { flex: 1; min-width: 0; font-size: var(--font-size-sm); }
.calendar-group button:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.calendar-hint { margin-block: var(--space-sm); font-size: var(--font-size-xs); color: var(--text-secondary); }
.calendar-group h3 { margin: 0; font-size: var(--font-size-xs); color: var(--text-secondary); font-weight: 600; overflow-wrap: anywhere; }
.calendar-group button, .calendar-entry {
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xs);
  background: var(--control-bg);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
  cursor: pointer;
}
.calendar-entry {
  width: 100%;
  display: flex;
  align-items: center;
  text-align: start;
  gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md);
  margin-bottom: var(--space-md);
  background: var(--surface-card-solid);
  transition:
    background-color var(--hover-motion-control),
    border-color var(--hover-motion-control),
    color var(--hover-motion-control),
    transform var(--hover-motion-control);
}
.calendar-entry-text { flex: 1; min-width: 0; font-weight: 600; }
.calendar-entry-arrow { color: var(--text-secondary); }
.external-calendar .calendar-primary {
  min-height: 40px;
  padding: var(--space-sm) var(--space-md);
  font-weight: 600;
  background: var(--action-primary);
  color: var(--content-on-accent);
  transition: background-color .15s, border-color .15s;
}
.external-calendar .calendar-primary:hover:enabled { background: var(--action-primary-hover); }
.external-calendar .calendar-primary:disabled {
  background: var(--surface-soft);
  color: var(--text-secondary);
  opacity: 1;
}
.calendar-entry:active { transform: translateY(1px); }
.calendar-entry:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .calendar-entry { transition: none; }
  .calendar-entry:active { transform: none; }
}
.external-calendar button:disabled { opacity: .55; cursor: default; }
.calendar-group, .calendar-source { display: grid; gap: var(--space-xs); margin-top: var(--space-sm); }
.calendar-group + .calendar-group { border-block-start: 1px solid var(--content-divider); padding-block-start: var(--space-sm); }
.calendar-actions { display: flex; flex-wrap: wrap; gap: var(--space-xs); }
.calendar-source ul { margin: 0; padding-inline-start: var(--space-xl); }
.calendar-source p { overflow-wrap: anywhere; white-space: pre-wrap; }
.calendar-field-title { font-size: var(--font-size-sm); color: var(--content-secondary); font-weight: var(--font-weight-semibold); }
.calendar-group input {
  min-width: 0;
  padding: var(--space-xs) var(--space-sm);
  border-radius: var(--input-radius);
}
</style>
