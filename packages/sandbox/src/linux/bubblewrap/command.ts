import { shellActivity } from '../../activity.js'
export { builtinProxy, testProxyConnection } from './controlled-proxy.js'
export { normalizeSandboxProxyUrl } from '../../proxy.js'
export { containerIsolationChecks } from './resource-scope.js'
import { StringDecoder } from 'node:string_decoder'
import { type BubblewrapLaunch } from './bubblewrap.js'
import { spawnBubblewrap, spawnContainerSystemShell } from './resource-scope.js'

export interface BubblewrapCommandLimits {
  timeoutMs: number
  outputBytes: number
  stopOnOutputLimit?: boolean
}

/** 只启动固定的 Bubblewrap 程序。终止命名空间的 init 会让内核回收其余进程。 */
export async function runBubblewrapCommand(
  request: BubblewrapLaunch,
  limits: BubblewrapCommandLimits,
  signal?: AbortSignal,
  onOutput?: (stream: 'stdout' | 'stderr', text: string) => void,
) {
  return runCommand(() => spawnBubblewrap(request, 'command'), limits, signal, onOutput)
}

/** 调用者必须已核对管理员、用户及会话的 system 授权。 */
export function runContainerSystemCommand(command: string, cwd: string, limits: BubblewrapCommandLimits, signal: AbortSignal) {
  return runCommand(() => spawnContainerSystemShell(command, cwd), limits, signal)
}

async function runCommand(start: () => ReturnType<typeof spawnBubblewrap> | ReturnType<typeof spawnContainerSystemShell>,
  limits: BubblewrapCommandLimits, signal?: AbortSignal, onOutput?: (stream: 'stdout' | 'stderr', text: string) => void) {
  if (!Number.isInteger(limits.timeoutMs) || limits.timeoutMs < 100 || limits.timeoutMs > (shellActivity.getStore() ? 7_200_000 : 1_800_000)
    || !Number.isInteger(limits.outputBytes) || limits.outputBytes < 1 || limits.outputBytes > 1_048_576)
    throw new Error('沙盒执行限额无效')
  signal?.throwIfAborted()
  const { child, terminate: stop } = await start()
  const observer = shellActivity.getStore()
  observer?.start(child.pid)
  let timedOut = false
  let truncated = false
  let remaining = limits.outputBytes
  const output = { stdout: '', stderr: '' }
  const timer = setTimeout(() => { timedOut = true; stop() }, limits.timeoutMs)
  signal?.addEventListener('abort', stop, { once: true })
  if (signal?.aborted) stop()
  const decoders = { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') }
  function append(stream: 'stdout' | 'stderr', text: string) {
    output[stream] += text
    try { if (text) onOutput?.(stream, text) } catch { /* 通知失败不影响执行。 */ }
  }
  for (const stream of ['stdout', 'stderr'] as const) child[stream]!.on('data', (chunk: Buffer) => {
    observer?.output(stream, chunk)
    const selected = chunk.subarray(0, remaining)
    remaining -= selected.length
    if (!truncated && selected.length !== chunk.length) {
      truncated = true
      if (limits.stopOnOutputLimit) stop()
    }
    append(stream, decoders[stream].write(selected))
  })
  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.once('error', () => reject(new Error('Bubblewrap 启动失败')))
      child.once('close', resolve)
    })
    append('stdout', decoders.stdout.end())
    append('stderr', decoders.stderr.end())
    signal?.throwIfAborted()
    return { ...output, exitCode, timedOut, truncated, ok: !timedOut && exitCode === 0 }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
  }
}
