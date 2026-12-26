<script setup lang="ts">
import { modelOrigin } from '@/utils/modelProviders'
import { useWindowTitle } from '@desktop/useWindowTitle'
import { PERSONAL_WORKSPACE_ID } from '@gugu/core/agent/commands/menu'
import { isMailRecipient, openMailComposer, openMailDraft, readMailDraftLocation } from '@/api/mailLinks'
import { createDesktopGreetingAccess } from '../greeting-access'
import { createDesktopChatCommandAccess, listDesktopChatCommands } from '../chat-command-access'
import { encodeVoiceRecording } from '../voice-recording'
import { onMounted, onUnmounted, provide, ref } from 'vue'
import { usePanelGeometry } from '../../chat-fab/usePanelGeometry'
import { chatFabHost } from '../../chat-fab/bridge'
import { useRouter } from 'vue-router'
import { useUiStore } from '@/stores/ui'
import { backgroundRequest } from '@/components/common/gugu-chat/messages/tools/background'
import { chatBillingUrlKey, chatAttachmentImageKey, chatCommandCatalogKey, chatModelCatalogKey, chatToolDetailsKey, chatSubagentSnapshotKey } from '@/components/common/gugu-chat/messages/chatPresentationAccess'
import type { DesktopBridge, DesktopChatModelList } from '@gugu/core/desktop'
import { type ChatReference, type QueuedMessagePayload } from '@/components/common/gugu-chat/chatTypes'
import type { ChatSessionAccess } from '@/components/common/gugu-chat/sessions/useChatSession'
import { createDesktopChatImAccess } from '../../im/chat-access'
import type { ChatInteractionAccess } from '@/components/common/gugu-chat/interactions/chatInteractionAccess'
import GuguChat from '@/components/common/gugu-chat/GuguChat.vue'
import AppToast from '@/components/common/feedback/AppToast.vue'
import ConfirmDialog from '@/components/common/overlays/ConfirmDialog.vue'
import { useConfirmDialog } from '@/composables/core/useConfirmDialog'
import { desktopData, desktopRemoteAccount, hasRemoteAccountBridge, DesktopBridgeError } from '@desktop/bridge/bridge'
import { hasDesktopAgentModelBridge, requestDesktopAgentModel, requestDesktopAuxiliaryModel } from '../../account/agent-model-transport'
import {
  deleteDesktopDraftAttachment, downloadDesktopAgentAttachment, hasDesktopAgentAttachmentBridge, uploadDesktopAgentAttachment,
} from '../agent-attachment-transport'
import { useDesktopAppearance } from '../../useDesktopAppearance'
import { runtime } from '@/interaction/runtime'
import { provideRuntime } from '@/interaction/runtime/vue'
import { requestDesktopAgentSessions, subscribeDesktopAgentRunChanges } from '../agent-session-transport'
import { supportsConfiguredVoiceModel } from '@gugu/core/agent/config/voice-availability'
import { createAgentUiLabels, DEFAULT_AGENT_STATE_LABELS } from '@gugu/core/agent/sessions/ui-labels'
import { BUILTIN_AGENT_TOOL_STATE_LABELS } from '@gugu/core/agent/sessions/state-labels'
import {
  claimDesktopChatQueueItem, patchDesktopChatQueue, releaseDesktopChatQueueItem, replaceDesktopChatQueue, steerDesktopChatQueueItem,
  createDesktopChatEventStream, createDesktopChatSession, cancelDesktopChatSession, deleteDesktopChatSession, getDesktopChatHistory, getDesktopChatHistoryThroughMessage,
  getDesktopRunState, listDesktopChatSessions, readDesktopChatQueue, readDesktopChatToolDetails, readDesktopImportedChatQueues, renameDesktopChatSession,
} from '../agent-chat'

const props = defineProps<{ standalone?: boolean }>()
if (props.standalone) useWindowTitle('Chat')
const chat = ref<InstanceType<typeof GuguChat> | null>(null)
const { settle: settleConfirmDialog } = useConfirmDialog()
if (props.standalone) {
  provideRuntime(runtime)
  const refreshAppearance = useDesktopAppearance()
  onMounted(() => { void refreshAppearance().catch(() => { /* 下次聚焦或偏好更新时重新读取。 */ }) })
  usePanelGeometry(() => chat.value?.finishNativeResize())
}

