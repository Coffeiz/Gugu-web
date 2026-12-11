import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createImageGenerationTool, MINIMAX_IMAGE_MODEL, minimaxImageOrigin, type ImageGenerationPorts } from '@gugu/core/tools/media-generation'
import type { Pool } from 'pg'
import { readConfigOverride } from '../../../adapters/config/config-override-file.js'
import { createConfiguredByokEnvelope } from '../../byok/crypto.js'
import { createByokGateReader } from '../../byok/policy.js'
import type { EmbeddingCredentialEnvelope } from '../../byok/store.js'
import { createPostgresAgentAttachmentUploadOperations } from '../attachments/persistence.js'
import type { AgentDispatchLease } from '../run/dispatch.js'
import type { createWebAgentToolConfirmation } from './confirm.js'
import { readActiveImagePreset } from './image-presets.js'
import { createWebMediaReaders } from './files/media.js'

export async function bindWebImageGeneration(options: {
  pool: Pool
  core: ImageGenerationPorts['core']
  lease: AgentDispatchLease
  configurationPath: string
  env: NodeJS.ProcessEnv
  storageRoot: string
  authorizeConfiguration(): Promise<boolean>
  authorize(): Promise<boolean>
  automatic(): Promise<boolean>
  mount: Parameters<typeof createWebMediaReaders>[0]['mount']
  download: NonNullable<Parameters<typeof createWebMediaReaders>[0]['attachments']>['download']
  confirmation?: ReturnType<typeof createWebAgentToolConfirmation>
  withTransport: ImageGenerationPorts['withTransport']
}) {
  const { pool, core, lease, configurationPath, env, confirmation } = options
  if (!core.receipts || (lease.input.source !== 'web'
    && !(lease.input.source === 'im' && lease.input.im.chatType === 'c2c'))) return
  if (!confirmation && (lease.input.source !== 'im' || !await options.automatic())) return
  const owner = lease.identity.ownerId
  const enabled = createByokGateReader(configurationPath, env)
  const authorize: ImageGenerationPorts['authorize'] = async (identity, signal) => {
    signal.throwIfAborted()
    return identity.ownerId === owner && identity.sessionId === lease.identity.sessionId
      && identity.runId === lease.identity.runId && await options.authorize()
  }
  const readBinding = async () => {
    const document = readConfigOverride(configurationPath)
    const rows = enabled() ? (await pool.query<EmbeddingCredentialEnvelope & { id: string; base_url: string }>(
      `SELECT c.id,c.base_url,c.encrypted_value,c.nonce,c.encrypted_data_key,c.key_version
       FROM user_provider_credentials c JOIN users u ON u.id=c.user_id
       WHERE c.user_id=$1 AND c.capability='image_generation' AND c.enabled IS TRUE AND c.provider='minimax'
       AND c.api_format='minimax-image' AND c.model=$2 AND u.is_active IS TRUE
       AND COALESCE(u.account_status,'active')='active' ORDER BY c.id LIMIT 1`,
      [owner, MINIMAX_IMAGE_MODEL])).rows : []
    const [row] = rows
    if (!row) {
      const preset = readActiveImagePreset(document)
      if (!preset) return null
      try {
        const apiKey = await createConfiguredByokEnvelope(env).decrypt(preset.credential)
        return /^[\x21-\x7e]+$/u.test(apiKey)
          ? { apiKey, baseUrl: preset.base_url, version: createHash('sha256').update(JSON.stringify(preset)).digest('hex') } : null
      } catch { return null }
    }
    const baseUrl = minimaxImageOrigin(row.base_url)
    if (!baseUrl) return null
    try {
      const apiKey = await createConfiguredByokEnvelope(env).decrypt({
        ciphertext: row.encrypted_value, nonce: row.nonce, encryptedDataKey: row.encrypted_data_key, keyVersion: row.key_version,
      })
      return /^[\x21-\x7e]+$/u.test(apiKey) ? { apiKey, baseUrl, version: createHash('sha256').update(JSON.stringify(row)).digest('hex') } : null
    } catch { return null }
  }
  if (!await options.authorizeConfiguration()) return
  const selected = await readBinding()
  if (!selected) return
  const binding: ImageGenerationPorts['binding'] = async (identity, signal) =>
    await authorize(identity, signal) ? await readBinding() : null
  const media = createWebMediaReaders({ authorize, currentSessionOnly: true, mount: options.mount, attachments: { pool, download: options.download } })
  const upload = createPostgresAgentAttachmentUploadOperations(pool, options.storageRoot)
  return createImageGenerationTool({
    core, authorize, binding, withTransport: options.withTransport,
    async openReference(reference, scope, call) {
      return 'path' in reference ? media.openPath(scope.identity, reference.path, scope.signal, scope, call)
        : await media.openAttachment?.(scope.identity, reference.attach_id, scope.signal) ?? null
    },
    async confirm(scope, call, { references, count, fingerprint }) {
      if (!scope.resolution && await options.automatic()) return true
      if (!confirmation) return { error: '当前 IM 渠道需要开启自动模式才能生图' }
      const args = createHash('sha256').update(JSON.stringify(call.input)).digest('hex')
      const snapshot = { targetsDigest: fingerprint, versionsDigest: selected.version, targetIds: {},
        displaySummary: `将向 MiniMax 发送 ${references} 张参考图并请求生成 ${count} 张图片，可能产生费用` }
      if (!scope.resolution) {
        const result = await confirmation.gate.prepare(call, scope, args, snapshot)
        return result.ok ? { kind: 'waiting', interaction: result.value } : { error: '无法申请生图确认' }
      }
      const result = await confirmation.gate.verify(call, scope, args, snapshot)
      return result.ok && await core.db.transaction().execute(tx => confirmation.claim(tx, result.value, scope.signal))
        ? true : { error: '生图权限、配置或参考图已变化，请重新发起' }
    },
    async store(identity, image, ordinal, signal) {
      const directory = await mkdtemp(join(tmpdir(), 'gugu-generated-image-'))
      try {
        const path = join(directory, 'image')
        const name = `生成图片 ${ordinal}`
        await writeFile(path, image.bytes, { mode: 0o600, signal })
        if (!await authorize(identity, signal)) throw new Error('生图授权已变化')
        const file = await upload.stage(owner, {
          path, name, ext: image.extension, mime: image.mime, size: image.bytes.length, voice: false,
          generatedFor: { sessionId: identity.sessionId, runId: identity.runId, messageId: lease.input.userMessageId,
            token: lease.token, fence: lease.fence },
        })
        return { attach_id: file.attach_id, name, ext: image.extension, kind: 'image', size_bytes: image.bytes.length,
          img_width: image.width, img_height: image.height }
      } finally { await rm(directory, { recursive: true, force: true }) }
    },
  }, selected)
}
