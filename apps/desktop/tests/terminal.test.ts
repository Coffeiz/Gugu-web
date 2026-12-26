import { expect, it, vi } from 'vitest'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { desktopTerminalHandlers } from '../src/main/modules/terminals/ipc'

it('桌面终端使用可信个人目录，渲染端无法指定路径或额外参数', async () => {
  const request = vi.fn(async () => ({ output: '', exited: false }))
  const host = { request } as unknown as Parameters<typeof desktopTerminalHandlers>[0]
  const handler = desktopTerminalHandlers(host, async () => '/测试/personal')[DESKTOP_CHANNELS.terminal]!
  const terminalId = '11111111-2222-4333-8444-555555555555'
  await handler({ action: 'open', terminalId, root: '/测试/其他目录', projectRoot: '/测试/其他项目', command: '其他命令', cols: 80, rows: 24 })
  expect(request).toHaveBeenCalledExactlyOnceWith('desktop.terminal', {
    action: 'open', terminalId, cols: 80, rows: 24, root: '/测试/personal',
  })
  await expect(handler({ action: 'resize', terminalId, cols: 1, rows: 24 })).rejects.toMatchObject({ code: 'invalid_request' })
  expect(request).toHaveBeenCalledTimes(1)
})

it('切换工作目录只传递受信任的解析结果，未知目录和越权路径不启动终端', async () => {
  const request = vi.fn(async () => ({ output: '', exited: false }))
  const host = { request } as unknown as Parameters<typeof desktopTerminalHandlers>[0]
  const handler = desktopTerminalHandlers(host, async () => '/个人文件', {
    scope: 'synthetic', list: async () => [],
    async resolve(id) {
      if (id === 'project:42') return '/项目文件/小北'
      throw new Error('目录不可用')
    },
  })[DESKTOP_CHANNELS.terminal]!
  const command = { action: 'open', terminalId: '11111111-2222-4333-8444-555555555555', cols: 80, rows: 24 }
  await handler({ ...command, directoryId: 'project:42', root: '/其他目录' })
  expect(request).toHaveBeenCalledWith('desktop.terminal', { ...command, root: '/项目文件/小北' })
  for (const directoryId of ['/其他目录', 'project:42/..', 'project:43']) {
    await expect(handler({ ...command, directoryId })).rejects.toThrow()
  }
  expect(request).toHaveBeenCalledTimes(1)
})
