<template>
  <!-- 迷你播放器 -->
  <GuguChatMiniPlayer
    :visible="!!audioStore.file && (miniPinned || open)"
    :style="miniPlayerStyle" :bars-playing="audioPlaying" :wave-bars="audioBars"
    :file-name="audioStore.file ? `${audioStore.file.displayName}.${audioStore.file.ext?.toLowerCase()}` : ''"
    :playlist="audioStore.playlist" :current-track-id="audioTrackKey(audioStore.file)"
    :pinned="miniPinned" @update:pinned="miniPinned = $event"
    :current="audioCurrent" :duration="audioDuration" :seek-pct="audioSeekPct"
    :playing="audioPlaying" :muted="audioMuted" :volume="audioVolume"
    :playback-mode="audioStore.playbackMode" :on-cycle-playback-mode="audioStore.cyclePlaybackMode"
    :fmt-time="fmtTime" :on-stop="audioStop" :on-start-drag="audioStartDrag"
    :on-toggle="audioToggle" :on-toggle-mute="audioToggleMute" :on-set-volume="audioSetVolume"
    :on-previous="audioStore.previousTrack" :on-next="audioStore.nextTrack"
    :on-select-track="selectAudioTrack" @load-playlist-durations="audioStore.loadPlaylistDurations"
  />

  <audio
    ref="audioEl"
    :crossorigin="audioStore.blobUrl?.startsWith('gugu-desktop://') ? 'anonymous' : undefined"
    :src="audioStore.blobUrl ?? undefined"
    @timeupdate="audioCurrent = audioEl?.currentTime ?? 0"
    @durationchange="onAudioDurationChange"
    @play="onAudioPlay"
    @pause="onAudioPause"
    @ended="onAudioEnded"
    @canplay="onCanPlay"
  />

  <FilesystemAuthorizationDialog
    :show="sessionAuthorization.open.value"
    :busy="sessionAuthorization.busy.value"
    subject-type="session"
    :subject-name="currentSessionTitle"
    @close="sessionAuthorization.close"
    @confirm="confirmSessionAuthorization"
  />

  <!-- 悬浮球 -->
  <GuguChatFab
    v-if="!standalone && !hideFab" ref="fabRef" :drag-fab="dragFab"
    :ripple-active="rippleActive" :fab-z="fabZ"
    :has-audio-file="!!audioStore.file" :spinning-back="spinningBack"
    :fab-jumping="fabJumping" :audio-playing="audioPlaying"
    @click="toggleOpen"
  />

  <!-- 聊天窗口（单一元素，小/大状态通过位置过渡）。窗口外壳/标题栏/消息列表/输入框
       收在 GuguChatWindow.vue；扫码绑定弹窗与侧边栏通过插槽填充（ref 由本组件持有，
       供 useChatImConnect 使用）。 -->
  <Transition name="chat-open" :css="!chatHandoff" @after-enter="onChatEntered" @after-leave="onChatLeft" @leave-cancelled="chatClosing = false">
    <GuguChatWindow
      v-if="open || chatClosing"
      v-show="open"
      :inert="!open"
      ref="windowRef"
      @click.capture="onChatMailLink"
      :class="{ 'chat-window--standalone': standalone, 'chat-window--compact': !standalone && !expanded }"
      :tabindex="standalone ? -1 : undefined"
      :window-style="standalone ? { zIndex: chatZ } : windowStyle" :expanded="expanded" :resizing="resizing"
      :owner-z="chatZ"
      :streaming="streaming" :can-stop-run="sessions.some(session => session.id === sessionId && session.isRunning)"
      :is-chat-dragging="isChatDragging" :drop-files-as-references="!!referenceDroppedFile"
      :automatic-mode-enabled="automaticModeEnabled"
      :automatic-mode-available="automaticModeButtonVisible"
      :automatic-mode-saving="automaticModeSaving"
      :on-toggle-automatic-mode="toggleAutomaticMode"
      :current-session-title="currentSessionTitle"
      :current-session-workspace-name="currentSessionWorkspaceName"
      :workspace-access="workspaceAccess"
      @workspace-change="updateSessionWorkspace"
      :current-session-goal-active="currentSessionGoalActive"
      :current-session-goal-status="currentSessionGoalStatus"
      :filesystem-authorized="sessionFilesystemAuthorized"
      :filesystem-authorization-enabled="currentSessionFilesystemAuthorizationEnabled"
      :session-id="sessionId" :pin-access="pinAccess ?? (badgeAuth.user ? agentApi.pins : undefined)" :pin-account-key="pinAccountKey"
      v-model:pin-scroll-top="pinScrollTop" :on-reveal-pin="(id, eventId) => conversation._revealMessage(id, eventId)"
      :interaction-answer-mode="interactionAnswerMode"
      :presence-kind="presenceKind" :presence-text="presenceText" :presence-title="presenceTitle"
      :messages="messages" :is-group-session="isGroupSession"
      :copied-id="copiedId" :voice-playing-id="voicePlayingId" :voice-bars="voiceBars"
      :status-kind="statusKind" :status-typed="statusTyped"
      :session-settling="sessionSettling"
      :history-state="historyState" :on-load-history="loadOlderHistory"
      :pending-queue="visiblePendingQueue" @remove-queued="removeQueued" @steer-queued="steerQueued" :on-change-queued="changeQueued" :queue-draft-loading="queueDraftLoading" @edit-queued="editQueuedMessage"
      :input-text="queueDraftPreview?.text ?? inputText" @update:input-text="!queueDraftPreview && (inputText = $event)"
      :references="queueDraftPreview?.references ?? inputReferences" @update:references="!queueDraftPreview && (inputReferences = $event)"
      :pending-att="queueDraftPreview?.attachments ?? pendingAtt" :att-uploading="attUploading"
      :recording="recording" :record-secs="recordSecs" :vw="vw"
      :voice-input-available="voiceInputAvailable"
      :on-remove-att="removeAtt"
      :on-start-record="startRecord" :on-cancel-record="cancelRecord" :on-stop-record="stopRecord"
      :on-file-picked="onFilePicked" :on-paste="onPaste"
      :on-send="onChatSend" :on-stop-streaming="stopStreaming"
      :on-copy="copyMsg" :on-toggle-voice="toggleVoice"
      :on-open-file="openFileFromChat" :on-download="downloadFile" :on-action-click="onChatActionClick"
      :on-interaction-select="onInteractionSelect"
      :on-interaction-text-submit="onInteractionTextSubmit"
      :on-secret-submit="onSecretSubmit"
      :on-secret-cancel="onSecretCancel"
      :on-reference-click="onReferenceClick"
      :on-prompt-connect="promptConnectIM"
      :on-filesystem-authorization="toggleSessionAuthorization"
      :on-rename-session="renameSession"
      :on-enter-expanded="enterExpanded" :on-exit-expanded="exitExpanded"
      :on-close="closeChat" :on-raise-chat="raiseChat"
      :on-drag-enter="onChatDragEnter" :on-drag-over="onChatDragOver"
      :on-drag-leave="onChatDragLeave" :on-drop="onChatDrop"
    >
      <!-- 扫码绑定 IM 弹窗：咕咕回复里点 [扫码绑定…](gugu://bind-im/<platform>) 按钮触发，复用现有连接 API -->
      <template #bind-dialog>
        <GuguChatBindDialog
          ref="bindDialogRef"
          :open="chatBind.open" :label="chatBind.label" :hint="chatBind.hint" :err="chatBind.err"
          @close="closeChatBind"
        />
      </template>

      <!-- 侧边栏（仅大窗） -->
      <template #sidebar>
        <GuguChatSidebar
          v-if="expanded" ref="sidebarRef"
          :im-platforms="imPlatformOptions" :im-open="imOpen" :im-highlight="imHighlight"
          :bots-of="botsOf" :im-sessions-of="imSessionsOf"
          :web-sessions="webSessions" :session-id="sessionId"
          :sessions-loading="sessionsLoading" :sessions-load-failed="sessionsLoadFailed" :on-retry-sessions="fetchSessions"
          :session-badges="webSessionBadges"
          :connect="connect" :connect-hint="connectHint" :connect-err="connectErr" :connecting="connecting"
          :telegram-token-dialog-open="telegramTokenDialogOpen"
          :telegram-connecting="telegramConnecting"
          :telegram-connect-error="telegramConnectError"
          :telegram-binding-step="telegramBindingStep"
          :on-open-telegram-token-dialog="openTelegramTokenDialog"
          :on-close-telegram-token-dialog="closeTelegramTokenDialog"
          :on-submit-telegram-token="submitTelegramToken"
          :on-toggle-platform="toggleImPlatform" :on-set-connect-canvas="setConnectCanvas"
          :on-start-im-connect="startImConnect" :on-cancel-im-connect="cancelImConnect"
          :on-load-session="selectSidebarSession" :on-delete-session="deleteSession" :on-new-session="newSession"
          :on-rename-session="renameSession"
        />
      </template>
    </GuguChatWindow>
  </Transition>
</template>

<script setup lang="ts">
import { subscribeModelConfigChanged } from '@/services/modelConfigEvents'
let stopModelConfigRefresh: (() => void) | undefined
import { selectionDraftEvent, type SelectionDraft } from '../selection/selectionDraft'
import { mailRecipientFromClick } from '@/api/mailLinks'
import type { ChatHttpStreamAccess } from './conversation/chatHttpStream'
import type { ChatInteractionAccess } from './interactions/chatInteractionAccess'
import { ref, shallowReactive, shallowRef, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { audioTrackKey, useAudioStore } from '@/stores/audio'
import type { AudioTrack } from '@/stores/audio'
import { useUiStore } from '@/stores/ui'
import { usePreferencesStore } from '@/stores/preferences'
import { agentApi, filesApi, workspacesApi } from '@/services/api'
import GuguChatFab from './window/GuguChatFab.vue'
import GuguChatDropOverlay from './window/GuguChatDropOverlay.vue'
import { animateSourceReturn, useRuntimeReferenceResolver } from './composer/chatRuntimeReference'
import GuguChatMiniPlayer from './audio/GuguChatMiniPlayer.vue'
import GuguChatSidebar from './sessions/GuguChatSidebar.vue'
import GuguChatBindDialog from './im/GuguChatBindDialog.vue'
import GuguChatWindow from './window/GuguChatWindow.vue'
import FilesystemAuthorizationDialog from '@/components/common/filesystem/FilesystemAuthorizationDialog.vue'
import { PERSONAL_WORKSPACE_ID } from '@gugu/core/agent/commands/menu'
import { resolveWorkspaceChatCommand, type ResolveChatCommand } from './composer/chatCommands'
import { CHAT_REF_ACCEPTS, CHAT_REF_FAB_SURFACE_ID, findPendingTextInteractionId, type ChatMessage, type ChatFile, type ChatReference, type QueuedMessagePayload, type ImPlatformKey } from './chatTypes'
import { runtime } from '@/interaction/runtime'
import { useRuntimeAction } from '@/interaction/runtime/vue'
import { useChatAudio } from './audio/useChatAudio'
import { useChatAttachments, type DraftAttachmentTarget } from './composer/useChatAttachments'
import { useChatActions } from './conversation/useChatActions'
import { useChatInteractionResponses } from './interactions/useChatInteractionResponses'
import { useChatMessageActions } from './messages/useChatMessageActions'
import type { ReadHistoryThroughMessage } from './sessions/sessionMessageSync'
import type { ConversationPin, ConversationPinCommand } from '@gugu/core/agent-sessions'
import { useChatConversation, type ChatConversationAccess, type ChatGreetingAccess } from './conversation/useChatConversation'
import { useWebSessionBadges } from './sessions/useWebSessionBadges'
import { useAuthStore } from '@/stores/auth'
import { runChatNavigation } from './sessions/chatNavigation'
import { restoreStartupSession } from './sessions/sessionLifecycle'
import { useChatImConnect, type ChatImAccess } from './im/useChatImConnect'
import { useChatWindow } from './window/useChatWindow'
import { useChatFilesystemAuthorization } from './sessions/useChatFilesystemAuthorization'
import { useChatObjectNavigation } from './messages/useChatObjectNavigation'
import { showAppError } from '@/composables/core/useAppToast'
import { createDraftQueueRecovery } from './queue/useChatQueue'
const { t } = useI18n()
const router = useRouter()

const audioStore    = useAudioStore()
const uiStore       = useUiStore()
const preferencesStore = usePreferencesStore()
const automaticModeGlobalEnabled = ref(false)
const automaticModeStatusLoaded = ref(false)
const automaticModeSaving = ref(false)
const localAutomaticMode = ref(false)
const automaticModeEnabled = computed(() => props.automaticModeAccess ? localAutomaticMode.value : preferencesStore.automaticModeEnabled)
const automaticModeButtonVisible = computed(() =>
  (props.automaticModeAccess || preferencesStore.loaded) && automaticModeStatusLoaded.value && automaticModeGlobalEnabled.value,
)

async function refreshAutomaticMode() {
  if (props.automaticModeAccess) {
    const value = await props.automaticModeAccess.read()
    if (!automaticModeSaving.value) localAutomaticMode.value = value
    automaticModeGlobalEnabled.value = true
    return
  }
  const refreshed = await preferencesStore.refreshAutomaticModeEnabled()
  if (refreshed) preferencesStore.notifyAutomaticModeChanged()
}

async function toggleAutomaticMode() {
  if (!automaticModeButtonVisible.value || automaticModeSaving.value || chatCommandRunning) return
  automaticModeSaving.value = true
  try {
    if (props.automaticModeAccess)
      localAutomaticMode.value = await props.automaticModeAccess.write(!localAutomaticMode.value)
    else await preferencesStore.saveAutomaticModeEnabled(!preferencesStore.automaticModeEnabled)
  } catch {
    showAppError(t('chatUi.networkError'))
  } finally {
    automaticModeSaving.value = false
  }
}

// 顶栏全局搜索点「对话」结果 / 笔记里点「@对话」引用卡片：打开聊天面板并切到该会话。
// 不强制展开大窗——默认保持小窗，用户已经开着大窗才维持大窗；对话引用现在锚定的是
// 具体一条消息（见 useMindRefActions.ts），靠 _flashChatMessage 在消息列表里定位闪烁，
// 小窗一样看得见，不需要靠「大窗侧边栏 .active 高亮」这条路。
watch(() => uiStore.pendingChatNavigation, (request) => {
  if (!request) return
  void runChatNavigation(request, {
    isCurrent: uiStore.isCurrentChatNavigation,
    open: () => { open.value = true },
    // 窗口使用 v-if；首次打开时先等消息列表挂载，再等待可能进行中的启动恢复结算。
    mount: () => nextTick(),
    loadSession: (id) => conversation.loadSession(id),
    waitForSessionSettlement: (id) => conversation.waitForSessionSettlement(id),
    waitForStableScrollLayout: () => conversation.waitForStableScrollLayout(),
    currentSessionId: () => sessionId.value,
    clear: uiStore.clearChatNavigation,
    reveal: (id) => conversation._revealMessage(id),
    flash: (id) => conversation._flashChatMessage(id),
    showUnavailable: () => showAppError(t('chatUi.messageUnavailable')),
  })
})

// gugu:// 协议链接（复制代码/绑定 IM/打开文件）+ 工具完成后的前端刷新通知，收在 useChatActions。
const { refreshAfterTools, onChatActionClick } = useChatActions({
  router,
  onBindPlatform: (platform) => openChatImBind(platform),
  onOpenObject: (type, id) => { void openChatObject(type, id) },
  onOpenSkill: (skillId) => { void router.push({ path: '/skills', query: { skill: skillId } }) },
})
const fabRef        = ref<InstanceType<typeof GuguChatFab> | null>(null)
const rippleActive  = ref(false)
const spinningBack = ref(false)
let rippleTimeout: ReturnType<typeof setTimeout> | null = null

// 悬浮球在聊天窗口关闭时仍接收可引用卡片。它使用独立 Surface，落点后由父组件
// 打开并展开聊天，再复用 Composer 的引用解析逻辑插入 @ 卡片。
const fabRefSurfaceGeneration = runtime.surfaces.register({
  id: CHAT_REF_FAB_SURFACE_ID,
  type: 'chat-composer',
  layout: 'grid',
  accepts: [...CHAT_REF_ACCEPTS],
  element: null,
})
const fabRefTargetGeneration = runtime.targets.register({
  id: `${CHAT_REF_FAB_SURFACE_ID}:target`,
  surfaceId: CHAT_REF_FAB_SURFACE_ID,
  accepts: [...CHAT_REF_ACCEPTS],
  priority: 10,
  element: null,
})
watch(fabRef, fab => runtime.targets.setElement(`${CHAT_REF_FAB_SURFACE_ID}:target`, fab?.dropTargetEl ?? null), { flush: 'post' })
onUnmounted(() => {
  runtime.targets.unregister(`${CHAT_REF_FAB_SURFACE_ID}:target`, fabRefTargetGeneration)
  runtime.surfaces.unregister(CHAT_REF_FAB_SURFACE_ID, fabRefSurfaceGeneration)
})

// 悬浮球转场动画在 audioStore.file 清空前触发（拿最后角度做转回归位动画）；
// 播放器机制（暂停/进度/音量/语音条播放）全部收在 useChatAudio。
const props = defineProps<{
  hideFab?: boolean
  dragFab?: (action: 'down' | 'move' | 'up' | 'cancel', x: number, y: number) => void
  forwardFabReferences?: (references: readonly ChatReference[]) => void
  standalone?: boolean
  greetingAccess?: ChatGreetingAccess
  readInteractionSession?: (promptId: number) => Promise<{ session_id: number }>
  trackMessageSent?: (turn: number) => void
  trackChatEvent?: (event: 'chat_open' | 'chat_expanded') => void
  pinAccess?: (id: number, command: ConversationPinCommand) => Promise<{ items: ConversationPin[] }>
  sessionAccess?: ChatConversationAccess
  localSessionBadges?: boolean
  httpStream?: ChatHttpStreamAccess
  resolveChatCommand?: ResolveChatCommand
  automaticModeAccess?: { read(): Promise<boolean>; write(value: boolean): Promise<boolean> }
  readHistoryThroughMessage?: ReadHistoryThroughMessage
  readUiLabels?: () => Promise<{ thinking?: string | string[]; contextCompacting?: string | string[] }>
  imAccess?: ChatImAccess
  respondToInteraction?: ChatInteractionAccess
  readVoiceAvailability?: () => Promise<{ available: boolean }>
  cancelSession?: (id: number) => Promise<{ outcome: string }>
  readPendingQueue?: (queueId: string) => Promise<{ items: QueuedMessagePayload[] }>
  readImportedQueues?: () => Promise<{ queues: Array<{ items: QueuedMessagePayload[] }> }>
  isAttachmentExpired?: (error: unknown) => boolean
  referenceDroppedFile?: (file: File) => Promise<ChatReference>
  openPlatformObject?: (type: string, id: number) => Promise<boolean>
  openPlatformReference?: (reference: Pick<ChatReference, 'type' | 'id'>) => Promise<boolean>
  uploadAttachment?: (file: File, voice?: boolean) => Promise<ChatFile>
  deleteDraftAttachment?: (id: string) => Promise<unknown>
  readAttachment?: (id: string) => Promise<Blob>
}>()

const { onReferenceClick, openChatObject } = useChatObjectNavigation(props, router, _chatTip)

const {
  audioEl, audioPlaying, audioCurrent, audioDuration, audioSeekPct, audioBars,
  saveProgress, onCanPlay, onAudioPlay, onAudioPause, onAudioEnded, audioToggle, audioStop,
  onAudioDurationChange,
  audioVolume, audioMuted, audioSetVolume, audioToggleMute, audioStartDrag, fmtTime,
  voicePlayingId, voiceBars, toggleVoice,
} = useChatAudio({
  readAttachment: props.readAttachment,
  isAttachmentExpired: props.isAttachmentExpired,
  onTip: (text) => _chatTip(text),
  onBeforeStop: () => {
    const svgEl = fabRef.value?.svgEl
    if (!svgEl || !audioStore.file) return
    const matrix = new DOMMatrix(getComputedStyle(svgEl).transform)
    const angle = Math.atan2(matrix.b, matrix.a) * (180 / Math.PI)
    const normalized = Math.round(((angle % 360) + 360) % 360)
    spinningBack.value = true
    svgEl.style.transform = `rotate(${normalized}deg)`
    svgEl.style.transition = 'none'
    requestAnimationFrame(() => requestAnimationFrame(() => {
      svgEl.style.transition = 'transform 0.65s ease-out'
      svgEl.style.transform = 'rotate(360deg)'
    }))
    setTimeout(() => { svgEl.style.transform = ''; svgEl.style.transition = ''; spinningBack.value = false }, 750)
  },
})

function selectAudioTrack(track: AudioTrack) {
  void audioStore.play(track)
}

watch(audioPlaying, (playing) => {
  if (playing) { if (rippleTimeout) clearTimeout(rippleTimeout); rippleActive.value = true }
  else { rippleTimeout = setTimeout(() => { rippleActive.value = false }, 3600) }
})

// 窗口尺寸、层级与通知锚点由 useChatWindow 管理。
const windowRef = ref<InstanceType<typeof GuguChatWindow> | null>(null)
// 把 GuguChatWindow 暴露的 DOM/组件引用包装成 useChatConversation / useChatWindow 需要的形态。
const messageListRef = computed(() => windowRef.value?.messageListRef ?? null)
const composerRef   = computed(() => windowRef.value?.composerRef ?? null)
const messagesEl    = computed(() => windowRef.value?.messageListRef?.el ?? null)
const windowElRef   = computed(() => windowRef.value?.el ?? null)

const {
  open, expanded, resizing, chatClosing, chatZ, fabZ,
  vw,
  windowStyle, miniPlayerStyle,
  miniPinned, reopenResume,
  raiseChat, closeChat, finishChatClose, openInLastMode, markResizing, finishNativeResize, playIncomingMessageSfx,
  onSyncSmallH, enableCompactGrowth,
  SESSION_KEY, LAST_SESSION_KEY,
} = useChatWindow({
  windowRef: windowElRef,
  nativeResize: props.standalone,
  messagesEl,
})

// 通知锚点 / 缩放原点变化已经由 useChatWindow 内 watch 写入 uiStore，这里只读

async function toggleOpen() {
  if (open.value) { closeChat(); return }
  await openFromFab()
}

const chatHandoff = ref(false)

type ChatHandoff = { scrollAnchor?: Parameters<typeof restoreWindowScrollPosition>[0]; session: number | null; text: string; references: ChatReference[]; expanded: boolean }

function onChatMailLink(event: MouseEvent) {
  if (mailRecipientFromClick(event)) queueMicrotask(() => {
    if (event.defaultPrevented) closeChat()
  })
}

async function openReply(id: number) {
  if (!open.value) await openFromFab()
  raiseChat()
  await loadSession(id)
}

async function openFromFab(handoff?: ChatHandoff) {
  const wasOpen = open.value
  if (!wasOpen) chatHandoff.value = false
  if (handoff) {
    if (handoff.session !== sessionId.value) {
      if (handoff.session === null) await newSession()
      else await loadSession(handoff.session)
    }
    if (handoff.session === sessionId.value) {
      inputText.value = handoff.text
      inputReferences.value = handoff.references
    }
  }
  if (!wasOpen) {
    openInLastMode()
    if (handoff) expanded.value = handoff.expanded
    if (expanded.value) void fetchSessions()
    props.trackChatEvent?.('chat_open')
  } else if (handoff?.expanded !== undefined) {
    expanded.value = handoff.expanded
  }
  if (!wasOpen || handoff) await restoreWindowScrollPosition(handoff?.session === sessionId.value ? handoff?.scrollAnchor : undefined)
}

function closeForHandoff(save: (state: ChatHandoff) => void) {
  if (!open.value) return
  const state = { scrollAnchor: saveCurrentScrollPosition(), session: sessionId.value, text: inputText.value, references: [...inputReferences.value], expanded: expanded.value }
  save(state)
  chatHandoff.value = true
  closeChat()
  finishChatClose()
}

function onChatEntered(element: Element) {
  if (!open.value) return
  if (props.standalone && element instanceof HTMLElement) {
    const active = document.activeElement
    if (active === document.body || active === element || !active) {
      if (composerRef.value) composerRef.value.focus()
      else element.focus({ preventScroll: true })
    }
    emit('entered')
  }
  animateGreeting(() => open.value)
}

function onChatLeft() {
  finishChatClose()
  chatHandoff.value = false
  if (!open.value) emit('left')
}

function receiveDroppedReference(reply: { ok: true; result: ChatReference } | { ok: false; error: { message: string } }) {
  if (!open.value) return
  if (reply.ok === false) {
    _chatTip(reply.error.message)
    return
  }
  if (inputReferences.value.length < 50) composerRef.value?.insertReferenceChip(reply.result)
}

function receiveFabReferences(references: readonly ChatReference[]) {
  if (!open.value) return
  for (const reference of references) {
    if (inputReferences.value.length >= 50) break
    composerRef.value?.insertReferenceChip(reference)
  }
}

async function receiveSelectionDraft(selection: SelectionDraft) {
  if (!open.value) await openFromFab()
  if (inputReferences.value.length >= 50) {
    showAppError(t('selectionUi.tooLong'))
    return
  }
  const { reference, ...snapshot } = selection
  const baseLabel = `${t('selectionUi.proposeEdit')} · ${reference.label}`
  let label = baseLabel
  let ordinal = 2
  while (inputReferences.value.some(item => item.label === label)) label = `${baseLabel} (${ordinal++})`
  await nextTick()
  composerRef.value?.insertReferenceChip({ ...reference, label, selection: snapshot })
  composerRef.value?.focusEnd()
}

function onSelectionDraft(event: Event) {
  void receiveSelectionDraft((event as CustomEvent<SelectionDraft>).detail)
}

onMounted(() => window.addEventListener(selectionDraftEvent, onSelectionDraft))
onUnmounted(() => window.removeEventListener(selectionDraftEvent, onSelectionDraft))

defineExpose({ openReply, finishNativeResize, openFromFab, closeChat, closeForHandoff, receiveDroppedReference, receiveFabReferences, receiveSelectionDraft, onReferenceClick, openChatObject })
const emit = defineEmits<{ visibility: [open: boolean]; entered: []; left: []; presentation: [expanded: boolean] }>()

const resolveRuntimeReferences = useRuntimeReferenceResolver()

useRuntimeAction(async action => {
  if (action.type !== 'move' && action.type !== 'move-group') return
  if (action.toSurfaceId !== CHAT_REF_FAB_SURFACE_ID) return
  const objectIds = action.type === 'move-group' ? action.objectIds : [action.objectId]
  const forward = props.forwardFabReferences
  if (forward) {
    const references = await resolveRuntimeReferences(objectIds)
    if (!references.length) return
    forward(references.slice(0, 50))
    for (const objectId of objectIds) animateSourceReturn(objectId)
    return
  }
  if (!expanded.value) await enterExpanded()
  await composerRef.value?.handleRuntimeReferenceDrop?.(objectIds)
})

let expandFollowupFrame: number | null = null
function cancelExpandFollowup() {
  if (expandFollowupFrame === null) return
  cancelAnimationFrame(expandFollowupFrame)
  expandFollowupFrame = null
}
onUnmounted(cancelExpandFollowup)

// 已打开的小窗先完成视觉切换，下一次绘制后再启动刷新与输入框聚焦。
async function enterExpanded() {
  const opening = !open.value
  cancelExpandFollowup()
  if (!opening) markResizing()
  expanded.value = true
  open.value = true
  if (opening) props.trackChatEvent?.('chat_open')
  await nextTick()
  if (!open.value || !expanded.value) return
  if (opening) {
    props.trackChatEvent?.('chat_expanded')
    void fetchSessions()
    await scrollBottom(true)
    composerRef.value?.focus?.()
    return
  }
  expandFollowupFrame = requestAnimationFrame(() => {
    expandFollowupFrame = requestAnimationFrame(() => {
      expandFollowupFrame = null
      if (!open.value || !expanded.value) return
      props.trackChatEvent?.('chat_expanded')
      void loadBots()
      void fetchSessions()
      composerRef.value?.focus?.()
    })
  })
}

function exitExpanded() {
  cancelExpandFollowup()
  markResizing()
  expanded.value = false
}

onMounted(() => {
  if (!preferencesStore.loaded) void preferencesStore.fetch()
  if (props.automaticModeAccess) {
    void refreshAutomaticMode().catch(() => {}).finally(() => { automaticModeStatusLoaded.value = true })
  } else void workspacesApi.status().then(status => {
    automaticModeGlobalEnabled.value = status.automaticModeGlobalEnabled === true
  }).catch(() => {
    automaticModeGlobalEnabled.value = false
  }).finally(() => {
    automaticModeStatusLoaded.value = true
  })
  window.addEventListener('gugu-model-settings-changed', loadVoiceAvailability)
  stopModelConfigRefresh = subscribeModelConfigChanged(() => { void loadVoiceAvailability() })
  window.addEventListener('beforeunload', saveProgress)
  // 小窗也需要会话权限摘要，避免只有展开聊天窗口后才知道当前 Session 的授权状态。
  void fetchSessions()
  if (props.readUiLabels) {
    props.readUiLabels().then(r => {
      thinkingLabels.value = Array.isArray(r?.thinking) ? r.thinking : (r?.thinking ? [r.thinking] : [])
      contextCompactingLabels.value = Array.isArray(r?.contextCompacting)
        ? r.contextCompacting
        : (r?.contextCompacting ? [r.contextCompacting] : [])
    }).catch(() => {})
  }
  // 恢复上次会话：① 本标签刷新 → sessionStorage 仍在，直接接续；② 重开浏览器（sessionStorage 已清）
  //   → 仅当设置「重开接续上次」打开时，从 localStorage 的最近一段接续；否则开新对话。
  const hasSecretPromptLink = Boolean(props.readInteractionSession && router.currentRoute.value.query.mcp_credential_prompt)
  const saved = hasSecretPromptLink ? null : sessionStorage.getItem(SESSION_KEY)
              || (reopenResume.value ? localStorage.getItem(LAST_SESSION_KEY) : null)
  if (saved) {
    messages.value = []   // 续聊：立刻清掉默认问候占位，避免 loadSession 异步加载期间 animateGreeting 闪问候
    void restoreStartupSession({
      loadSession: () => loadSession(Number(saved), true),
      onUnavailable: () => {
        sessionStorage.removeItem(SESSION_KEY)
        localStorage.removeItem(LAST_SESSION_KEY)
        messages.value = [{ id: mkid(), role: 'ai', text: '', html: '', time: now(), _greeting: true }]
        void props.greetingAccess?.prefetch()
      },
      onFailure: () => showAppError(t('chatUi.networkError')),
    })
  } else {
    void recoverPendingQueue()
    // 全新对话（无可恢复会话）才需要默认问候 → 此刻后台生成；刷新/接续停在老会话时不空跑。
    void props.greetingAccess?.prefetch()
  }
  if (hasSecretPromptLink) void openSecretPromptLink()
})

async function openSecretPromptLink() {
  const rawPromptId = router.currentRoute.value.query.mcp_credential_prompt
  const promptId = Number(Array.isArray(rawPromptId) ? rawPromptId[0] : rawPromptId)
  if (!Number.isSafeInteger(promptId) || promptId <= 0) return
  open.value = true
  expanded.value = true
  try {
    if (!props.readInteractionSession) return
    const { session_id: targetSessionId } = await props.readInteractionSession(promptId)
    if (!Number.isSafeInteger(targetSessionId) || targetSessionId <= 0) return
    await loadSession(targetSessionId, true)
    if (sessionId.value === targetSessionId) {
      await router.replace({
        query: { ...router.currentRoute.value.query, mcp_credential_prompt: undefined },
      })
    }
  } catch {
    _chatTip(t('chatUi.messageUnavailable'))
  }
}
onUnmounted(() => {
  stopPendingQueueRecovery = true
  window.removeEventListener('gugu-model-settings-changed', loadVoiceAvailability)
  stopModelConfigRefresh?.()
  window.removeEventListener('beforeunload', saveProgress)
})

// ── 对话状态：见 useChatConversation.ts（消息/会话/流式/状态气泡机制全部收在那）──
const fabJumping     = ref(false)
function _chatTip(text: string) { messages.value.push({ id: mkid(), role: 'ai', text, time: now() }) }

// 附件（选择/拖拽/粘贴/暂存上传）与语音录制的唯一状态所有权在 useChatAttachments；
// 这里单次实例化，因为 send() 仍需要直接读 pendingAtt 来拼发送 payload。
const {
  pendingAtt, attUploading, onFilePicked,
  isChatDragging, onChatDragEnter, onChatDragOver, onChatDragLeave, onChatDrop, onPaste,
  removeAtt,
  recording, recordSecs, startRecord, stopRecord, cancelRecord,
} = useChatAttachments({
  onDropFiles: props.referenceDroppedFile ? async files => {
    const targetView = getViewGeneration()
    for (const file of files) {
      try {
        const reference = await props.referenceDroppedFile!(file)
        if (getViewGeneration() !== targetView) return
        if (inputReferences.value.length >= 50) return
        receiveDroppedReference({ ok: true, result: reference })
      } catch (error) {
        if (getViewGeneration() === targetView)
          _chatTip(error instanceof Error ? error.message : t('mindUi.referenceMissing'))
      }
    }
  } : undefined,
  captureDraftTarget: (): DraftAttachmentTarget => conversation.captureDraftAttachmentTarget(),
  uploadAttachment: props.uploadAttachment,
  deleteDraftAttachment: props.deleteDraftAttachment,
  onError: (text) => _chatTip(text),
  onVoiceSent: () => { onChatSend() },   // 录完即发（含可能已输入的文字）
})

// 对话引擎（消息/会话/SSE 流式收发/状态气泡/滚动跟随）唯一状态所有权，见该文件头注释。


// 三个钩子回调由 useChatWindow 内部定义并通过本组件解构传进来，把「内容变化 → 窗口尺寸跟随」
// 这条链收在 useChatWindow 内闭环，本组件不写中间层。
const conversation = useChatConversation({
  greetingAccess: props.greetingAccess,
  deleteDraftAttachment: props.deleteDraftAttachment,
  sessionAccess: props.sessionAccess,
  httpStream: props.httpStream,
  cancelSession: props.cancelSession,
  readHistoryThroughMessage: props.readHistoryThroughMessage,
  composerRef, messageListRef, pendingAtt,
  refreshAfterTools,
  trackMessageSent: props.trackMessageSent,
  onAutomaticModeCommand: () => refreshAutomaticMode().catch(() => {}),
  playIncomingMessageSfx: (id, runId) => playIncomingMessageSfx(runId, id === sessionId.value, id,
    () => void openReply(id), props.standalone),
  onSyncSmallH,
  onQueuePersistenceError: () => showAppError(t('chatUi.pendingQueuePersistFailed')),
  onQueueDispatchError: () => showAppError(t('chatUi.networkError')),
  onOpenItem: ({ kind, id }) => {
    void onReferenceClick({ type: kind, id })
  },
})
const {
  messages, mkid, now, sessionSettling, historyState, loadOlderHistory,
  inputText, inputReferences, thinkingLabels, contextCompactingLabels, streaming, statusKind, statusTyped, isTypingText,
  sessionId, getViewGeneration, isGroupSession,
  sessions, sessionsLoading, sessionsLoadFailed, webSessions, imSessions, currentSessionTitle, currentSessionWorkspaceName, currentSessionGoalActive, currentSessionGoalStatus,
  currentSessionFilesystemAuthorized, currentSessionFilesystemAuthorizationEnabled,
  restorePendingQueueForDraft,
  fetchSessions, loadSession, newSession, deleteSession, renameSession,
  send, stopStreaming, resumeStream,
  pendingQueue, removeQueued, steerQueued, changeQueued,
  scrollBottom, restoreWindowScrollPosition, saveCurrentScrollPosition,
  animateGreeting,
} = conversation

const workspaceAccess = computed(() => props.sessionAccess ? props.sessionAccess.workspace : {
  list: async () => (await workspacesApi.status()).items.filter(item => item.enabled),
  select: (id: number, workspaceId: number | string) => {
    if (workspaceId === PERSONAL_WORKSPACE_ID) return workspacesApi.unbind(id)
    if (typeof workspaceId !== 'number') throw new Error('工作区标识无效')
    return workspacesApi.bind(workspaceId, id)
  },
})
function updateSessionWorkspace(id: number, name: string | null) {
  const session = sessions.value.find(item => item.id === id)
  if (session) session.workspaceName = name
}

watch(open, (value, wasOpen) => {
  if (!value && wasOpen) saveCurrentScrollPosition()
}, { flush: 'sync' })

watch(streaming, active => {
  if (active && open.value && !expanded.value) enableCompactGrowth()
})

const badgeAuth = useAuthStore()
const pinAccountKey = computed(() => props.localSessionBadges ? 'desktop-local' : badgeAuth.user?.id)
const pinScrollPositions = shallowReactive(new Map<number, number>())
watch(pinAccountKey, () => pinScrollPositions.clear(), { flush: 'sync' })
const pinScrollTop = computed({
  get: () => sessionId.value == null ? 0 : pinScrollPositions.get(sessionId.value) ?? 0,
  set: (position: number) => {
    if (sessionId.value != null) pinScrollPositions.set(sessionId.value, position)
  },
})
const webSessionBadges = useWebSessionBadges({
  sessions, sessionId, visible: open,
  accountId: computed(() => props.localSessionBadges ? 'desktop-local' : badgeAuth.user?.id ?? null),
  persist: !props.localSessionBadges,
})

async function selectSidebarSession(id: number) {
  const waiting = webSessionBadges.value[id] === 'waiting_confirmation'
  if (await loadSession(id) !== 'loaded' || !waiting || sessionId.value !== id) return
  await conversation.waitForStableScrollLayout()
  if (sessionId.value !== id) return
  const index = messages.value.findLastIndex(message => message.interaction && !message.interaction.resolved)
  if (index >= 0) windowRef.value?.messageListRef?.scrollToIndex(index, { align: 'center' })
}

// 业务空状态可以请求打开聊天并预填一条配置指令；只消费一次，绝不自动发送。
watch(() => uiStore.pendingChatPrefill, async (prompt) => {
  if (!prompt) return
  uiStore.pendingChatPrefill = null
  open.value = true
  inputText.value = prompt
  await nextTick()
  // 首次打开时编辑器刚完成挂载，明确把光标放到预填文本末尾。
  composerRef.value?.focusEnd?.()
}, { immediate: true })

const takingQueueDraft = shallowRef<(typeof pendingQueue.value)[number]>()
const queueDraftPreview = computed(() => {
  const item = takingQueueDraft.value
  return item && item.sessionId === sessionId.value ? item : undefined
})
const queueDraftLoading = computed(() => Boolean(queueDraftPreview.value))
const visiblePendingQueue = computed(() => pendingQueue.value.filter(item =>
  item.sessionId === sessionId.value
  && !(item.queueId === queueDraftPreview.value?.queueId && item.key === queueDraftPreview.value.key)))
const recoveredQueueDrafts = new Map<number | null, { text: string; files: ChatFile[]; references: ChatReference[] }>()
function hasComposerDraft() {
  return Boolean(inputText.value.trim() || pendingAtt.value.length || inputReferences.value.length || attUploading.value)
}
function restoreTakenQueueDraft() {
  const id = sessionId.value
  const draft = recoveredQueueDrafts.get(id)
  if (!draft || hasComposerDraft()) return false
  recoveredQueueDrafts.delete(id)
  inputText.value = draft.text
  inputReferences.value = draft.references
  pendingAtt.value = draft.files
  if (open.value) void nextTick(() => composerRef.value?.focus())
  return true
}
async function editQueuedMessage(item: (typeof pendingQueue.value)[number]) {
  if (takingQueueDraft.value || recording.value || item.sessionId !== sessionId.value) return
  if (hasComposerDraft() || recoveredQueueDrafts.has(item.sessionId)) {
    showAppError(t('chatUi.queueFinishDraft'))
    return
  }

  const draft = { text: item.text, files: [...item.attachments], references: [...item.references] }
  takingQueueDraft.value = item
  try {
    if (!await changeQueued(item.queueId, { kind: 'take', key: item.key, expectedText: item.text })) return
    recoveredQueueDrafts.set(item.sessionId, draft)
    restoreTakenQueueDraft()
  } finally {
    takingQueueDraft.value = undefined
  }
}
watch([sessionId, inputText, () => inputReferences.value.length, () => pendingAtt.value.length, attUploading],
  restoreTakenQueueDraft, { flush: 'post' })

let stopPendingQueueRecovery = false

const recoverPendingQueue = createDraftQueueRecovery({
  sessionId,
  isDisposed: () => stopPendingQueueRecovery,
  read: queueId => (props.readPendingQueue ?? agentApi.getPendingQueue)(queueId),
  readImported: () => (props.readImportedQueues ?? agentApi.listImportedDraftQueues)(),
  restore: restorePendingQueueForDraft,
  hasPending: () => pendingQueue.value.length > 0,
})

watch(sessionId, (current, previous) => {
  if (current === null && previous !== null) void recoverPendingQueue()
})

const { sessionFilesystemAuthorized, sessionAuthorization, toggleSessionAuthorization, confirmSessionAuthorization } =
  useChatFilesystemAuthorization(sessionId, currentSessionTitle, currentSessionFilesystemAuthorized,
    currentSessionFilesystemAuthorizationEnabled, sessions, fetchSessions, _chatTip)

const interactionAnswerMode = computed(() => {
  if (!sessionId.value) return 'inline' as const
  const activeSession = sessions.value.find(session => session.id === sessionId.value)
  return activeSession && (!activeSession.source || activeSession.source === 'web') ? 'inline' as const : 'composer' as const
})
const pendingCustomPromptId = computed(() => findPendingTextInteractionId(messages.value, interactionAnswerMode.value))

const { onInteractionSelect, onInteractionTextSubmit, onSecretSubmit, onSecretCancel } =
  useChatInteractionResponses(props, sessionId, interactionAnswerMode, composerRef, resumeStream, scrollBottom, _chatTip)

let chatCommandRunning = false
async function runChatCommand(): Promise<boolean> {
  if (pendingAtt.value.length || inputReferences.value.length) return false
  const draft = inputText.value
  const ownerSession = sessionId.value
  const generation = getViewGeneration()
  const execute = props.resolveChatCommand?.(draft.trim(), ownerSession)
    ?? (!props.sessionAccess && workspaceAccess.value
      ? resolveWorkspaceChatCommand(draft.trim(), ownerSession, currentSessionWorkspaceName.value ?? t('filesUi.personalFiles'),
        workspaceAccess.value, isGroupSession.value || streaming.value)
      : undefined)
  if (!execute) return false
  if (chatCommandRunning || automaticModeSaving.value) return true
  chatCommandRunning = true
  try {
    const result = await execute()
    if ('automaticModeEnabled' in result && result.automaticModeEnabled !== undefined) {
      localAutomaticMode.value = result.automaticModeEnabled
      automaticModeGlobalEnabled.value = true
    }
    if (getViewGeneration() === generation && sessionId.value === ownerSession) {
      const draftUnchanged = inputText.value === draft
      if (draftUnchanged) {
        inputText.value = ''
      }
      if (!('newSession' in result)) {
        _chatTip(result.text)
        if (result.refreshSessions) void fetchSessions()
      }
      else if (draftUnchanged) await newSession()
    }
  } catch {
    showAppError(t('chatUi.networkError'))
  } finally {
    chatCommandRunning = false
  }
  return true
}

async function onChatSend() {
  if (sessionSettling.value || queueDraftLoading.value) return
  const promptId = pendingCustomPromptId.value
  if (!promptId) {
    const generation = getViewGeneration()
    if (await runChatCommand()) return
    if (generation !== getViewGeneration() || queueDraftLoading.value) return
    await send()
    return
  }
  const message = messages.value.find(item => item.interaction?.promptId === promptId)
  const text = inputText.value.trim()
  if (!message?.interaction?.allowTextInput || message.interaction.kind === 'confirm' || !text) return
  await onInteractionTextSubmit(message, text)
  if (message.interaction.resolved) {
    inputText.value = ''
  }
}

watch(isTypingText, v => {
  if (v) { fabJumping.value = true; setTimeout(() => { fabJumping.value = false }, 350) }
})

const { copiedId, downloadFile, openFileFromChat, copyMsg } = useChatMessageActions(props, () => messages.value)

watch([open, expanded], ([visible, expandedMode]) => {
  if (props.standalone && visible) emit('presentation', expandedMode)
})

// 任何打开路径（FAB / 通知点开 / 展开）都触发一次
watch(open, (v) => {
  emit('visibility', v)
  if (v) { loadBots(); loadVoiceAvailability(); pickOfflineLabel() }
})

// ── 展开/收起 ────────────────────────────────────────────
// ── 侧栏 IM 接入（飞书 / QQ / 微信）：Bot 列表、侧栏扫码连接、聊天内扫码绑定的唯一
// 状态所有权在 useChatImConnect；这里只持有它要操作的两个子组件 DOM 引用。
const sidebarRef    = ref<InstanceType<typeof GuguChatSidebar> | null>(null)
const bindDialogRef = ref<InstanceType<typeof GuguChatBindDialog> | null>(null)
const {
  imOpen, imPlatformOptions, imOnline, botsOf, imHighlight,
  loadBots, toggleImPlatform, promptConnectIM,
  telegramTokenDialogOpen, telegramConnecting, telegramConnectError, telegramBindingStep,
  openTelegramTokenDialog, closeTelegramTokenDialog, submitTelegramToken,
  connecting, connect, connectHint, connectErr, setConnectCanvas,
  startImConnect, cancelImConnect,
  chatBind, openChatImBind, closeChatBind,
} = useChatImConnect({
  access: props.imAccess,
  sidebarRef, bindDialogRef,
  expanded, enterExpanded: () => enterExpanded(),
  fetchSessions: () => fetchSessions(),
})
const imSessionsOf = (platform: ImPlatformKey) => imSessions.value.filter(s => s.source === platform)

const voiceInputAvailable = ref(false)
let voiceAvailabilityRequest = 0
async function loadVoiceAvailability() {
  const request = ++voiceAvailabilityRequest
  try {
    const result = await (props.readVoiceAvailability ?? agentApi.getVoiceAvailability)()
    if (request === voiceAvailabilityRequest) voiceInputAvailable.value = result?.available === true
  } catch {
    if (request === voiceAvailabilityRequest) voiceInputAvailable.value = false
  }
}
// 离线时随机显示「QQ/微信/飞书 离线」之一（每次打开换一个，暗示这些渠道还没接上）
const _OFFLINE_LABEL_KEYS = ['qqOffline', 'wechatOffline', 'feishuOffline', 'telegramOffline'] as const
const offlineLabel = ref('离线')
function pickOfflineLabel() { offlineLabel.value = t(`chatUi.${_OFFLINE_LABEL_KEYS[Math.floor(Math.random() * _OFFLINE_LABEL_KEYS.length)]}`) }
const presenceKind  = computed(() => imOnline.value ? 'online' : 'offline')
const presenceText  = computed(() => imOnline.value ? t('chatUi.online') : offlineLabel.value)
const presenceTitle = computed(() => imOnline.value ? t('chatUi.onlineHint')
                                   : t('chatUi.offlineHint'))

</script>

<style scoped>

</style>
