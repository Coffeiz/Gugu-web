import { createSessionHistoryMaintenance } from '#core-source/agent/sessions/retention.js'
import type { SqlDataRuntime } from '#core-source/data/runtime.js'
import { cleanupSubagentSessions } from '#core-source/agent/subagent/retention.js'
import { cleanupSqliteAgentRunRetention, compactSqliteAgentRunStorage } from '#core-source/agent/run/sqlite-retention.js'

/** Agent Run 保留期维护：启动后先跑一次，之后每 6 小时再回收一次。 */
const AGENT_RUN_RETENTION_FIRST_DELAY_MS = 30_000
const AGENT_RUN_RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000

export function startDesktopAgentRetention(db: SqlDataRuntime['db'], hasActiveRuns: () => boolean) {
  const history = createSessionHistoryMaintenance(db, 'sqlite')
  const retentionAbort = new AbortController()
  let retentionTimer: ReturnType<typeof setTimeout> | undefined
  let compactPending = false
  async function runRetentionMaintenance(): Promise<void> {
    if (retentionAbort.signal.aborted) return
    try {
      await cleanupSubagentSessions(db, 'sqlite')
      await cleanupSqliteAgentRunRetention(db)
      await history.sweep(() => retentionAbort.signal.aborted || hasActiveRuns())
      // 单轮结束时也会释放消息页，统一在闲时按数据库空闲字节阈值压缩。
      compactPending = hasActiveRuns()
      if (!compactPending && !retentionAbort.signal.aborted) {
        await compactSqliteAgentRunStorage(db)
      }
    } catch {
      /* 保留期清理失败只影响磁盘占用，不能影响运行正确性。 */
    }
  }
  function scheduleRetentionMaintenance(delay: number): void {
    if (retentionAbort.signal.aborted) return
    if (retentionTimer) clearTimeout(retentionTimer)
    retentionTimer = setTimeout(() => {
      retentionTimer = undefined
      if (hasActiveRuns()) {
        scheduleRetentionMaintenance(AGENT_RUN_RETENTION_FIRST_DELAY_MS)
        return
      }
      void runRetentionMaintenance().finally(() => scheduleRetentionMaintenance(
        compactPending ? AGENT_RUN_RETENTION_FIRST_DELAY_MS : AGENT_RUN_RETENTION_INTERVAL_MS,
      ))
    }, delay)
    retentionTimer.unref?.()
  }
  scheduleRetentionMaintenance(AGENT_RUN_RETENTION_FIRST_DELAY_MS)

  return () => {
    retentionAbort.abort()
    if (retentionTimer) clearTimeout(retentionTimer)
  }
}
