/** 同一进程至多一次在途检查。读取失败或超时等同于撤权，结束时可等待最后一次检查。 */
export function watchSandboxAuthorization(check: () => Promise<boolean>, revoke: () => void, intervalMs = 1000, timeoutMs = 5000) {
  let closed = false
  let pending: Promise<boolean> | undefined
  const timer = setInterval(() => {
    if (pending || closed) return
    let timeout: NodeJS.Timeout
    const expired = new Promise<false>(resolve => { timeout = setTimeout(() => resolve(false), timeoutMs) })
    pending = Promise.race([Promise.resolve().then(check), expired])
      .catch(() => false)
      .finally(() => clearTimeout(timeout))
    void pending.then(allowed => {
      pending = undefined
      if (!closed && !allowed) {
        stop()
        revoke()
      }
    })
  }, intervalMs)
  timer.unref()
  function stop() {
    closed = true
    clearInterval(timer)
    return pending ?? Promise.resolve(true)
  }
  return stop
}

/** 已完成首次授权的单次命令共用同一生命周期。进程退出后，仍须等在途复核通过才能交付结果。 */
export async function runWhileAuthorized<T>(
  check: () => Promise<boolean>, run: (live: AbortSignal) => Promise<T>, signal?: AbortSignal, intervalMs?: number,
): Promise<{ authorized: true; value: T } | { authorized: false }> {
  signal?.throwIfAborted()
  const revoked = new AbortController()
  const live = signal ? AbortSignal.any([signal, revoked.signal]) : revoked.signal
  const stop = watchSandboxAuthorization(check, () => revoked.abort(), intervalMs)
  try {
    const value = await run(live)
    const allowed = await stop()
    signal?.throwIfAborted()
    return allowed && !revoked.signal.aborted ? { authorized: true, value } : { authorized: false }
  } catch (error) {
    if (revoked.signal.aborted && !signal?.aborted) return { authorized: false }
    throw error
  } finally {
    void stop()
  }
}
