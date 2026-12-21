import { preferredPreset } from './preference.js'
import { createHash, timingSafeEqual } from 'node:crypto'
import { Buffer } from 'node:buffer'
import type { Pool } from 'pg'
import { DEFAULT_LLM_CONTEXT_TOKENS, DEFAULT_LLM_OUTPUT_TOKENS } from '@gugu/core/contracts'
import { capabilitySnapshot, normalizedApiKey, providerSelection, type JsonObject, type ProviderConfig, type ProviderTransport } from '@gugu/core/providers'
import { desktopByokEndpoints, desktopByokModelSchema, desktopByokRefPattern, desktopPlatformRefPattern } from '@gugu/core/byok/desktop-inference'
import { resolveByokLlmAsync } from '../agent/llm/byok.js'
import { readPostgresLlmCredentialSnapshot, type ByokCredential } from './store.js'
import { ByokDisabled } from '@gugu/core/agent/config'
import type { createDesktopPlatformModel } from './desktop-platform-model.js'
import type { createDesktopPlatformQuota } from './desktop-platform-quota.js'
import { platformModelWire } from './desktop-platform-wire.js'
import { createDesktopPlatformUsage } from './desktop-platform-usage.js'
import { withPostgresTransaction } from '../../adapters/database/postgres-transaction.js'

class DesktopModelUnavailable extends Error {
  readonly statusCode = 409
  constructor() { super('账号模型不可用，请在模型配置中检查当前选择') }
}