const imAccess = createDesktopChatImAccess()
const greetingAccess = createDesktopGreetingAccess()
const router = useRouter()
const uiStore = useUiStore()
const readAgentUiLabels = createAgentUiLabels({
  defaultStateLabels: { ...DEFAULT_AGENT_STATE_LABELS, ...BUILTIN_AGENT_TOOL_STATE_LABELS },
  stateLabelOverrides: () => ({}),
})

async function readUiLabels() {
  return readAgentUiLabels()
}

let modelCatalogSnapshot: DesktopChatModelList | undefined
let sessionModelSnapshot: { sessionId: number; modelId: string | null } | undefined
let modelCatalogGeneration = 0
function invalidateModelCatalog() {
  modelCatalogGeneration++
  modelCatalogSnapshot = undefined
  sessionModelSnapshot = undefined
}

if (hasDesktopAgentModelBridge()) {
  provide(chatModelCatalogKey, {
    selectionKey: 'gugu:desktop:chat-model',
    modelSource: modelOrigin,
    snapshot(sessionId) {
      if (!modelCatalogSnapshot) return undefined
      return {
        items: modelCatalogSnapshot.items,
        defaultId: (sessionId != null && sessionModelSnapshot?.sessionId === sessionId
          ? sessionModelSnapshot.modelId : null) ?? modelCatalogSnapshot.defaultId,
      }
    },
    async read(id) {
      const generation = modelCatalogGeneration
      const modelId = await requestDesktopAgentSessions({ action: 'model', id })
      if (generation === modelCatalogGeneration) sessionModelSnapshot = { sessionId: id, modelId }
      return modelId
    },
    async select(id, modelId) {
      if (modelId !== null) {
        const generation = modelCatalogGeneration
        await requestDesktopAgentSessions({ action: 'model', id, modelId })
        if (generation === modelCatalogGeneration) sessionModelSnapshot = { sessionId: id, modelId }
      }
    },
    async list(waitForRefresh) {
      const generation = modelCatalogGeneration
      const catalog = await requestDesktopAgentModel({ action: 'chat_list', waitForRefresh })
      const result = {
        ...catalog,
        items: catalog.items.map(item => item.id.startsWith('cloud_')
          ? { ...item, model: item.model.replace(/^咕咕云 · /, '') }
          : item),
      }
      if (generation === modelCatalogGeneration) modelCatalogSnapshot = result
      return result
    },
  })
}

provide(chatCommandCatalogKey, listDesktopChatCommands)

provide(chatToolDetailsKey, readDesktopChatToolDetails)
provide(backgroundRequest, (id, query) => requestDesktopAgentSessions({action:'backgroundTask',id,query}))
provide(chatSubagentSnapshotKey, {
  read: (id, runId, childId) => requestDesktopAgentSessions({ action: 'subagentSnapshot', id, runId, childId }),
  subscribe: subscribeDesktopAgentRunChanges,
})

const automaticModeAccess = {
  async read() { return (await desktopData.appearance()).automaticModeEnabled === true },
  async write(value: boolean) { return (await desktopData.updateAppearance({ automaticModeEnabled: value })).automaticModeEnabled === true },
}

const resolveChatCommand = createDesktopChatCommandAccess(automaticModeAccess)

const respondToInteraction: ChatInteractionAccess = async answer => {
  const { sessionId, runId, promptId } = answer
  if (!runId) return { status: 'failed' }
  const request = answer.action === 'select' ? { token: answer.token, selectedOptionIds: answer.selectedOptionIds, customAnswer: answer.customAnswer }
    : answer.action === 'text' ? { text: answer.text } : { secrets: answer.secrets }
  const result = await requestDesktopAgentSessions({
    action: 'respond', id: sessionId, runId, promptId, operationId: crypto.randomUUID(), ...request,
  })
  return { status: 'accepted', runId: result.runId }
}

