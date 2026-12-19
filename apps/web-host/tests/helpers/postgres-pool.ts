/**
 * 测试期 PostgreSQL 连接池错误跟踪。
 *
 * 清理阶段会用 `DROP DATABASE ... WITH (FORCE)` 强制终止服务端后端，客户端
 * 可能在空闲连接上收到迟到的 `57P01`（admin_shutdown）。这类错误只属于测试
 * 自身的收尾动作，可以忽略；其余错误一律视为真实故障并让用例失败。
 */

/** PostgreSQL SQLSTATE：admin_shutdown，服务端被管理员动作终止。 */
export const ADMIN_SHUTDOWN = '57P01'

/** 只需要 error 事件的最小来源，便于单元测试用普通 EventEmitter 代替 Pool。 */
export interface PoolErrorSource {
  on(event: 'error', listener: (error: Error) => void): unknown
}

/** 生命周期阶段：正常执行 → 清理中 → 已结束。 */
export type PoolErrorPhase = 'running' | 'cleanup' | 'closed'

export interface PoolErrorTracker {
  /** 登记需要监听的连接池，可一次传入 admin 与业务连接池。 */
  track(source: PoolErrorSource): void
  /** 进入清理阶段：此后管理员终止类错误视为预期。 */
  beginCleanup(): void
  /** 记录清理步骤自身抛出的错误，这类错误始终算意外。 */
  recordCleanupFailure(error: unknown): void
  /**
   * 清理结束后做确定性检查：等待在途错误事件落地，再按收集结果决定是否抛错。
   * 传入 primary 表示用例主体已经失败，保留原始错误。
   */
  finish(primary?: unknown): Promise<void>
  /** 当前收集到的意外错误。 */
  readonly unexpectedErrors: readonly Error[]
  /** 当前阶段，仅用于诊断。 */
  readonly phase: PoolErrorPhase
}

function isAdminShutdown(error: unknown): boolean {
  return typeof error === 'object' && error !== null
    && (error as { code?: unknown }).code === ADMIN_SHUTDOWN
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value))
}

export function createPoolErrorTracker(): PoolErrorTracker {
  const unexpected: Error[] = []
  let phase: PoolErrorPhase = 'running'

  const handle = (error: Error) => {
    // 只有进入清理阶段后，管理员终止才属于预期。
    if (phase !== 'running' && isAdminShutdown(error)) return
    unexpected.push(error)
    // 清理已结束才到达的意外错误不允许被静默吞掉：异步抛出让整轮判失败。
    if (phase === 'closed') setImmediate(() => { throw error })
  }

  return {
    track(source) {
      source.on('error', handle)
    },
    beginCleanup() {
      if (phase === 'running') phase = 'cleanup'
    },
    recordCleanupFailure(error) {
      unexpected.push(toError(error))
    },
    async finish(primary) {
      // 等待在途的 socket 错误事件送达，避免断言早于事件落地。
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve => setImmediate(resolve))
      phase = 'closed'
      if (unexpected.length) {
        const errors = [...unexpected]
        if (primary !== undefined) errors.push(toError(primary))
        throw new AggregateError(errors, `连接池出现 ${unexpected.length} 个意外错误`, { cause: primary })
      }
      if (primary !== undefined) throw toError(primary)
    },
    get unexpectedErrors() { return unexpected },
    get phase() { return phase },
  }
}
