import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { projectWindowChannels } from '@gugu/desktop-contracts'
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import { registerProjectWindows } from '../src/main/platform/project-windows.js'
import { presentDesktopSecondaryWindow } from '../src/main/platform/windows.js'

vi.mock('electron', () => ({
  BrowserWindow: class extends EventEmitter {
    isDestroyed = () => false
  },
  ipcMain: {},
  screen: {
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => ({ workArea: {} }),
  },
}))
vi.mock('../src/main/platform/windows.js', () => ({
  createProjectWindowBoundsStore: () => ({ read: () => null }),
  desktopWindowMaterial: () => ({}),
  fitProjectWindowBounds: () => ({}),
  presentDesktopSecondaryWindow: vi.fn(async () => {}),
  secureWindow: () => {},
  trustedCaller: () => true,
  windowOptions: () => ({}),
}))

it('项目详情慢时先显示窗口，校验完成前等待项目文件授权', async () => {
  const project = Promise.withResolvers<void>()
  const handlers = new Map<string, (event: IpcMainInvokeEvent, value: unknown) => unknown>()
  const manager = registerProjectWindows({
    ipc: { handle: (channel, handler) => { handlers.set(channel, handler) } },
    mainWindow: () => undefined as BrowserWindow | undefined,
    trustsChatPanel: () => true,
    uiUrl: 'https://example.test/desktop.html',
    preload: '', dataDirectory: '', quitting: () => false,
    readProject: () => project.promise,
    isWorkspaceBoundToProject: async () => false,
  })
  const event = {} as IpcMainInvokeEvent
  const opened = handlers.get(projectWindowChannels.open)!(event, 3)
  await vi.waitFor(() => expect(presentDesktopSecondaryWindow).toHaveBeenCalledOnce())
  expect(await manager.trusts(event, DESKTOP_CHANNELS.appearance, undefined)).toBe(true)
  const files = manager.trusts(event, DESKTOP_CHANNELS.files, { action: 'list', directoryId: 'project:3' })
  expect(await Promise.race([files, Promise.resolve('等待校验')])).toBe('等待校验')
  project.resolve()
  expect(await files).toBe(true)
  await opened
})
