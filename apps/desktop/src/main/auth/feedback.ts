import { bindRemoteSession } from '@gugu/auth/client'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { DesktopError } from '../core-host.js'
import type { createRemoteSessionStore } from './store.js'

export function createRemoteFeedbackHandlers(store: Pick<ReturnType<typeof createRemoteSessionStore>, 'read'>, request = fetch) {
  return {
    [DESKTOP_CHANNELS.remoteFeedback]: async (input: unknown) => {
      const { origin, accountId, category, content } = (input ?? {}) as Record<string, unknown>
      if (typeof category !== 'string' || !['bug', 'suggestion', 'other'].includes(category) ||
          typeof content !== 'string' || content.length > 1000 || !content.trim() || content.includes('\0'))
        throw new DesktopError('invalid_request', '反馈分类或内容无效')

      const session = await store.read()
      if (session?.provider !== 'official-saas' || session.origin !== origin || session.accountId !== accountId)
        throw new DesktopError('session_changed', '远程账号已切换')
      const send = bindRemoteSession(request)(session)
      if (!send) throw new DesktopError('session_changed', '远程账号已切换')
      const response = await send('/api/v1/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, content }),
        signal: AbortSignal.timeout(12_000),
      })
      await response.body?.cancel().catch(() => {})
      if (response.status !== 201) throw new DesktopError('storage_error', '无法提交反馈')
      return null
    },
  }
}
