import { preferredPreset } from '../../byok/preference.js'
import { saveAgentDownload } from './files/downloads.js'
import { createHash } from 'node:crypto'
import { createImageGenerationTool, imageGenerationDestination, imageGenerationConfirmationSummary, type ImageGenerationPorts } from '@gugu/core/tools/media-generation'
import type { Pool } from 'pg'
import { readConfigOverride } from '../../../adapters/config/config-override-file.js'
import { createConfiguredByokEnvelope } from '../../byok/crypto.js'
import { createByokGateReader } from '../../byok/policy.js'
import type { EmbeddingCredentialEnvelope } from '../../byok/store.js'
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
  verifiedImOwner: boolean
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
    && !(lease.input.source === 'im' && options.verifiedImOwner))) return
  if (!confirmation && (lease.input.source !== 'im' || !await options.automatic())) return
  const owner = lease.identity.ownerId
  const authorize: ImageGenerationPorts['authorize'] = async (identity, signal) => {
    signal.throwIfAborted()
    return identity.ownerId === owner && identity.sessionId === lease.identity.sessionId
      && identity.runId === lease.identity.runId && await options.authorize()
  }
  const readBinding = () => readImageBinding(pool,owner,configurationPath,env)
  if (!await options.authorizeConfiguration()) return
  const selected = await readBinding()
  if (!selected) return
  const binding: ImageGenerationPorts['binding'] = async (identity, signal) =>
    await authorize(identity, signal) ? await readBinding() : null
  const media = createWebMediaReaders({ authorize, currentSessionOnly: true, mount: options.mount, attachments: { pool, download: options.download } })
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
      const snapshot = { targetsDigest: fingerprint, versionsDigest: selected.version, targetRefs: { image_binding: [selected.version] },
        displaySummary: imageGenerationConfirmationSummary(selected, references, count) }
      if (!scope.resolution) {
        const result = await confirmation.gate.prepare(call, scope, args, snapshot)
        return result.ok ? { kind: 'waiting', interaction: result.value } : { error: '无法申请生图确认' }
      }
      const result = await confirmation.gate.verify(call, scope, args, snapshot)
      return result.ok && await core.db.transaction().execute(tx => confirmation.claim(tx, result.value, scope.signal))
        ? true : { error: '生图权限、配置或参考图已变化，请重新发起' }
    },
    async store(scope, call, name, bytes) {
      const saved = await saveAgentDownload(options.storageRoot, name, [bytes], scope, call,
        () => authorize(scope.identity, scope.signal))
      return saved.value
    },
  }, selected)
}

export async function readImageBinding(pool: Pool, owner: string, configurationPath: string, env: NodeJS.ProcessEnv) {
    const enabled = createByokGateReader(configurationPath, env)
    const document = readConfigOverride(configurationPath)
    const rows = enabled() ? (await pool.query<EmbeddingCredentialEnvelope & {
      id: string; provider: string; api_format: string; model: string; base_url: string
    }>(
      `SELECT c.id,c.provider,c.api_format,c.model,c.base_url,c.encrypted_value,c.nonce,c.encrypted_data_key,c.key_version
       FROM user_provider_credentials c JOIN users u ON u.id=c.user_id
       WHERE c.user_id=$1 AND c.capability='image_generation' AND c.enabled IS TRUE
       AND u.is_active IS TRUE AND COALESCE(u.account_status,'active')='active' ORDER BY c.id LIMIT 1`,
      [owner])).rows : []
    const [row] = rows
    const preset = row ? undefined : readActiveImagePreset(document, await preferredPreset(pool,owner,'image_generation'))
    const config = row ?? preset
    if (!config) return null
    const target = imageGenerationDestination(row ?? (preset && {
      ...preset, api_format: preset.provider === 'volcengine' ? 'ark-image' : 'minimax-image',
    }) ?? {})
    if (!target) return null
    try {
      const credential = row ? {
        ciphertext: row.encrypted_value, nonce: row.nonce, encryptedDataKey: row.encrypted_data_key, keyVersion: row.key_version,
      } : preset!.credential
      const apiKey = await createConfiguredByokEnvelope(env).decrypt(credential)
      if (!/^[\x21-\x7e]+$/u.test(apiKey)) return null
      const binding = { apiKey, baseUrl: target.base_url, version: createHash('sha256').update(JSON.stringify([owner,config])).digest('hex') }
      return target.provider === 'volcengine' ? { ...binding, provider: target.provider, model: target.model } : binding
    } catch { return null }
  }
