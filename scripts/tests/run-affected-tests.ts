#!/usr/bin/env node

import { execFileSync, spawnSync } from 'node:child_process'
import path from 'node:path'
import { resolvePnpmInvocation } from '../pnpm-exec.ts'

const root = path.resolve(import.meta.dirname, '../..')
const baseArg = process.argv.find(arg => arg.startsWith('--base='))?.slice('--base='.length)

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).trim()
}

function run(label, command, args, cwd, env = {}) {
  let shell = false
  if (command === 'pnpm') {
    const invocation = resolvePnpmInvocation(args)
    command = invocation.command
    args = invocation.args
    shell = invocation.shell
  }
  if (command === 'node') command = process.execPath
  console.log(`[受影响测试] ${label}`)
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: 'inherit',
    shell,
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

let base = baseArg || process.env.GITHUB_BASE_SHA || 'HEAD'
if (!baseArg && !process.env.GITHUB_BASE_SHA) {
  for (const ref of ['origin/main', 'main']) {
    try { base = git(['merge-base', 'HEAD', ref]); break } catch { /* 本地可能没有主线引用。 */ }
  }
}

// 同时核对分支、暂存区和工作区，未提交的新增测试也不能漏掉。
const start = git(['merge-base', 'HEAD', base])
const changed = [...new Set([
  ...git(['diff', '--name-only', start]).split('\n'),
  ...git(['ls-files', '-o', '--exclude-standard']).split('\n'),
].filter(Boolean))]

if (!changed.length) {
  console.log('[受影响测试] 没有相对基线的变更，跳过 L1 定向测试')
  process.exit(0)
}

const sharedChanged = changed.some(file => /^(packages\/|scripts\/tests\/|pnpm-lock\.yaml|pnpm-workspace\.yaml|package\.json)/.test(file))
const frontendChanged = sharedChanged || changed.some(file => file.startsWith('apps/ui/'))
const runtimeChanged = changed.some(file => /^(loopscope\/|packages\/loopscope\/)/.test(file))
const webChanged = sharedChanged || changed.some(file => file.startsWith('apps/web-host/'))
const desktopChanged = sharedChanged || changed.some(file => /^(apps\/desktop\/|apps\/ui\/src\/desktop\/)/.test(file))

if (sharedChanged) run('共享 FS 回归', 'pnpm', ['--filter', '@gugu/fs', 'test'], root)
if (desktopChanged || webChanged) {
  run('Node Core 受影响快速回归', 'pnpm', ['--filter', '@gugu/core', 'test:unit'], root)
  run('Node Core 受影响进程回归', 'pnpm', ['--filter', '@gugu/core', 'test:ipc'], root)
}
if (desktopChanged) run('Electron Host 受影响回归', 'pnpm', ['--filter', '@gugu/desktop', 'test'], root)

if (webChanged) run('WebHost 受影响回归', 'pnpm', ['--filter', '@gugu/web-host', 'test'], root)
if (changed.some(file => file.startsWith('scripts/release/')))
  run('发布工具回归', 'node', ['--test', 'scripts/release/*.test.ts'], root)

if (frontendChanged) {
  run('前端受影响 L0/L1', 'pnpm', ['--filter', '@gugu/ui', 'run', 'test:run'], root)
}

if (runtimeChanged) {
  run('LoopScope/Runtime 受影响测试', 'pnpm', ['--dir', 'loopscope', 'test'], root)
}

console.log('[受影响测试] 完成')
