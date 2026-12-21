import { expect, it, vi } from 'vitest'
import { agentCommandMenu } from '@gugu/core/agent/commands/menu'

const { listCommands } = vi.hoisted(() => ({ listCommands: vi.fn(async () => ({ commands: [] })) }))
vi.mock('@/services/api', () => ({ agentApi: { listCommands } }))

import { agentApi } from '@/services/api'
import { createDesktopChatCommandAccess, listDesktopChatCommands } from '../../src/desktop/shell/chat-command-access'

it('桌面从 Core 目录展示入口已支持的命令', async () => {
  const commands = await listDesktopChatCommands()
  expect(commands.map(item => item.command)).toEqual(['/stop', '/status', '/compact', '/goal', '/new', '/memory', '/forget', '/workspace', '/model', '/auto', '/help', '/shell'])
  for (const item of commands.filter(item => item.command !== '/shell')) expect(agentCommandMenu()).toContainEqual(expect.objectContaining({ command: item.command, insert: item.insert }))
  expect(vi.mocked(agentApi.listCommands)).not.toHaveBeenCalled()
})

it('全角命令和别名使用同一帮助，需进入 Agent 的命令继续走发送流程', async () => {
  const automaticMode = { read: vi.fn(async () => true), write: vi.fn(async (enabled: boolean) => enabled) }
  const resolve = createDesktopChatCommandAccess(automaticMode)
  await expect(resolve(' ／ AUTO　On ', null)?.()).resolves.toMatchObject({ automaticModeEnabled: true })
  expect(automaticMode.write).toHaveBeenCalledExactlyOnceWith(true)
  await expect(resolve('／H　／MEM', null)?.()).resolves.toMatchObject({ text: expect.stringContaining('/memory') })
  await expect(resolve('/help compact', null)?.()).resolves.toMatchObject({ text: expect.stringContaining('/compact') })
  expect(resolve('/compact', 42)).toBeUndefined()
  for (const command of ['/workspace', '/workspace list', '/workspace show', '/workspace unlink', '/workspace bind 合成工作区', '/workspace 12345678', '/workspace bind desktop:12345678-1234-1234-1234-123456789abc'])
    expect(resolve(command, 42)).toBeUndefined()
  expect(resolve('/workspace delete 1', 42)).toBeUndefined()
  await expect(resolve('/help workspace', 42)?.()).resolves.toMatchObject({ text: expect.stringContaining('/workspace show') })
  expect(resolve('/personal/notes.txt', null)).toBeUndefined()
  expect(resolve('//auto on', null)).toBeUndefined()
})

it('桌面独有的 Shell 命令由本地处理，支持全角输入和帮助', async () => {
  const resolve = createDesktopChatCommandAccess({ read: async () => false, write: async value => value })
  await expect(resolve('／shell isolated', null)?.()).resolves.toMatchObject({ text: '请先建立会话。' })
  await expect(resolve('/help shell', 42)?.()).resolves.toMatchObject({ text: expect.stringContaining('/shell isolated') })
})
