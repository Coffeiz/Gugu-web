import { AsyncLocalStorage } from 'node:async_hooks'
import { execFile } from 'node:child_process'
import { readFile, readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'

export interface ShellObserver {
  start(pid?: number, unit?: string): void
  output(stream: 'stdout' | 'stderr', chunk: Buffer): void
}
// 仅由宿主在授权通过后建立，命令和环境变量均无法设置。
export const shellActivity = new AsyncLocalStorage<ShellObserver>()
// 观察回调不持有进程，失败时仍由原执行器负责计时、取消和回收。
export function currentShellObserver(): ShellObserver | undefined {
  const observer = shellActivity.getStore()
  if (!observer) return undefined
  return {
    start(pid, unit) {
      try { observer.start(pid, unit) } catch { /* 采样不可用不改变进程生命周期。 */ }
    },
    output(stream, chunk) {
      try { observer.output(stream, chunk) } catch { /* 日志通知不影响原始输出。 */ }
    },
  }
}

export type Activity = Map<string, readonly bigint[]>
const run = promisify(execFile)

async function linuxTree() {
  const rows: string[] = []
  for (const id of await readdir('/proc')) {
    if (!/^\d+$/.test(id)) continue
    try {
      const stat = await readFile('/proc/' + id + '/stat', 'utf8')
      rows.push(id + ' ' + stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return { stdout: rows.join('\n') }
}

async function linux(pid: number, sample: Activity) {
  const root = '/proc/' + pid
  const stat = await readFile(root + '/stat', 'utf8')
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  const io = await readFile(root + '/io', 'utf8')
  const counter = (name: string) => BigInt(new RegExp('^' + name + ': (\\d+)', 'm').exec(io)![1]!)
  sample.set(
    pid + ':' + fields[19],
    [14, 15, 16, 17].map((i) => BigInt(fields[i - 3]!)).concat(counter('rchar'), counter('wchar')),
  )
}

function macSampler() {
  // 桌面打包已随 MXC 分发 koffi。rusage_info_v2 的布局由 Darwin sys/resource.h 定义。
  const local = createRequire(import.meta.url)
  const sdk = createRequire(local.resolve('@microsoft/mxc-sdk/v1'))
  const ffi = sdk('koffi') as {
    load(path: string): { func(signature: string): (pid: number, version: number, data: Buffer) => number }
  }
  const usage = ffi.load('/usr/lib/libproc.dylib').func('int proc_pid_rusage(int, int, void *)')
  return (pid: number, sample: Activity) => {
    const data = Buffer.alloc(160)
    if (usage(pid, 2, data) !== 0) throw new Error('无法采样进程')
    sample.set(
      pid + ':' + data.readBigUInt64LE(80),
      [16, 24, 96, 104, 144, 152].map((i) => data.readBigUInt64LE(i)),
    )
  }
}
let darwin: ReturnType<typeof macSampler> | undefined

/** 只读取进程关系和资源计数。任一成员缺失都不能证明进程组停滞。 */
export async function sampleShell(pid: number, unit?: string): Promise<Activity | null> {
  if (!Number.isSafeInteger(pid) || pid <= 1) return null
  try {
    const sample: Activity = new Map()
    const windows = process.platform === 'win32'
    const args = { timeout: 5000, maxBuffer: 4_194_304 }
    const { stdout } = windows
      ? await run(
          (process.env.SystemRoot ?? 'C:\\Windows') + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.CreationDate.Ticks) $($_.UserModeTime) $($_.KernelModeTime) $($_.ReadTransferCount) $($_.WriteTransferCount)" }',
          ],
          args,
        )
      : process.platform === 'linux'
        ? await linuxTree()
        : await run('/bin/ps', ['-A', '-o', 'pid=,ppid='], args)
    if (unit) {
      const result = await run('/usr/bin/systemctl', ['--user', 'show', '--property=MainPID', '--value', unit], args)
      pid = Number(result.stdout)
      if (!Number.isSafeInteger(pid) || pid <= 1) return null
    }
    const tree = stdout
      .trim()
      .split('\n')
      .map((line) => line.trim().split(/\s+/))
    const members = new Set([pid])
    for (const id of members) {
      if (members.size > 512) return null
      const row = tree.find((r) => Number(r[0]) === id)
      if (!row) return null
      for (const child of tree) if (Number(child[1]) === id) members.add(Number(child[0]))
      if (windows) {
        if (row.length !== 7) return null
        sample.set(
          id + ':' + row[2],
          row.slice(3).map((n) => BigInt(n)),
        )
      } else if (process.platform === 'darwin') (darwin ??= macSampler())(id, sample)
      else await linux(id, sample)
    }
    return sample
  } catch {
    return null
  }
}