async function readPendingQueue(queueId: string) {
  const { items } = await readDesktopChatQueue(queueId)
  return { items: items as QueuedMessagePayload[] }
}

async function readImportedQueues() {
  const { queues } = await readDesktopImportedChatQueues()
  return { queues: queues.map(({ items }) => ({ items: items as QueuedMessagePayload[] })) }
}

async function readHistory(id: number, before?: number) {
  const { pendingQueue, ...history } = await getDesktopChatHistory(id, before)
  return { ...history, pendingQueue: pendingQueue as QueuedMessagePayload[] }
}

const sessionAccess: ChatSessionAccess = {
  workspace: {
    async list(id) {
      const result = await requestDesktopAgentSessions({ action: 'workspace', id, workspaceAction: 'list', operationId: crypto.randomUUID() })
      return result.workspaces ?? []
    },
    select(id, workspaceId) {
      if (typeof workspaceId !== 'string') throw new Error('桌面工作区标识无效')
      return requestDesktopAgentSessions({ action: 'workspace', id, operationId: crypto.randomUUID(),
        ...(workspaceId === PERSONAL_WORKSPACE_ID ? { workspaceAction: 'unlink' } : { workspaceAction: 'bind', directoryId: workspaceId }) })
    },
  },
  nativeReplyEvents: Boolean(fileBridge()?.onAgentRunChanged),
  subscribeRunChanges: subscribeDesktopAgentRunChanges,
  run: {
    createSession: createDesktopChatSession,
    checkSendCredits: (id, modelId) => requestDesktopAgentSessions({
      action: 'check-send-credits', id: id ?? undefined, modelId,
    }),
    readHistory,
    async readState(id) {
      const { runId, status } = await getDesktopRunState(id)
      return { runId: runId ?? undefined, status }
    },
    cancel(id, runId) {
      return requestDesktopAgentSessions({ action: 'cancelRun', id, runId })
    },
    resume(id, runId, signal) {
      return createDesktopChatEventStream({ action: 'resume', id, runId, operationId: crypto.randomUUID() }, signal)
    },
    send({ attachments, ...input }, signal) {
      return createDesktopChatEventStream({
        action: 'send', ...input, operationId: crypto.randomUUID(),
        attachments: attachments.flatMap(file => file.attach_id ? [file.attach_id] : []),
      }, signal)
    },
  },
  queue: {
    replace: replaceDesktopChatQueue,
    patch: patchDesktopChatQueue,
    claim: claimDesktopChatQueueItem,
    steer: steerDesktopChatQueueItem,
    release: releaseDesktopChatQueueItem,
  },
  listSessions: listDesktopChatSessions,
  readExecutionState: async id => (await getDesktopRunState(id)).executionState,
  deleteSession: deleteDesktopChatSession,
  renameSession: renameDesktopChatSession,
  readPendingQueue,
  readHistory,
  async readRunState(id: number) {
    const { runId, status } = await getDesktopRunState(id)
    return { runId: runId ?? undefined, active: Boolean(runId && ['running', 'preparing'].includes(status)) }
  },
}

const attachmentsAvailable = hasDesktopAgentAttachmentBridge()
provide(chatAttachmentImageKey, readAttachment)
const billingUrl = ref<string>()
provide(chatBillingUrlKey, () => billingUrl.value)
let billingRequest = 0
function refreshBillingUrl() {
  if (!hasRemoteAccountBridge()) return
  const request = ++billingRequest
  void desktopRemoteAccount.cachedProfile().then(account => {
    if (request !== billingRequest) return
    billingUrl.value = account.state === 'connected' && account.provider === 'managed'
      ? new URL('/billing', account.origin).href : undefined
  }).catch(() => { if (request === billingRequest) billingUrl.value = undefined })
}
onMounted(() => {
  refreshBillingUrl()
  window.addEventListener('gugu-chat-models-changed', invalidateModelCatalog, true)
  window.addEventListener('gugu-chat-models-changed', refreshBillingUrl)
})
onUnmounted(() => {
  ++billingRequest
  invalidateModelCatalog()
  window.removeEventListener('gugu-chat-models-changed', invalidateModelCatalog, true)
  window.removeEventListener('gugu-chat-models-changed', refreshBillingUrl)
})

