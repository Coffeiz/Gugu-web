import { createImageGenerationTool, inspectGenerationImage, type ImageGenerationPorts } from '#core-source/agent/tools/media-generation/index.js'
import { stageDesktopChatAttachment } from '#core-source/agent/attachments/desktop-store.js'
import { createSqliteToolConfirmation } from '#core-source/agent/interactions/sqlite-confirmation.js'
import { dataContext } from '#core-source/contracts/index.js'
import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { removeDesktopAgentAttachmentFiles, writeDesktopAgentAttachment } from '../attachments.js'

export async function bindDesktopImageGeneration(options: {
  core: ImageGenerationPorts['core']
  sessionId: number | null
  ownerId: string
  enabled: boolean
  sendImAttachment?: ImageGenerationPorts['sendImAttachment']
  allowConfirmation: boolean
  dataDirectory: string
  authorizeWrite: Parameters<typeof createSqliteToolConfirmation>[1]
  digest(value: unknown): string
  hostRequest(method: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<unknown>
  openReference: ImageGenerationPorts['openReference']
  withTransport: ImageGenerationPorts['withTransport']
  readPreferences(): Promise<{ automaticMode: boolean }>
}) {
  const { core, ownerId, authorizeWrite, digest, hostRequest } = options
  const { db } = core
  const imageConfirmation = createSqliteToolConfirmation(db, authorizeWrite, 'generate_image', async (_tx, _identity, input) => {
    const { n = 1, reference_images = [] } = input as { n?: number; reference_images?: unknown[] }
    const binding = await imageBinding({ ownerId, sessionId: String(options.sessionId), runId: '' }, new AbortController().signal)
    if (binding && 'managed' in binding) {
      const [whole = '0', decimal = ''] = binding.priceCny.split('.')
      const millionths = BigInt(whole) * 1_000_000n + BigInt(decimal.padEnd(6, '0'))
      const credits = Number((millionths * BigInt(n) + 99n) / 100n) / 10
      return `将通过咕咕云生成 ${n} 张图片，预计最多扣除 ${credits} 积分，并发送 ${reference_images.length} 张参考图`
    }
    return `将向 MiniMax 发送 ${reference_images.length} 张参考图并请求生成 ${n} 张图片，可能产生费用`
  })
  const imageBinding: ImageGenerationPorts['binding'] = async (_identity, signal) => {
    const result = await hostRequest('agent.media.imageGeneration', {}, signal).catch(() => {
      signal.throwIfAborted()
      return null
    })
    if (result && typeof result === 'object' && 'managed' in result && result.managed === true &&
      'version' in result && typeof result.version === 'string' && 'priceCny' in result && typeof result.priceCny === 'string' && /^\d{1,4}(?:\.\d{1,6})?$/.test(result.priceCny)) {
      return { managed: true, version: result.version, priceCny: result.priceCny }
    }
    return result && typeof result === 'object' && 'apiKey' in result && typeof result.apiKey === 'string'
      && /^[\x21-\x7e]+$/u.test(result.apiKey) && 'baseUrl' in result && typeof result.baseUrl === 'string' && 'version' in result && typeof result.version === 'string'
      ? { apiKey: result.apiKey, baseUrl: result.baseUrl, version: result.version } : null
  }
  const selectedImageModel = options.enabled && core.receipts
    ? await imageBinding({ ownerId, sessionId: String(options.sessionId), runId: '' }, new AbortController().signal)
    : null
  const imageGeneration = selectedImageModel ? createImageGenerationTool({
    core, authorize: (identity, signal) => authorizeWrite(db, identity, signal), binding: imageBinding,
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
    async store(identity, image, ordinal, signal) {
      const attachId = randomUUID().replaceAll('-', '')
      const directory = options.dataDirectory
      const owner = dataContext(identity.ownerId).ownerId.replaceAll('-', '')
      const name = `生成图片 ${ordinal}`
      await writeDesktopAgentAttachment(directory, attachId, image.bytes)
      try {
        await db.transaction().execute(async tx => {
          if (!await authorizeWrite(tx, identity, signal)) throw new Error('生图授权已变化')
          await stageDesktopChatAttachment(tx, identity.ownerId, {
            attachId, name, ext: image.extension, mime: image.mime, size: image.bytes.byteLength, voice: false,
          })
          const { rows: [admitted] } = await sql<{ user_message_id: number }>`SELECT user_message_id FROM agent_run_admissions
            WHERE user_id=${owner} AND session_id=${identity.sessionId} AND run_id=${identity.runId}`.execute(tx)
          if (!admitted) throw new Error('生图会话已失效')
          const updated = await sql`UPDATE chat_attachments SET state='attached',message_id=${admitted.user_message_id},
            img_width=${image.width},img_height=${image.height},attached_at=${new Date().toISOString()}
            WHERE user_id=${owner} AND attach_id=${attachId} AND state='draft'`.execute(tx)
          if (updated.numAffectedRows !== 1n) throw new Error('生图附件状态已变化')
        })
      } catch (error) {
        await removeDesktopAgentAttachmentFiles(directory, [attachId])
        throw error
      }
      return { attach_id: attachId, name, ext: image.extension, kind: 'image', size_bytes: image.bytes.byteLength,
        img_width: image.width, img_height: image.height }
    },
  }, selectedImageModel) : undefined
  return { imageGeneration, imageConfirmation }
}
