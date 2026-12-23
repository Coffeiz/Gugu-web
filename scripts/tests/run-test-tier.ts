#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { resolvePnpmInvocation } from '../pnpm-exec.ts'

const root = path.resolve(import.meta.dirname, '../..')
const args = new Set(process.argv.slice(2))

function run(label, command, commandArgs, cwd, env = {}) {
  let shell = false
  if (command === 'pnpm') {
    const invocation = resolvePnpmInvocation(commandArgs)
    command = invocation.command
    commandArgs = invocation.args
    shell = invocation.shell
  }
  if (command === 'node') command = process.execPath
  console.log(`[测试分层] ${label}`)
  const result = spawnSync(command, commandArgs, {
    cwd,
    env: { ...process.env, ...env },
    stdio: 'inherit',
    shell,
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

const tier = process.argv.slice(2).find(arg => !arg.startsWith('-')) ?? process.env.TEST_TIER
if (!['unit', 'integration', 'e2e', 'all'].includes(tier)) {
  console.error('用法：TEST_TIER=unit|integration|e2e|all node scripts/tests/run-test-tier.ts [--skip-e2e]')
  process.exit(2)
}

if (tier === 'unit' || tier === 'all') {
  run('共享 FS 回归', 'pnpm', ['--filter', '@gugu/fs', 'test'], root)
  run('Node Core 快速隔离回归', 'pnpm', ['--filter', '@gugu/core', 'test:unit'], root)
  if (tier === 'unit') run('WebHost 快速回归', 'pnpm', ['--filter', '@gugu/web-host', 'test:fast'], root)
  run('前端单元测试', 'pnpm', ['--filter', '@gugu/ui', 'run', 'test:run'], root)
}

if (tier === 'integration' || tier === 'all') {
  run('Node Core 进程、真实 PG 与契约', 'pnpm', ['--filter', '@gugu/core', 'test:integration'], root)
  run('WebHost 路由与外部边界', 'pnpm', ['--filter', '@gugu/web-host', 'test'], root)
}

if (tier === 'e2e' || (tier === 'all' && !args.has('--skip-e2e'))) {
  run('稳定 E2E', 'pnpm', ['--filter', '@gugu/ui', 'run', 'test:e2e:stable'], root)
}

if (tier === 'all') {
  run('前端类型检查', 'pnpm', ['--filter', '@gugu/ui', 'run', 'typecheck'], root)
  run('前端严格类型检查', 'pnpm', ['--filter', '@gugu/ui', 'run', 'typecheck:strict'], root)
  run('前端构建', 'pnpm', ['--filter', '@gugu/ui', 'run', 'build'], root)
  run('前端 i18n 检查', 'pnpm', ['--filter', '@gugu/ui', 'run', 'i18n:scan'], root)
  run('前端 CSS 回归检查', 'pnpm', ['--filter', '@gugu/ui', 'run', 'test:css-glass'], root)
  run('前端弹窗回归检查', 'pnpm', ['--filter', '@gugu/ui', 'run', 'test:ui-dialogs'], root)
  run('测试资产边界检查', 'node', ['scripts/tests/check-test-boundaries.ts'], root)
}

console.log(`[测试分层] ${tier} 通过`)
