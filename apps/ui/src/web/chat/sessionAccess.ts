import { webWorkspaceAccess } from '@/components/common/gugu-chat/composer/chatCommands'
import { agentApi } from '@/services/api'
import type { ChatSessionAccess } from '@/components/common/gugu-chat/sessions/useChatSession'

export const webChatSessionAccess: ChatSessionAccess = {
  workspace: webWorkspaceAccess,
  listSessions: agentApi.listSessions,
  readHistory: (id, beforeId) => agentApi.getMessages(id, { beforeId, limit: 50 }),
  readFirstPage: id => agentApi.getMessages(id, { restoreInteractions: true }),
  readChanges: (id, afterId) => agentApi.getMessages(id, { afterId, limit: 200 }),
  readExecutionState: async id => (await agentApi.getSessionState(String(id))).executionState,
  readRunState: id => agentApi.getSessionState(String(id)),
  readPendingQueue: agentApi.getPendingQueue,
  deleteSession: id => agentApi.deleteSession(String(id)),
  renameSession: (id, title) => agentApi.renameSession(String(id), title),
  queue: {
    replace: agentApi.updatePendingQueue,
    patch: agentApi.patchPendingQueue,
    claim: agentApi.claimPendingQueueItem,
    steer: agentApi.steerPendingQueueItem,
    release: agentApi.releasePendingQueueItem,
  },
}

export function cancelWebChatSession(id: number) {
  return agentApi.cancelSession(String(id))
}
