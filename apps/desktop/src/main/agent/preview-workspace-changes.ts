import type { ServerResponse } from 'node:http'
import { encodeAgentChatSse } from '@gugu/core/agent/chat-sse'

// 项目和笔记共享一条预览连接，避免耗尽浏览器的同源连接配额。每个工作区独立持有订阅。
export function createPreviewWorkspaceChanges() {
  const listeners = new Set<ServerResponse>()
  return {
    publish(type: 'projects_changed' | 'mind_changed') {
      for (const res of listeners) {
        if (res.destroyed) continue
        if (res.writableLength >= 65_536) res.destroy()
        else res.write(encodeAgentChatSse({ type }))
      }
    },
    stream(res: ServerResponse): Promise<void> {
      if (res.destroyed) return Promise.resolve()
      res.setHeader('X-Accel-Buffering', 'no')
      return new Promise(resolve => {
        listeners.add(res)
        res.once('close', () => { listeners.delete(res); resolve() })
        res.write(encodeAgentChatSse({ type: 'ready' }))
      })
    },
  }
}
