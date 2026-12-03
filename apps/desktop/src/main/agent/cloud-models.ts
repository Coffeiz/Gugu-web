import { createHash } from 'node:crypto'
import { bindRemoteSession } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import type { ProviderConfig } from '@gugu/core/providers'
import { cloudModelPresetId } from './cloud-model-id.js'
import { DesktopError } from '../core-host.js'

const root = '/api/v1/desktop/inference/v1'
const formats = new Set(['openai', 'responses', 'anthropic'])
const providers = new Set(['openai', 'anthropic', 'qwen', 'glm', 'glm-coding', 'deepseek', 'minimax', 'mimo'])
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function scope(session: RemoteSession) {
  return 'cloud_' + createHash('sha256').update(JSON.stringify([session.origin, session.accountId])).digest('hex').slice(0, 20) + '_'
}

export function createDesktopCloudModels(sessions: { read(): Promise<RemoteSession | null> }, request: typeof fetch) {
  async function load(signal?: AbortSignal) {
    const session = await sessions.read()
    const send = session?.provider === 'official-saas' && bindRemoteSession(request)(session)
    if (!session || !send) return []
    const response = await send('/api/v1/desktop/models', { method: 'GET', signal: signal ?? AbortSignal.timeout(5000) })
    if (!response.ok) return []
    const { models } = await response.json()
    if (!Array.isArray(models)) return []
    return models.slice(0, 500).flatMap(value => {
      if (!value || typeof value !== 'object') return []
      const { id, name, provider, api_format, model, context_tokens, max_tokens } = value
      if (typeof id !== 'string' || !uuid.test(id) || typeof name !== 'string' || !name || name.length > 120 ||
          !providers.has(provider) || !formats.has(api_format) || typeof model !== 'string' || !model || model.length > 200 ||
          !Number.isSafeInteger(context_tokens) || !Number.isSafeInteger(max_tokens) ||
          max_tokens < 1 || context_tokens < max_tokens) return []
      const config: ProviderConfig = {
        provider, api_format, base_url: session.origin + root, model, timeout_ms: 120_000,
        context_tokens, max_tokens, web_search_enabled: false,
        image: false, audio: false, video: false,
      }
      return [{ id: scope(session) + id, name, config }]
    })
  }

  return {
    async list() {
      return (await load().catch(() => [])).map(({ id, name }) => ({ id, model: '咕咕云 · ' + name }))
    },
    async resolve(id: string) {
      const model = (await load().catch(() => [])).find(model => model.id === id)
      if (!model) throw new DesktopError('model_unavailable', '咕咕云模型不可用，请检查账号登录和网络')
      return { id, config: model.config }
    },
    async authorize(id: unknown, target: unknown) {
      const session = await sessions.read()
      if (session?.provider !== 'official-saas' || !cloudModelPresetId(id) || typeof id !== 'string' || !id.startsWith(scope(session)) || typeof target !== 'string' ||
          !['/chat/completions', '/responses', '/messages'].some(path => target === session.origin + root + path))
        throw new DesktopError('model_unavailable', '咕咕云模型账号会话已变更')
      return session.token
    },
  }
}
