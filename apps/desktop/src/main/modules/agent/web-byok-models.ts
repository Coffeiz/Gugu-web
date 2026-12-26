import { combineAccountModels, hostModelCatalog } from '@gugu/model-gateway/catalog'
import { createHash } from 'node:crypto'
import { bindRemoteSession } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import { desktopByokEndpoints, desktopByokInferenceRoot, desktopByokModelPath, desktopByokModelSchema, desktopByokModelIdPattern } from '@gugu/model-gateway/desktop-inference'
import { createRemoteByokClient, RemoteByokError } from '@gugu/core/byok/client'
import { DesktopError } from '../../core-host.js'

function accountScope(session: RemoteSession) {
  return createHash('sha256').update(JSON.stringify([session.origin, session.accountId])).digest('hex').slice(0, 20)
}

function accountPrefix(session: RemoteSession) {
  return 'web_' + accountScope(session) + '_'
}

function modelUnavailable() {
  return new DesktopError('model_unavailable', '无法使用账号当前模型，请检查登录状态、服务器版本和模型配置')
}

export function createDesktopWebByokModels(sessions: { read(): Promise<RemoteSession | null> }, request: typeof fetch) {
  const bind = bindRemoteSession(request)
  const byok = createRemoteByokClient(bind)
  async function send(session: RemoteSession, path: string, init: RequestInit) {
    const fetchBound = bind(session)
    if (!fetchBound) throw modelUnavailable()
    const response = await fetchBound(path, { ...init, signal: AbortSignal.timeout(10_000) }).catch(() => { throw modelUnavailable() })
    if (!response.ok) {
      await response.body?.cancel()
      throw modelUnavailable()
    }
    return response
  }

  async function requireSameAccount(session: RemoteSession) {
    const current = await sessions.read()
    if (!current || current.token !== session.token || current.origin !== session.origin || current.accountId !== session.accountId) throw modelUnavailable()
  }

  return {
    async currentScope() {
      const session = await sessions.read()
      return session?.provider === 'self-hosted' ? accountScope(session) : undefined
    },
    async auxiliary(kind: 'image_generation' | 'speech_to_text', id?: string, scope?: string) {
      const session = await sessions.read()
      if (!session || session.provider !== 'self-hosted') {
        if (id) throw modelUnavailable()
        return null
      }
      const path = '/api/v1/byok/models/' + kind
      if (id) {
        if (scope !== accountScope(session)) throw modelUnavailable()
        await send(session,path,{ method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({id}) })
        await requireSameAccount(session)
        return null
      }
      const catalog = hostModelCatalog.parse(await (await send(session,path,{})).json())
      await requireSameAccount(session)
      return { catalog, scope: accountScope(session) }
    },
    async listCurrent() {
      const session = await sessions.read()
      if (!session || session.provider !== 'self-hosted') return null
      const catalog = await byok(session, { action: 'list' }).catch(error => {
        if (error instanceof RemoteByokError && error.code === 'forbidden') return null
        throw modelUnavailable()
      })
      if (catalog && !('items' in catalog)) throw modelUnavailable()
      await requireSameAccount(session)
      const prefix = accountPrefix(session)
      const host = hostModelCatalog.parse(await (await send(session, '/api/v1/byok/models/llm', {})).json())
      await requireSameAccount(session)
      const models = combineAccountModels(host, (catalog?.items ?? []).filter(item => item.capability === 'llm'))
      const scoped = (id: string) => prefix + id.replace('preset:', 'preset_')
      return {
        scope: accountScope(session),
        defaultId: models.defaultId ? scoped(models.defaultId) : null,
        items: models.items.map(item => ({ ...item, id: scoped(item.id) })),
      }
    },
    async selectCurrent(id: string, scope: string) {
      const session = await sessions.read()
      if (!session || session.provider !== 'self-hosted' || accountScope(session) !== scope) throw modelUnavailable()
      const prefix = accountPrefix(session)
      if (id.startsWith(prefix + 'preset_')) {
        await send(session, '/api/v1/byok/models/llm', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id.slice(prefix.length).replace('preset_', 'preset:') }),
        })
        await requireSameAccount(session)
        return true
      }
      const credentialId = id === prefix + 'platform' ? null
        : id.startsWith(prefix) && /^\d{1,16}$/.test(id.slice(prefix.length)) ? Number(id.slice(prefix.length)) : 0
      if (credentialId !== null && (!Number.isSafeInteger(credentialId) || credentialId < 1)) throw modelUnavailable()
      await send(session, '/api/v1/byok/llm-selection', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential_id: credentialId }),
      })
      await requireSameAccount(session)
      return true
    },
    async resolveCurrent(modelId?: string) {
      const match = modelId === undefined ? null : desktopByokModelIdPattern.exec(modelId)
      const catalogId = modelId === undefined ? null : /^web_([a-f0-9]{20})_(platform|preset_[A-Za-z0-9_-]{1,128}|[1-9][0-9]{0,15})$/.exec(modelId)
      if (modelId !== undefined && !match && !catalogId) return null
      const session = await sessions.read()
      if (!session || session.provider !== 'self-hosted') {
        if (match || catalogId) throw new DesktopError('model_unavailable', '原账号模型不可用，请重新登录原账号')
        return null
      }
      if (match && match[2] !== accountScope(session)) throw modelUnavailable()
      if (catalogId && catalogId[1] !== accountScope(session)) throw modelUnavailable()
      const credentialId = catalogId ? catalogId[2] === 'platform' ? null : catalogId[2]!.startsWith('preset_') ? catalogId[2]!.replace('preset_', 'preset:') : Number(catalogId[2]) : undefined
      if (typeof credentialId === 'number' && !Number.isSafeInteger(credentialId)) throw modelUnavailable()
      const ref = match?.[1]
      const response = await send(session, desktopByokModelPath, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref, credential_id: credentialId }),
      })
      const result = desktopByokModelSchema.safeParse(await response.json())
      if (!result.success || (ref !== undefined && ref !== result.data.ref)) throw modelUnavailable()
      await requireSameAccount(session)
      const { ref: boundRef, ...model } = result.data
      const nativeOllama = model.api_format === 'ollama'
      return {
        id: boundRef + '_' + accountScope(session),
        config: {
          ...model,
          ...(model.provider === 'ollama' ? { ollama_api_mode: nativeOllama ? 'native' : 'openai' } : {}),
          base_url: session.origin + desktopByokInferenceRoot + (nativeOllama ? '/api' : ''),
          timeout_ms: 180_000, web_search_enabled: false,
        },
      }
    },
    async authorize(id: unknown, target: unknown) {
      const session = await sessions.read()
      const match = typeof id === 'string' ? desktopByokModelIdPattern.exec(id) : null
      if (!session || session.provider !== 'self-hosted' || !match || match[2] !== accountScope(session) ||
        !Object.values(desktopByokEndpoints).some(path => target === session.origin + desktopByokInferenceRoot + path)) throw modelUnavailable()
      return session.token
    },
  }
}
