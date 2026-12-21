import { CoreError, dataContext } from '../../contracts/index.js'

export interface AgentSessionDeleteRepository {
  /** 原子删除会话相关数据库记录；仅返回提交后可尝试回收的附件 key。 */
  delete(ownerId: string, sessionId: number): Promise<{ storageKeys: string[] } | null>
}

export interface AgentSessionDeletePorts {
  removeIfUnreferenced(ownerId: string, storageKey: string): Promise<boolean>
  clearReflection(ownerId: string, sessionId: number): Promise<void>
}

/** 会话删除成功提交后才允许清理附属资源。 */
export async function cleanupDeletedAgentSession(ownerId: string, sessionId: number, storageKeys: readonly string[], ports: AgentSessionDeletePorts): Promise<void> {
  for (const key of new Set(storageKeys)) {
    try { await ports.removeIfUnreferenced(ownerId, key) } catch { /* 已提交；由安全网重试。 */ }
  }
  try { await ports.clearReflection(ownerId, sessionId) } catch { /* 已提交；不回滚删除。 */ }
}

/** 分两阶段清理，数据库删除成功后再逐个回收附件与暂存资源。 */
export function createAgentSessionDeleter(repository: AgentSessionDeleteRepository, ports: AgentSessionDeletePorts) {
  return async (rawOwnerId: string, sessionId: number): Promise<boolean> => {
    const ownerId = dataContext(rawOwnerId).ownerId
    if (!Number.isSafeInteger(sessionId) || sessionId < 1) throw new CoreError('invalid_request', '会话 ID 无效')
    const deleted = await repository.delete(ownerId, sessionId)
    if (!deleted) return false
    await cleanupDeletedAgentSession(ownerId, sessionId, deleted.storageKeys, ports)
    return true
  }
}
