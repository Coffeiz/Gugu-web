import { DESKTOP_CHANNELS as channels } from '@gugu/core/desktop'

// 业务域独占的聊天接口，以及聊天引用需要的只读入口。混合用途通道在下方按命令授权。
const chatChannels = new Set<string>([
  channels.agentSessions, channels.agentAttachment, channels.appearance,
  channels.createDroppedFileReference, channels.openDroppedFileReference,
  channels.notes, channels.clients, channels.projects, channels.projectDetails, channels.calendar,
  channels.canvases, channels.canvasItems, channels.canvasRelations, channels.canvasNoteLocation,
  channels.qqPairing, channels.feishuPairing, channels.wechatPairing, channels.telegramGateway,
])

const chatPreferences = new Set(['automaticModeEnabled', 'imToolDisplayMode', 'showIntermediateReplies'])
const chatFiles = new Set(['search', 'reference', 'list', 'open', 'reveal', 'download', 'resolve-library-link', 'workspace-list'])

/** 调用方身份由主进程校验。主窗口还承载其他业务，分离窗仅继承聊天能力。 */
export function allowsDesktopRequest(window: 'main' | 'chat', channel: string, command?: unknown, search?: unknown): boolean {
  if (window === 'main' || chatChannels.has(channel)) return true
  if (channel === channels.search && search && typeof search === 'object' && 'action' in search)
    return search.action === 'next' || search.action === 'cancel'
      || (search.action === 'start' && 'references' in search && search.references === true)
  if (channel === channels.projectBoard) return command === 'active'
  if (!command || typeof command !== 'object' || Array.isArray(command)) return false
  if (channel === channels.updateAppearance) {
    const keys = Object.keys(command)
    return keys.length > 0 && keys.every(key => chatPreferences.has(key))
  }
  if (!('action' in command)) return false
  const { action } = command
  switch (channel) {
    case channels.files: return typeof action === 'string' && chatFiles.has(action)
    case channels.agentModel: return action === 'chat_list' || action === 'chat_select'
    case channels.auxiliaryModel: return action === 'list'
    case channels.remoteAccount: return action === 'cached-profile'
    case channels.scheduleTask: return action === 'list'
    case channels.resources:
      return 'domain' in command && (
        (command.domain === 'skills' && action === 'file-list')
        || (command.domain === 'citation' && action === 'site-name')
      )
    default: return false
  }
}

export type ChatEvent = typeof channels.agentRunChanged | typeof channels.telegramConnectionChanged | typeof channels.preferencesChanged
