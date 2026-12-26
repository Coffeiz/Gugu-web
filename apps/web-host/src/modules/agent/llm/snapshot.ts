import { preferredPreset } from '../../byok/preference.js'
import type { Pool, PoolClient } from 'pg'
import type { RunIdentity } from '@gugu/core/agent'
import type { ProviderConfig } from '@gugu/model-gateway/providers'
import { LlmCredentialUnavailable, readPostgresLlmCredentialSnapshot } from '../../byok/store.js'
import type { RecoverableModelSnapshot } from './recovery.js'

/** 只有所有配置写入方共享该锁、并原子更新持久 revision，才能提供此能力。 */
export interface ModelSnapshotBoundary {
  withLockedConfig<T>(work: () => Promise<T>): Promise<T>
  readLockedModel(identity: RunIdentity, ref: string | undefined, signal: AbortSignal): Promise<{ modelRef: string; configVersion: string; config: ProviderConfig; systemPrompt: string; byokEnabled: boolean; localDeployment: boolean; release(): void }>
  accessScope(identity: RunIdentity, configVersion: string, credentialVersion: string): Promise<{ contextScopeKey: string; accessScopeHash: string }>
}

/** 未显式注入可跨进程协调所有写入的边界时拒绝服务，不读取任何默认路径。 */
export function createAtomicAgentModelSnapshot(pool: Pick<Pool, 'connect'>, versionSecret: string, boundary: ModelSnapshotBoundary | null) {
  if (!versionSecret || !boundary) throw new Error('模型配置一致性边界不可用')
  const select = async (identity: RunIdentity, signal: AbortSignal, ref?: string, credentialId?: number | null): Promise<RecoverableModelSnapshot> => boundary.withLockedConfig(async () => {
    signal.throwIfAborted()
    let selected: Awaited<ReturnType<ModelSnapshotBoundary['readLockedModel']>> | undefined
    let client: PoolClient | undefined, committed = false, discard = false
    try {
      client = await pool.connect()
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      const credentials = await readPostgresLlmCredentialSnapshot(client, identity.ownerId, versionSecret, credentialId)
      // 恢复时只使用签名快照中的引用，偏好变更只影响新运行。
      if (ref === undefined && credentialId === undefined && !credentials.credential) {
        const preset = await preferredPreset(client,identity.ownerId,'llm')
        if (preset) ref = 'preset:' + preset
      }
      selected = await boundary.readLockedModel(identity, ref, signal)
      if (!selected.configVersion || !selected.modelRef || ref !== undefined && ref !== selected.modelRef) throw new Error('模型配置版本不可用')
      if (credentials.credential && !selected.byokEnabled && !selected.localDeployment) throw new LlmCredentialUnavailable()
      signal.throwIfAborted()
      const accessScope = await boundary.accessScope(identity, selected.configVersion, credentials.credentialVersion)
      if (!accessScope?.contextScopeKey || !/^[a-f0-9]{64}$/.test(accessScope.contextScopeKey)
        || !accessScope.accessScopeHash || !/^[a-f0-9]{64}$/.test(accessScope.accessScopeHash)) throw new Error('模型访问范围不可用')
      await client.query('COMMIT'); committed = true
      return { ...selected, ...credentials, ...accessScope }
    } catch (error) {
      if (client && !committed) try { await client.query('ROLLBACK') } catch { discard = true }
      selected?.release()
      throw error
    } finally { client?.release(discard) }
  })

  const verifyCredential = async (identity: RunIdentity, id: number, version: string, signal: AbortSignal) => {
    await boundary.withLockedConfig(async () => {
      signal.throwIfAborted()
      const selected = await boundary.readLockedModel(identity, 'active', signal)
      let client: PoolClient | undefined
      try {
        if (!selected.byokEnabled && !selected.localDeployment) throw new LlmCredentialUnavailable()
        client = await pool.connect()
        const current = await readPostgresLlmCredentialSnapshot(client, identity.ownerId, versionSecret, id)
        signal.throwIfAborted()
        if (current.credentialVersion !== version) throw new LlmCredentialUnavailable()
      } finally {
        client?.release()
        selected?.release()
      }
    })
  }

  return Object.assign(select, { verifyCredential })
}
