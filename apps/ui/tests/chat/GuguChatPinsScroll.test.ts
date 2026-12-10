// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import GuguChatWindow from '@/components/common/gugu-chat/window/GuguChatWindow.vue'
import type { ConversationPin } from '@gugu/core/agent-sessions'

vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
vi.mock('@/components/common/gugu-chat/composer/GuguChatComposer.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/common/gugu-chat/messages/GuguChatMessageList.vue', () => ({ default: { render: () => null } }))
vi.mock('@/components/common/content/MarkdownView.vue', () => ({ default: { render: () => null } }))

it('关闭置顶弹层后恢复上次停留的位置', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} })
  const host = document.createElement('div')
  document.body.appendChild(host)
  const position = ref(0)
  const date = '2026-01-01T00:00:00Z'
  const item: ConversationPin = {
    pin_id: 'pin-1', message_id: 1, event_id: '', pinned_at: date,
    message: { role: 'user', created_at: date, content: '置顶消息' },
  }
  const noop = () => {}
  const pinAccess = async () => ({ items: [item] })
  const app = createApp({
    render: () => h(GuguChatWindow, {
      sessionId: 1, windowStyle: {}, ownerZ: 1, expanded: false, resizing: false, streaming: false,
      currentSessionTitle: '测试', currentSessionWorkspaceName: null, currentSessionGoalActive: false,
      currentSessionGoalStatus: null, filesystemAuthorized: false, filesystemAuthorizationEnabled: false,
      automaticModeEnabled: false, automaticModeAvailable: false, automaticModeSaving: false,
      interactionAnswerMode: 'composer', isChatDragging: false, presenceKind: 'offline', presenceText: '', presenceTitle: '',
      pinAccess, pinScrollTop: position.value,
      'onUpdate:pinScrollTop': (value: number) => { position.value = value },
      messages: [], isGroupSession: false, copiedId: null, voicePlayingId: null, voiceBars: [],
      statusKind: 'hide', statusTyped: '', sessionSettling: false, pendingQueue: [],
      inputText: '', references: [], pendingAtt: [], attUploading: false, recording: false,
      voiceInputAvailable: false, recordSecs: 0, vw: 1000,
      onToggleAutomaticMode: noop, onRemoveAtt: noop, onStartRecord: noop, onCancelRecord: noop,
      onStopRecord: noop, onFilePicked: noop, onPaste: noop, onSend: noop, onStopStreaming: noop,
      onCopy: noop, onToggleVoice: noop, onOpenFile: noop, onDownload: noop, onActionClick: noop,
      onInteractionSelect: noop, onInteractionTextSubmit: noop, onSecretSubmit: noop, onSecretCancel: noop,
      onReferenceClick: noop, onPromptConnect: noop, onFilesystemAuthorization: noop, onRenameSession: noop,
      onEnterExpanded: noop, onExitExpanded: noop, onClose: noop, onRaiseChat: noop,
      onDragEnter: noop, onDragOver: noop, onDragLeave: noop, onDrop: noop,
    }),
  })
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.chat-pins-toggle')).not.toBeNull())
    const toggle = host.querySelector<HTMLButtonElement>('.chat-pins-toggle')!
    toggle.click()
    await nextTick()
    const list = host.querySelector<HTMLElement>('.chat-pin-list')!
    list.scrollTop = 120
    host.querySelector<HTMLButtonElement>('.chat-pin-panel-header button')!.click()
    await vi.waitFor(() => expect(host.querySelector('.chat-pin-list')).toBeNull())

    toggle.click()
    await nextTick()
    const reopened = host.querySelector<HTMLElement>('.chat-pin-list')
    expect(reopened).not.toBe(list)
    expect(reopened?.scrollTop).toBe(120)
  } finally {
    app.unmount()
    host.remove()
    vi.unstubAllGlobals()
  }
})
