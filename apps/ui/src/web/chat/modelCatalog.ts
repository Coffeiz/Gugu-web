import { get, put } from '@/api/client'
import { byokApi } from '@/services/api'
import type { ChatModelCatalog } from '@/components/common/gugu-chat/conversation/chatPresentationAccess'

export function createWebChatModelCatalog(userId: () => number | string | null | undefined): ChatModelCatalog {
  return {
    supportsServerDefault: true,
    selectionKey: () => {
      const id = userId()
      return id == null ? null : `gugu:chat-model:${id}`
    },
    read: async sessionId => (await get<{ modelId: string | null }>(`/agent/sessions/${sessionId}/model`)).modelId,
    select: (sessionId, id) => put(`/agent/sessions/${sessionId}/model`, { modelId: id ?? 'platform' }),
    async list() {
      const result = await byokApi.list()
      const items = (result.enabled ? result.items : [])
        .filter(item => item.capability === 'llm' && Number.isSafeInteger(item.id) && item.id > 0)
      const defaultItem = items.find(item => item.enabled === true)
      return {
        defaultId: defaultItem ? String(defaultItem.id) : undefined,
        items: items.filter(item => item.has_value === true).map(item => ({ id: String(item.id), model: item.model || item.provider, provider: item.provider, reasoningEfforts: item.reasoningEfforts })),
      }
    },
  }
}
