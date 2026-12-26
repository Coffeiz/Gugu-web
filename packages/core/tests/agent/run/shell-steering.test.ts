import { expect, it } from 'vitest'
import { tmpdir } from 'node:os'
import { ExecutionError } from '@gugu/sandbox/contracts'
import { executeDesktopHostShell } from '../../../src/runtime/desktop-host-shell.js'
import { createAgentShellTool, createDesktopAgentShellTool } from '../../../src/agent/tools/shell/index.js'
import { createToolRegistry } from '../../../src/agent/tools/registry.js'
import { collect, fixture, identity, toolCall } from './fixtures.js'

it.each([
  ['shell', false, 'cancelled'],
  ['sandbox', false, 'cancelled'],
  ['shell', true, 'success'],
  ['agent_message', false, 'success'],
] as const)('引导只打断前台命令并保留当前运行（%s，后台 %s）', async (name, background, status) => {
  const command = process.platform === 'win32' ? 'Start-Sleep -Seconds 10' : 'sleep 10'
  const call = { ...toolCall, name: name === 'sandbox' ? 'shell' : name, input: { command, background } }
  const f = fixture([
    [{ type: 'complete', text: '', calls: [call] }],
    [{ type: 'complete', text: '继续完成', calls: [] }],
  ])
  let queued = false
  let cleaned = false
  f.ports.store.readSteeredInput = async () => queued ? [{ key: 9, text: '修改方向', attachments: [], references: [] }] : []
  f.ports.context.appendSteeredInput = async context => {
    expect(cleaned).toBe(true)
    queued = false
    return [...context, '修改方向']
  }
  if (status === 'cancelled') {
    // 走真实注册层，防止写工具的取消异常被误判为结果未知，导致整次运行退出。
    const tool = name === 'sandbox'
      ? createAgentShellTool(async (_, { signal }) => {
        queued = true
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
        cleaned = true
        throw new ExecutionError('cancelled', '执行已取消')
      })
      : createDesktopAgentShellTool(async (input, { signal }) => {
        queued = true
        try {
          const value = await executeDesktopHostShell(input.command, tmpdir(), 3, 100, signal)
          return { kind: 'completed', value, successful: value.ok, mutated: false }
        } finally { cleaned = true }
      }, '隔离测试')
    f.ports.tools = createToolRegistry({ tools: [], confirmationGatedDestructiveTools: [tool], authorize: async () => true }).tools
  } else {
    f.ports.tools.dispatch = async (_, scope) => {
      queued = true
      await new Promise(resolve => setTimeout(resolve, 900))
      cleaned = true
      scope.signal.throwIfAborted()
      return { kind: 'completed', value: '完成', successful: true, mutated: false }
    }
  }
  const result = await collect(f.harness.start(identity))
  expect(result.events.find(event => event.type === 'tool_done')?.payload.status).toBe(status)
  expect(result.events.filter(event => event.type === 'round_start').at(-1)?.payload.steered)
    .toEqual([{ key: 9, text: '修改方向' }])
  expect(result.state.status).toBe('completed')
})
