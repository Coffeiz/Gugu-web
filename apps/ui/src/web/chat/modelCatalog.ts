import { modelOrigin } from '@/utils/modelProviders'
import { combineAccountModels, hostModelCatalog, type HostModelCapability } from '@gugu/core/byok/contracts'
import { get, put } from '@/api/client'
import { byokApi } from '@/services/api'
import type { ChatModelCatalog } from '@/components/common/gugu-chat/messages/chatPresentationAccess'

export const webHostModels = {
  list: async (kind: HostModelCapability) => hostModelCatalog.parse(await get('/byok/models/' + kind)),
  select: async (kind: HostModelCapability, id: string) => { await put('/byok/models/' + kind, { id }) },
}

export function createWebChatModelCatalog(userId: () => number | string | null | undefined): ChatModelCatalog {
  return {
    modelSource: modelOrigin,
    selectionKey: () => {
      const id = userId()
      return id == null ? null : `gugu:chat-model:${id}`
    },
    read: async sessionId => (await get<{ modelId: string | null }>(`/agent/sessions/${sessionId}/model`)).modelId,
    select: (sessionId, id) => put(`/agent/sessions/${sessionId}/model`, { modelId: id ?? 'platform' }),
    async list() {
      const [result, host] = await Promise.all([byokApi.list(), webHostModels.list('llm')])
      return combineAccountModels(host, (result.enabled ? result.items : []).filter(item => item.capability === 'llm'))
    },
  }
}