function isAttachmentExpired(error: unknown) {
  return error instanceof DesktopBridgeError && error.code === 'not_found'
}

async function readAttachment(id: string) {
  return (await downloadDesktopAgentAttachment(id)).blob
}

async function readVoiceAvailability() {
  if (!attachmentsAvailable) return { available: false }
  const result = await requestDesktopAuxiliaryModel({ action: 'list' })
  if (result && 'items' in result && typeof result.voiceAvailable === 'boolean') return { available: result.voiceAvailable }
  return {
    available: !!result && 'items' in result && result.items.some(
      model => model.capability === 'speech_to_text' && model.enabled && supportsConfiguredVoiceModel(model),
    ),
  }
}
function fileBridge() {
  return (window as Window & { guguDesktop?: DesktopBridge }).guguDesktop
}

async function referenceDroppedFile(file: File) {
  const bridge = fileBridge()
  if (!bridge?.createDroppedFileReference) throw new DesktopBridgeError('unsupported', '请在桌面应用中拖入本机文件')
  const result = await bridge.createDroppedFileReference(file, true)
  if (result.ok === false) throw new DesktopBridgeError(result.error.code, result.error.message)
  return result.result
}

const mainWindowReferenceTypes = new Set<ChatReference['type']>(['event', 'client', 'folder', 'canvas_note', 'skill', 'mcp', 'scheduled_task'])

async function openPlatformObject(type: string, id: number) {
  if (!props.standalone || !chatFabHost || (type !== 'canvas' && type !== 'note' && type !== 'scheduled-task')) return false
  const result = await chatFabHost.openMainReference(type, id)
  if (result.ok === false) throw new DesktopBridgeError(result.error.code, result.error.message)
  return true
}

async function openPlatformReference(reference: Pick<ChatReference, 'type' | 'id'>) {
  if ((reference.type === 'file' || reference.type === 'folder')
    && typeof reference.id === 'string' && reference.id.startsWith('drop-')) {
    await desktopData.openDroppedFileReference(reference.id)
    return true
  }
  if (props.standalone && chatFabHost && mainWindowReferenceTypes.has(reference.type)) {
    const result = await chatFabHost.openMainReference(reference.type, reference.id)
    if (result.ok === false) throw new DesktopBridgeError(result.error.code, result.error.message)
    return true
  }
  if (reference.type === 'event') {
    const id = Number(reference.id)
    if (!Number.isSafeInteger(id) || id < 1) return false
    uiStore.pendingCalendarEvent = { id }
    await router.push('/calendar')
    return true
  }
  return false
}

async function uploadAttachment(file: File, voice = false) {
  return uploadDesktopAgentAttachment(voice ? await encodeVoiceRecording(file) : file, voice)
}
const nativeFab = ref(false)
const ballDetached = ref(false)
const handoffKey = 'gugu-desktop-chat-window-handoff'
let disposeFab: (() => void) | undefined

