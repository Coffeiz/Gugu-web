#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { resolvePnpmInvocation } from '../pnpm-exec.ts'

const root = path.resolve(import.meta.dirname, '../..')

function run(label, command, args, cwd) {
  let shell = false
  if (command === 'pnpm') {
    const invocation = resolvePnpmInvocation(args)
    command = invocation.command
    args = invocation.args
    shell = invocation.shell
  }
  if (command === 'node') command = process.execPath
  console.log(`[快速门禁] ${label}`)
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    shell,
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run('共享 FS 回归', 'pnpm', ['--filter', '@gugu/fs', 'test'], root)
run('Node Core 快速隔离回归', 'pnpm', ['--filter', '@gugu/core', 'test:unit'], root)
run('WebHost HTTP 边界与契约', 'pnpm', ['--filter', '@gugu/web-host', 'test:fast'], root)
run('前端 L0 Vitest', 'pnpm', ['--filter', '@gugu/ui', 'run', 'test:fast'], root)
run('前端 i18n 静态检查', 'pnpm', ['--filter', '@gugu/ui', 'run', 'i18n:scan'], root)
run('前端对话框静态检查', 'pnpm', ['--filter', '@gugu/ui', 'run', 'test:ui-dialogs'], root)

console.log('[快速门禁] 全部通过')