// 不向桌面转发上游意外回显的鉴权值，匹配跨响应块的内容。
async function* rejectEchoedKey(body: AsyncIterable<Uint8Array>, key: string) {
  if (!key) { yield* body; return }
  const candidates = [Buffer.from(key), Buffer.from(JSON.stringify(key).slice(1, -1))]
  let tail = Buffer.alloc(0)
  for await (const chunk of body) {
    const bytes = tail.length ? Buffer.concat([tail, chunk]) : Buffer.from(chunk)
    if (candidates.some(value => bytes.includes(value))) throw new DesktopModelUnavailable()
    let end = bytes.length
    for (const candidate of candidates) {
      const start = Math.max(0, bytes.length - candidate.length + 1)
      for (let i = start; i < end; i++) {
        if (bytes[i] === candidate[0] && bytes.subarray(i).equals(candidate.subarray(0, bytes.length - i))) end = i
      }
    }
    if (end) yield bytes.subarray(0, end)
    tail = bytes.subarray(end)
  }
  if (tail.length) yield tail
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export function createDesktopByokInference(pool: Pick<Pool, 'connect'>, options: {
  secret: string
  enabled(): boolean
  decrypt(row: ByokCredential): Promise<string>
  createTransport(signal: AbortSignal): ProviderTransport
  platform?: {
    select: ReturnType<typeof createDesktopPlatformModel>
    admit: ReturnType<typeof createDesktopPlatformQuota>
    createTransport(config: ProviderConfig, signal: AbortSignal): ProviderTransport
  }
}) {
  async function resolveByok(owner: string, ref?: string, credentialId?: number) {
    const match = ref === undefined ? undefined : desktopByokRefPattern.exec(ref)
    const requestedId = match ? Number.parseInt(match[1]!, 36) : credentialId
    if (ref !== undefined && (!requestedId || !Number.isSafeInteger(requestedId))) throw new DesktopModelUnavailable()
    const snapshot = await withPostgresTransaction(pool, async client => {
      await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
      return readPostgresLlmCredentialSnapshot(client, owner, options.secret, requestedId)
    })
    if (!snapshot.credential || snapshot.credentialId === null) return null
    if (!options.enabled()) throw new ByokDisabled()
    const expectedRef = `byok_${Number(snapshot.credentialId).toString(36)}_${snapshot.credentialVersion.slice(0, 40)}`
    if (ref !== undefined && (ref.length !== expectedRef.length
      || !timingSafeEqual(Buffer.from(ref), Buffer.from(expectedRef)))) throw new DesktopModelUnavailable()
    const credential = snapshot.credential
    const config = await resolveByokLlmAsync<ProviderConfig>({
      model: '', context_tokens: DEFAULT_LLM_CONTEXT_TOKENS, max_tokens: DEFAULT_LLM_OUTPUT_TOKENS,
    }, credential, options.decrypt,
    (provider, api_format) => capabilitySnapshot({ provider, api_format, model: credential.model }).default_base_url)
      .catch(() => { throw new DesktopModelUnavailable() })
    if (!config.model || !config.base_url) throw new DesktopModelUnavailable()
    return { config, ref: expectedRef, release() {} }
  }

  async function resolve(owner: string, signal: AbortSignal, ref?: string, credentialId?: number | string | null) {
    const pinnedPlatform = ref !== undefined && desktopPlatformRefPattern.test(ref)
    const byok = pinnedPlatform || typeof credentialId === 'string' || credentialId === null ? null : await resolveByok(owner, ref, credentialId)
    if ((ref !== undefined && !pinnedPlatform || typeof credentialId === 'number') && !byok) throw new DesktopModelUnavailable()
    const platform = byok ? undefined : options.platform
    const selected = typeof credentialId === 'string' ? credentialId : undefined
    const preferred = platform && !ref && credentialId === undefined ? await withPostgresTransaction(pool,client => preferredPreset(client,owner,'llm')) : undefined
    const bound = byok ?? await platform?.select(owner, signal, ref, selected ?? (preferred && 'preset:' + preferred))
    if (!bound) throw new DesktopModelUnavailable()
    try {
      return { ...describe(bound.config, bound.ref, Boolean(platform)), platform, release: bound.release }
    } catch (error) {
      bound.release()
      throw error
    }
  }

  function describe(config: ProviderConfig, expectedRef: string, platform: boolean) {
    const selected = providerSelection({ ...config, api_key: normalizedApiKey(config.api_key) })
    const capabilities = selected.policy.capabilities(config)
    const metadata = desktopByokModelSchema.safeParse({
      ref: expectedRef, provider: config.provider, api_format: selected.driver.protocol, model: config.model,
      context_tokens: config.context_tokens ?? DEFAULT_LLM_CONTEXT_TOKENS, max_tokens: config.max_tokens ?? DEFAULT_LLM_OUTPUT_TOKENS, thinking: config.thinking,
      reasoning_effort: config.reasoning_effort, reasoning_persistence: platform ? 'off' : config.reasoning_persistence,
      image: config.image ?? capabilities.image, audio: config.audio ?? capabilities.audio,
      // 需要上传至厂商的原生视频路径使用另一套凭据授权，本代理只接收推理请求。
      video: false, image_detail: config.image_detail,
    })
    if (!metadata.success) throw new DesktopModelUnavailable()
    return { ...selected, metadata: metadata.data }
  }

  return {
    async describe(owner: string, ref?: string, credentialId?: number | string | null) {
      const bound = await resolve(owner, AbortSignal.timeout(10_000), ref, credentialId)
      try { return bound.metadata }
      finally { bound.release() }
    },
    async request(owner: string, ref: string, path: string, body: JsonObject, signal: AbortSignal) {
      const selected = await resolve(owner, signal, ref)
      const { platform, config, metadata } = selected
      let lease: Awaited<ReturnType<NonNullable<typeof platform>['admit']>> | undefined
      let transport: ProviderTransport | undefined
      let closed = false
      async function close() {
        if (closed) return
        closed = true
        try { await transport?.close?.() }
        finally {
          selected.release()
          await lease?.close()
        }
      }
      try {
        signal.throwIfAborted()
        if (path !== desktopByokEndpoints[metadata.api_format]) throw new DesktopModelUnavailable()
        let wire = body
        if (platform) {
          lease = await platform.admit(owner, {
            isByok: false,
            model: metadata.model, provider: metadata.provider,
          })
          wire = platformModelWire(metadata.api_format, body, owner, Math.min(metadata.max_tokens, lease.remaining))
        }
        signal.throwIfAborted()
        transport = platform ? platform.createTransport(config, signal) : options.createTransport(signal)
        const outbound = selected.driver.buildRequest({
          config, policy: selected.policy, signal,
          scope: { ownerId: owner, sessionId: 'desktop-inference', runId: ref, round: 0, modelIdentity: ref, accessScopeHash: '' },
          purpose: 'standalone', history: [{ role: 'user', content: '请求协议探针' }], system: '', tools: [],
        }, { transport, digest }, wire.stream === true)
        const response = await transport.request({
          ...outbound, allowLocal: Boolean(platform && outbound.allowLocal), timeoutMs: 120_000,
          body: { ...wire, model: config.model },
        }, signal)
        const clean = rejectEchoedKey(response.body, config.api_key ?? '')
        const account = lease
        async function* meteredBody() {
          const parser = createDesktopPlatformUsage(metadata.api_format, response.headers['content-type']?.split(';')[0]?.trim() ?? '')
          let length = 0
          try {
            for await (const chunk of clean) {
              length += chunk.byteLength
              parser.push(chunk)
              yield chunk
            }
          } finally {
            const usage = parser.finish()
            if (usage?.contextInput != null) await account?.record(usage)
            else if (length > 0) {
              // 上游未报用量时对已执行的请求计入估算，避免客户端通过断流获得免费推理。
              await account?.record({
                input: usage?.input || Math.min(metadata.context_tokens, Math.ceil(Buffer.byteLength(JSON.stringify(wire)) / 3)),
                output: usage?.output || Math.min(metadata.max_tokens, Math.ceil(length / 3)),
                cacheRead: usage?.cacheRead ?? 0, cacheWrite: usage?.cacheWrite ?? 0, contextInput: null,
              }, true)
            }
          }
        }
        return { response: { ...response, body: account ? meteredBody() : clean }, close, metered: Boolean(account) }
      } catch (error) {
        await close()
        throw error
      }
    },
  }
}

export type DesktopByokInference = ReturnType<typeof createDesktopByokInference>