onMounted(() => {
  if (!chatFabHost) return
  const offOpen = chatFabHost.onOpenChat(id => {
    const raw = localStorage.getItem(handoffKey)
    localStorage.removeItem(handoffKey)
    let handoff: Parameters<InstanceType<typeof GuguChat>['openFromFab']>[0]
    if (raw) {
      try { handoff = JSON.parse(raw) } catch { /* 旧交接数据无法读取时按普通方式打开。 */ }
    }
    const current = chat.value
    if (!current) return
    void current.openFromFab(handoff).then(() => {
      if (id && current === chat.value) return current.openReply(id)
    })
  })
  const offDrop = chatFabHost.onDroppedReference(reply => chat.value?.receiveDroppedReference(reply))
  const offReferences = chatFabHost.onDroppedReferences((references, selection) => {
    if (selection && references[0]) void chat.value?.receiveSelectionDraft({ ...selection, reference: references[0] })
    else chat.value?.receiveFabReferences(references)
  })
  const offClose = chatFabHost.onCloseChat(animated => {
    if (animated) chat.value?.closeChat()
    else chat.value?.closeForHandoff(state => localStorage.setItem(handoffKey, JSON.stringify(state)))
  })
  if (props.standalone) {
    const offDetached = chatFabHost.onPanelDetached(detached => {
      document.documentElement.toggleAttribute('data-desktop-chat-detached', detached)
    })
    disposeFab = () => { offOpen(); offClose(); offDrop(); offReferences(); offDetached() }
    chatFabHost.panelReady()
    return
  }
  const offMainReference = chatFabHost.onOpenMainReference((type, id) => {
    if (type === 'mail-draft') {
      const draft = readMailDraftLocation(id)
      if (draft) { chat.value?.closeChat(); void openMailDraft(router, draft) }
      return
    }
    if (type === 'mail') {
      if (isMailRecipient(id)) {
        chat.value?.closeChat()
        void openMailComposer(router, id)
      }
      return
    }
    if (type === 'canvas' || type === 'note' || type === 'scheduled-task') {
      void chat.value?.openChatObject(type, Number(id))
      return
    }
    void chat.value?.onReferenceClick({ type, id })
  })
  const offDetached = chatFabHost.onBallDetached(detached => { ballDetached.value = detached })
  disposeFab = () => {
    offOpen()
    offClose()
    offDrop()
    offReferences()
    offDetached()
    offMainReference()
  }
  void chatFabHost.attach().then(ready => { nativeFab.value = ready }).catch(() => { nativeFab.value = false })
})
onUnmounted(() => disposeFab?.())

function onVisibility(visible: boolean) {
  if (props.standalone) {
    if (!visible) {
      settleConfirmDialog(false)
      chatFabHost?.panelClosing()
    }
  } else chatFabHost?.setChatVisible(visible)
}
function desktopPinAccess(id: number, command: import('@gugu/core/agent-sessions').SessionPinCommand) {
  return requestDesktopAgentSessions({ action: 'pins', id, command })
}

</script>

<template>
  <GuguChat ref="chat" :standalone="standalone" :hide-fab="ballDetached" :drag-fab="nativeFab ? chatFabHost?.dragDockedBall : undefined" @visibility="onVisibility" @presentation="chatFabHost?.setExpanded($event)"
    @entered="standalone && chatFabHost?.panelEntered()" @left="standalone && chatFabHost?.panelClose()"
    :forward-fab-references="ballDetached ? chatFabHost?.dropReferences : undefined"
    :im-access="imAccess"
    :greeting-access="greetingAccess"
    :read-ui-labels="readUiLabels"
    :session-access="sessionAccess" :pin-access="desktopPinAccess"
    local-session-badges
    :automatic-mode-access="automaticModeAccess"
    :resolve-chat-command="resolveChatCommand"
    :read-history-through-message="getDesktopChatHistoryThroughMessage"
    :respond-to-interaction="respondToInteraction"
    :read-voice-availability="readVoiceAvailability"
    :cancel-session="cancelDesktopChatSession"
    :read-pending-queue="readPendingQueue"
    :read-imported-queues="readImportedQueues"
    :is-attachment-expired="isAttachmentExpired"
    :reference-dropped-file="referenceDroppedFile"
    :open-platform-reference="openPlatformReference" :open-platform-object="openPlatformObject"
    :upload-attachment="uploadAttachment"
    :delete-draft-attachment="deleteDesktopDraftAttachment"
    :read-attachment="readAttachment"
  />
  <ConfirmDialog v-if="standalone" teleport-to="body" />
  <AppToast v-if="standalone" />
</template>

<style>
html[data-desktop-chat-panel] body { margin: 0; background: transparent; }
html[data-desktop-chat-panel] .chat-window.chat-window--standalone {
  box-shadow: var(--elevation-card);
}
</style>

<style>
html[data-desktop-chat-detached] .chat-header { app-region: drag; }
html[data-desktop-chat-detached] .chat-header > * { app-region: no-drag; }
</style>
