import { ref, watch, type Ref } from 'vue'
import { agentApi } from '@/services/api'
import { useFilesystemAuthorization, type FilesystemAuthorizationApi } from '@/composables/useFilesystemAuthorization'
import { errorMessage } from '@/composables/core/useAppToast'
import type { ChatSession } from '../chatTypes'

export function useChatFilesystemAuthorization(
  sessionId: Ref<number | null>,
  currentSessionTitle: Readonly<Ref<string>>,
  currentSessionFilesystemAuthorized: Readonly<Ref<boolean>>,
  currentSessionFilesystemAuthorizationEnabled: Readonly<Ref<boolean>>,
  sessions: Ref<ChatSession[]>,
  fetchSessions: () => Promise<unknown>,
  _chatTip: (text: string) => void,
) {
  // 授权/撤销成功后立即更新标题栏；会话列表刷新只负责把本地状态重新校准到服务端。
  const sessionFilesystemAuthorized = ref(false)
  watch([sessionId, currentSessionFilesystemAuthorized], ([id, authorized]) => {
    sessionFilesystemAuthorized.value = id != null && Boolean(authorized)
  }, { immediate: true })

  const sessionAuthorizationApi: FilesystemAuthorizationApi = {
    request: agentApi.requestFilesystemAuthorization,
    confirm: agentApi.confirmFilesystemAuthorization,
    revoke: agentApi.revokeFilesystemAuthorization,
  }
  const sessionAuthorization = useFilesystemAuthorization(sessionAuthorizationApi)

  async function toggleSessionAuthorization() {
    if (sessionId.value == null || !currentSessionFilesystemAuthorizationEnabled.value) return
    try {
      if (sessionFilesystemAuthorized.value) {
        await sessionAuthorization.revoke(sessionId.value)
        const session = sessions.value.find(item => item.id === sessionId.value)
        if (session) session.filesystemAuthorized = false
        sessionFilesystemAuthorized.value = false
        await fetchSessions()
        return
      }
      await sessionAuthorization.request({ id: sessionId.value, name: currentSessionTitle.value })
    } catch (error) {
      _chatTip(errorMessage(error))
    }
  }

  async function confirmSessionAuthorization() {
    try {
      await sessionAuthorization.confirm()
      sessionFilesystemAuthorized.value = true
      await fetchSessions()
      sessionAuthorization.close()
    } catch (error) {
      _chatTip(errorMessage(error))
    }
  }

  return { sessionFilesystemAuthorized, sessionAuthorization, toggleSessionAuthorization, confirmSessionAuthorization }
}
