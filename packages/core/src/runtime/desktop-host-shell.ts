import { currentShellObserver } from '@gugu/sandbox/activity'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { windowsPowerShell } from '@gugu/sandbox/desktop'

// 后台进程用独立管道感知宿主退出。用户命令的标准输入仍关闭，不依赖落盘 PID。
const guardedShell = `
exec 3<&0
(read -r marker <&3 || kill -9 "-$$") >/dev/null 2>&1 &
guard=$!
/bin/sh -c "$1" </dev/null 3<&-
code=$?
kill "$guard" 2>/dev/null
wait "$guard" 2>/dev/null
exit "$code"`

function guardedPowerShell(command: string) {
  // 外层 PowerShell 持有实际进程句柄。父管道关闭时仅回收仍存活的本次进程树。
  const encoded = windowsPowerShell(command).args.at(-1)!
  return windowsPowerShell(`
$child = New-Object System.Diagnostics.Process
$child.StartInfo.FileName = Join-Path $PSHOME 'powershell.exe'
$child.StartInfo.Arguments = '-NoLogo -NoProfile -NonInteractive -OutputFormat Text -EncodedCommand ${encoded}'
$child.StartInfo.UseShellExecute = $false
$child.StartInfo.RedirectStandardInput = $true
if (-not $child.Start()) { exit 1 }
$child.StandardInput.Close()
$eof = [Console]::OpenStandardInput().ReadAsync((New-Object byte[] 1), 0, 1)
while (-not $child.WaitForExit(200)) {
  if ($eof.IsCompleted -and -not $child.HasExited) {
    & "$env:SystemRoot\System32\taskkill.exe" /PID $child.Id /T /F | Out-Null
    exit 1
  }
}
exit $child.ExitCode`)
}

export async function executeDesktopHostShell(command: string, cwd: string, timeout: number, limit: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const windows = process.platform === 'win32'
  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
  const observer = currentShellObserver()
  const invocation = windows
    ? observer ? guardedPowerShell(command) : windowsPowerShell(command)
    : { executable: '/bin/sh', args: observer ? ['-c', guardedShell, 'shell', command] : ['-c', command] }
  const child = spawn(invocation.executable, invocation.args, {
    cwd, windowsHide: true, windowsVerbatimArguments: false, detached: !windows,
    stdio: [observer ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    env: windows ? {
      SystemRoot: systemRoot, WINDIR: systemRoot, USERPROFILE: homedir(),
      ComSpec: join(systemRoot, 'System32', 'cmd.exe'),
      ProgramFiles: process.env.ProgramFiles, ProgramData: process.env.ProgramData,
      PSModulePath: process.env.PSModulePath,
      // 只传入 PowerShell 初始化需要的系统目录，避免继承宿主凭据。
      TEMP: tmpdir(), TMP: tmpdir(), LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA,
      PATHEXT: process.env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD',
      PATH: [join(systemRoot, 'System32'), systemRoot, process.env.PATH ?? ''].join(';'),
    }
      : { HOME: homedir(), PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' },
  })
  observer?.start(child.pid)
  const outputs: Record<'stdout' | 'stderr', Buffer[]> = { stdout: [], stderr: [] }
  let budget = limit * 4
  let truncated = false
  let timedOut = false
  let stopping = false
  for (const stream of ['stdout', 'stderr'] as const) child[stream]!.on('data', (chunk: Buffer) => {
    observer?.output(stream, chunk)
    const kept = chunk.subarray(0, budget)
    if (kept.length) outputs[stream].push(kept)
    budget -= kept.length
    truncated ||= kept.length !== chunk.length
  })
  const stop = () => {
    if (!child.pid || stopping) return
    stopping = true
    if (windows) {
      const killer = spawn(join(systemRoot, 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      killer.once('error', () => child.kill())
      killer.once('exit', code => { if (code !== 0) child.kill() })
    } else {
      try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
    }
  }
  const timer = setTimeout(() => { timedOut = true; stop() }, timeout * 1000)
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) stop()
  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.once('error', error => {
        // spawn 失败时没有 PID，命令未执行；已有 PID 的异常仍保留结果未知语义。
        if (child.pid === undefined) resolve(null)
        else reject(error)
      })
      child.once('close', resolve)
    })
    signal.throwIfAborted()
    if (child.pid === undefined) return {
      ok: false, stdout: '', stderr: '', exit_code: null, timed_out: false, truncated: false,
      error: '桌面宿主机 Shell 启动失败', error_code: 'shell_spawn_failed', cwd, scope: 'system', network_access: 'host',
    }
    const output = (stream: 'stdout' | 'stderr') => {
      const text = Array.from(Buffer.concat(outputs[stream]).toString('utf8'))
      truncated ||= text.length > limit
      return text.slice(0, limit).join('')
    }
    return { ok: exitCode === 0 && !timedOut, stdout: output('stdout'), stderr: output('stderr'),
      exit_code: exitCode, timed_out: timedOut, truncated, cwd, scope: 'system', network_access: 'host' }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
  }
}
