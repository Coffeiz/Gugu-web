import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { executeDesktopHostShell } from '../../src/runtime/desktop-host-shell.js'

it.skipIf(process.platform !== 'win32')('Windows 中文与管道原样执行，不经 cmd 拆分', async () => {
  const result = await executeDesktopHostShell("'中文输出'; @('甲', '乙') | ForEach-Object { $_ + '完成' }", tmpdir(), 10, 2000, new AbortController().signal)
  expect(result.ok).toBe(true)
  expect(result.stdout).toContain('中文输出')
  expect(result.stdout).toContain('甲完成')
  expect(result.stdout).toContain('乙完成')
  expect(result.stderr).not.toContain('�')
})

it.skipIf(process.platform !== 'win32')('Windows 原生命令不存在时错误文字可读', async () => {
  const result = await executeDesktopHostShell('cmd /d /c nonexistent_synthetic_command', tmpdir(), 10, 2000, new AbortController().signal)
  expect(result.ok).toBe(false)
  expect(result.stderr).toContain('nonexistent_synthetic_command')
  expect(result.stderr).not.toContain('�')
})

it.skipIf(process.platform !== 'win32')('语法错误发生在脚本解析期也使用 UTF-8', async () => {
  const result = await executeDesktopHostShell('whoami & hostname', tmpdir(), 10, 4000, new AbortController().signal)
  expect(result.ok).toBe(false)
  expect(result.stderr).not.toContain('�')
  expect(result.stderr).toContain('ParseException')
})


it.skipIf(process.platform !== 'win32')('Windows 本机 PowerShell 从指定目录启动，也可直接读取工作区外的绝对路径', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-windows-shell-'))
  try {
    const workspace = join(root, '工作 空间')
    const outside = join(root, '下载 文件.txt')
    await mkdir(workspace)
    await writeFile(outside, '合成中文内容', 'utf8')
    const literal = outside.replaceAll("'", "''")
    const command = `(Get-Location).Path; Get-Content -Encoding UTF8 -LiteralPath '${literal}'`
    const result = await executeDesktopHostShell(command, workspace, 10, 4000, AbortSignal.timeout(12_000))
    expect(result).toMatchObject({ ok: true, scope: 'system', cwd: workspace })
    expect(result.stdout.toLowerCase()).toContain(workspace.toLowerCase())
    expect(result.stdout).toContain('合成中文内容')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('后台命令在宿主异常退出后回收在运行的进程', async () => {
  const entry = new URL('../../src/runtime/desktop-host-shell.ts', import.meta.url)
  const command = process.platform === 'win32' ? '$PID; Start-Sleep -Seconds 20' : 'echo $$; exec sleep 20'
  const host = spawn(process.execPath, ['--input-type=module', '-e', `
    import { shellActivity } from '@gugu/sandbox/activity'
    import { executeDesktopHostShell } from ${JSON.stringify(entry.href)}
    await shellActivity.run({
      start() {},
      output(stream, data) { if (stream === 'stdout') process.stdout.write(data) },
    }, () => executeDesktopHostShell(${JSON.stringify(command)}, process.cwd(), 25, 500, new AbortController().signal))
  `], { stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    const [data] = await once(host.stdout, 'data', { signal: AbortSignal.timeout(12000) })
    const pid = Number(data.toString().trim())
    expect(pid).toBeGreaterThan(1)
    process.kill(pid, 0)
    const exited = once(host, 'exit')
    host.kill('SIGKILL')
    await exited
    await expect.poll(async () => {
      await delay(50)
      try { process.kill(pid, 0); return false } catch (error) { return (error as NodeJS.ErrnoException).code === 'ESRCH' }
    }, { timeout: 5000 }).toBe(true)
  } finally {
    if (!host.killed) host.kill()
  }
}, 20000)
