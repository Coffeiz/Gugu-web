import { createHash } from 'node:crypto'
import { bindRemoteSession, createRemoteAuthClient } from '@gugu/auth/client'
import type { RemoteCreditBalances, RemoteSession } from '@gugu/auth/contracts'
import { chatReasoningOptions, type ProviderConfig } from '@gugu/model-gateway/providers'
import { cloudModelPresetId, cloudSearchUrl, cloudObjectUploadUrl, cloudVideoUploadUrl, desktopCloudInferencePath } from '@gugu/core/desktop/model-transport'
import { DesktopError } from '../../../core-host.js'

const root = desktopCloudInferencePath
const formats = new Set(['openai', 'responses', 'anthropic'])
const providers = new Set(['openai', 'anthropic', 'qwen', 'glm', 'glm-coding', 'deepseek', 'minimax', 'mimo'])
const catalogMaxAge = 60_000
const retryDelay = 10_000
const balanceRefreshInterval = 5_000
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function scope(session: RemoteSession) {
  return 'cloud_' + createHash('sha256').update(JSON.stringify([session.origin, session.accountId])).digest('hex').slice(0, 20) + '_'
}

export function createDesktopCloudModels(sessions: { read(): Promise<RemoteSession | null> }, request: typeof fetch) {
  async function load(session: RemoteSession) {
    const send = bindRemoteSession(request)(session)
    if (!send) return []
    const response = await send('/api/v1/desktop/models', {
      method: 'GET', signal: AbortSignal.timeout(5000),
    })
    if (response.status === 401 || response.status === 403) return []
    if (!response.ok) throw new Error('云模型目录暂不可用')
    const { models } = await response.json()
    if (!Array.isArray(models)) throw new Error('云模型目录响应无效')
    return models.slice(0, 500).flatMap(value => {
      if (!value || typeof value !== 'object') return []
      const { id, name, provider, api_format, model, context_tokens, max_tokens, thinking_mode, image, audio, video, url_media, web_search_enabled, free } = value
      if (typeof id !== 'string' || !uuid.test(id) || typeof name !== 'string' || !name || name.length > 200 ||
          !providers.has(provider) || !formats.has(api_format) || typeof model !== 'string' || !model || model.length > 200 ||
          !Number.isSafeInteger(context_tokens) || !Number.isSafeInteger(max_tokens) ||
          max_tokens < 1 || context_tokens < max_tokens) return []
      const config: ProviderConfig = {
        provider, api_format, managed_reasoning: true, base_url: session.origin + root, model, timeout_ms: 120_000,
        context_tokens, max_tokens, web_search_enabled: web_search_enabled === true,
        cloud_url_media: Array.isArray(url_media) ? url_media.filter(kind => kind === 'image' || kind === 'video') : [],
        image: image === true, audio: audio === true, video: video === true,
        ...(thinking_mode === 'disabled' || thinking_mode === 'adaptive' ? { thinking: thinking_mode } :
          typeof thinking_mode === 'string' && /^(minimal|low|medium|high|xhigh|max)$/.test(thinking_mode)
            ? { thinking: 'adaptive', reasoning_effort: thinking_mode } : {}),
      }
      return [{ id: scope(session) + id, name, config, free: free === true, paid: free === false }]
    })
  }

  type Models = Awaited<ReturnType<typeof load>>
  type Catalog = {
    session: RemoteSession
    models?: Models
    validUntil: number
    retryAfter: number
    pending?: Promise<Models | undefined>
  }
  let catalog: Catalog | undefined
  type ZeroBalance = { session: RemoteSession; nextRefreshAt: number; refreshing: boolean }
  let zeroBalance: ZeroBalance | undefined
  const accountClient = createRemoteAuthClient(request)

  function rememberBalance(session: RemoteSession, balances: RemoteCreditBalances) {
    zeroBalance = balances.freeRemaining <= 0 && balances.paid <= 0
      ? { session, nextRefreshAt: Date.now() + balanceRefreshInterval, refreshing: false } : undefined
  }

  async function knownZeroBalance() {
    const balance = zeroBalance
    if (!balance) return false
    const session = await sessions.read()
    return zeroBalance === balance && session?.provider === 'managed'
      && session.origin === balance.session.origin && session.accountId === balance.session.accountId
      && session.token === balance.session.token
  }

  function refreshZeroBalance(balance: ZeroBalance) {
    if (balance.refreshing || Date.now() < balance.nextRefreshAt) return
    balance.refreshing = true
    balance.nextRefreshAt = Date.now() + balanceRefreshInterval
    // 先拦截已知无额度的发送；后台查到账后，下一次发送即可继续。
    void accountClient.creditBalances(balance.session).then(async updated => {
      if (zeroBalance === balance && await knownZeroBalance() && zeroBalance === balance)
        rememberBalance(balance.session, updated)
    }).catch(() => { /* 网络失败保留最近确认的余额。 */ }).finally(() => { balance.refreshing = false })
  }

  async function currentCatalog() {
    const session = await sessions.read()
    if (session?.provider !== 'managed') {
      catalog = undefined
      return undefined
    }
    if (catalog?.session.origin === session.origin && catalog.session.accountId === session.accountId
      && catalog.session.token === session.token) return catalog
    catalog = { session, validUntil: 0, retryAfter: 0 }
    return catalog
  }

  function refresh(target: Catalog): Promise<Models | undefined> {
    if (target.validUntil > Date.now()) return Promise.resolve(target.models)
    if (target.pending) return target.pending
    if (target.retryAfter > Date.now()) return Promise.resolve(undefined)
    target.pending = load(target.session).then(models => {
      target.models = models
      target.validUntil = Date.now() + catalogMaxAge
      return models
    }).catch(() => {
      target.retryAfter = Date.now() + retryDelay
      return undefined
    }).finally(() => { target.pending = undefined })
    return target.pending
  }

  return {
    rememberBalance,
    knownZeroBalance,
    async blocksSend(id: string) {
      const target = catalog
      if (!target) return false
      const zero = zeroBalance
      if (!zero || zero.session.token !== target.session.token || zero.session.origin !== target.session.origin
        || zero.session.accountId !== target.session.accountId || !await knownZeroBalance()
        || zeroBalance !== zero || catalog !== target || !target.models?.some(model => model.id === id && model.paid)) return false
      refreshZeroBalance(zero)
      return true
    },
    async isCurrentAccount(id: string) {
      const session = await sessions.read()
      return session?.provider === 'managed' && id.startsWith(scope(session))
    },
    async list(waitForRefresh = false) {
      const target = await currentCatalog()
      if (!target) return { items: [] }
      const update = refresh(target)
      const background = !waitForRefresh && target.models !== undefined
      const models = background ? target.models : (await update ?? target.models)
      if (!background && await currentCatalog() !== target) return { items: [] }
      return {
        items: (models ?? []).map(({ id, name, free, config }) => ({ id, free, provider: config.provider, ...chatReasoningOptions(config), model: '咕咕云 · ' + name })),
        ...(background && target.pending ? { refreshing: true as const } : {}),
      }
    },
    async resolve(id: string) {
      const target = await currentCatalog()
      if (!target) throw new DesktopError('model_unavailable', '咕咕云模型不可用，请检查账号登录和网络')
      const update = refresh(target)
      // 已知预设可短暂使用上一次配置，网关仍校验账号与预设；冷缓存或过旧缓存等待刷新。
      const selected = target.validUntil + catalogMaxAge > Date.now()
        ? target.models?.find(model => model.id === id) : undefined
      const model = selected ?? (await update)?.find(model => model.id === id)
      if (!model || await currentCatalog() !== target) throw new DesktopError('model_unavailable', '咕咕云模型不可用，请检查账号登录和网络')
      return { id, config: model.config }
    },
    async authorize(id: unknown, target: unknown) {
      const session = await sessions.read()
      const presetId = cloudModelPresetId(id)
      if (session?.provider !== 'managed' || !presetId || typeof id !== 'string' || !id.startsWith(scope(session)))
        throw new DesktopError('model_unavailable', '咕咕云模型账号会话已变更')
      const base = session.origin + root
      if (target !== cloudSearchUrl(base, presetId) && target !== cloudVideoUploadUrl(base, presetId) && target !== cloudObjectUploadUrl(base, presetId) &&
          !['/chat/completions', '/responses', '/messages'].some(path => target === base + path))
        throw new DesktopError('model_unavailable', '咕咕云模型请求地址无效')
      return session.token
    },
  }
}
