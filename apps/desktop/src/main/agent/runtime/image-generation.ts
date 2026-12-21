import { desktopDownloadWriter } from '#core-source/runtime/desktop-web-download.js'
import { saveAgentDownloadTo } from '#core-source/agent/tools/web/download-to-disk.js'
import { createImageGenerationTool, imageGenerationConfirmationSummary, imageGenerationDestination, inspectGenerationImage, type ImageGenerationPorts } from '#core-source/agent/tools/media-generation/index.js'
import { CoreError } from '#core-source/contracts/index.js'
import { createSqliteToolConfirmation } from '#core-source/agent/interactions/sqlite-confirmation.js'

export async function bindDesktopImageGeneration(options: {
  core: ImageGenerationPorts['core']
  sessionId: number | null
  ownerId: string
  enabled: boolean
  sendImAttachment?: ImageGenerationPorts['sendImAttachment']
  allowConfirmation: boolean
  dataDirectory: string
  authorizeOwner?: ImageGenerationPorts['authorize']
  authorizeWrite: Parameters<typeof createSqliteToolConfirmation>[1]
  digest(value: unknown): string
  hostRequest(method: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>
  openReference: ImageGenerationPorts['openReference']
  withTransport: ImageGenerationPorts['withTransport']
  readPreferences(): Promise<{ automaticMode: boolean }>
}) {
  const { core, ownerId, authorizeWrite, digest, hostRequest } = options
  const { db } = core
  const imageConfirmation = createSqliteToolConfirmation(db, authorizeWrite, 'generate_image', async (_tx, identity, input, snapshot) => {
    const { n = 1, reference_images = [] } = input as { n?: number; reference_images?: unknown[] }
    const binding = await imageBinding(identity, new AbortController().signal)
    if (!binding || binding.version !== snapshot.versionsDigest) throw new CoreError('conflict', '当前生图配置已变化，请重新发起')
    if ('managed' in binding && !('selfHosted' in binding)) {
      const [whole = '0', decimal = ''] = binding.priceCny.split('.')
      const millionths = BigInt(whole) * 1_000_000n + BigInt(decimal.padEnd(6, '0'))
      const credits = Number((millionths * BigInt(n) + 99n) / 100n) / 10
      return `将通过咕咕云生成 ${n} 张图片，预计最多扣除 ${credits} 积分，并发送 ${reference_images.length} 张参考图`
    }
    return imageGenerationConfirmationSummary(binding, reference_images.length, n)
  })
  const imageBinding: ImageGenerationPorts['binding'] = async (_identity, signal) => {
    const result = await hostRequest('agent.media.imageGeneration', {}, signal).catch(() => {
      signal.throwIfAborted()
      return null
    })
    if (result && typeof result === 'object' && 'selfHosted' in result && result.selfHosted === true
      && 'version' in result && typeof result.version === 'string' && 'model' in result && typeof result.model === 'string'
      && 'provider' in result && (result.provider === 'minimax' || result.provider === 'volcengine')) {
      return { managed: true, selfHosted: true, version: result.version, model: result.model, provider: result.provider }
    }
    if (result && typeof result === 'object' && 'managed' in result && result.managed === true &&
      'version' in result && typeof result.version === 'string' && 'priceCny' in result && typeof result.priceCny === 'string' && /^\d{1,4}(?:\.\d{1,6})?$/.test(result.priceCny)) {
      return { managed: true, version: result.version, priceCny: result.priceCny }
    }
    if (!result || typeof result !== 'object' || !('apiKey' in result) || typeof result.apiKey !== 'string'
      || !/^[\x21-\x7e]+$/u.test(result.apiKey) || !('baseUrl' in result) || typeof result.baseUrl !== 'string'
      || !('version' in result) || typeof result.version !== 'string') return null
    const { apiKey, baseUrl, version } = result
    if (!('provider' in result) || result.provider === 'minimax') return { apiKey, baseUrl, version }
    if (result.provider !== 'volcengine' || !('model' in result) || typeof result.model !== 'string') return null
    const target = imageGenerationDestination({ provider: result.provider, api_format: 'ark-image', base_url: baseUrl, model: result.model })
    return target?.provider === 'volcengine' ? { provider: target.provider, model: target.model, apiKey, baseUrl: target.base_url, version } : null
  }
  const selectedImageModel = options.enabled && core.receipts
    ? await imageBinding({ ownerId, sessionId: String(options.sessionId), runId: '' }, new AbortController().signal)
    : null
  const authorize: ImageGenerationPorts['authorize'] = async (identity, signal) =>
    await authorizeWrite(db, identity, signal) && (!options.authorizeOwner || await options.authorizeOwner(identity, signal))
  const imageGeneration = selectedImageModel ? createImageGenerationTool({
    core, authorize, binding: imageBinding,
    sendImAttachment: options.sendImAttachment,
    withTransport: options.withTransport,
    async generateManaged(version, requestId, args, references, signal) {
      const { reference_images: _paths, ...parameters } = args as Record<string, unknown>
      const result = await hostRequest('agent.media.generateCloudImage', {
        version, requestId, args: parameters, references: references.map(image => Buffer.from(image.bytes).toString('base64')),
      }, signal) as { images?: string[] }
      if (!Array.isArray(result?.images)) throw new Error('云端生图结果无效')
      return result.images.map(image => inspectGenerationImage(Buffer.from(image, 'base64')))
    },
    async openReference(reference, scope, call) {
      return options.openReference(reference, scope, call)
    },
    async confirm(scope, call, { fingerprint }) {
      if (!scope.resolution && (await options.readPreferences()).automaticMode) return true
      if (!options.allowConfirmation) return { error: '当前 IM 渠道需要开启自动模式才能生图' }
      const args = digest(call.input)
      const snapshot = { targetsDigest: fingerprint, versionsDigest: selectedImageModel.version, targetIds: {} }
      if (!scope.resolution) {
        const result = await imageConfirmation.gate.prepare(call, scope, args, snapshot)
        return result.ok ? { kind: 'waiting', interaction: result.value } : { error: '无法申请生图确认' }
      }
      const result = await imageConfirmation.gate.verify(call, scope, args, snapshot)
      return result.ok && await db.transaction().execute(tx => imageConfirmation.claim(tx, result.value, scope.signal))
        ? true : { error: '生图授权、配置或参考图已变化，请重新发起' }
    },
    async store(scope, call, name, bytes) {
      const { identity, signal } = scope
      const target = await hostRequest('agent.files.downloadTarget', {}, signal)
      if (typeof target !== 'string' || !target) throw new Error('个人文件目录不可用')
      const write = desktopDownloadWriter({
        dataRoot: options.dataDirectory,
        commit: (input, active) => hostRequest('agent.files.commitDownload', input, active),
      }, target)
      const saved = await saveAgentDownloadTo(name, [bytes], scope, call,
        () => authorize(identity, signal), write)
      return saved.value
    },
  }, selectedImageModel) : undefined
  return { imageGeneration, imageConfirmation }
}
