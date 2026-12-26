import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { desktopBootPaintedChannel, desktopBootShownChannel } from '@gugu/desktop-contracts'
import { presentDesktopSecondaryWindow } from '../src/main/platform/windows.js'

vi.mock('../src/main/platform/index.js', () => ({ desktopPlatform: vi.fn() }))

it.each([
  'projectWindow=3#project-boot',
  'filePreview=1#preview-boot',
])('静态骨架已绘制时立即显示，入口仍在加载且就绪事件不重复开窗（%s）', async suffix => {
  const url = `https://example.test/desktop.html?${suffix}`
  const navigation = Promise.withResolvers<void>()
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: { url }, isDestroyed: () => false, send: vi.fn(),
  })
  const window = Object.assign(new EventEmitter(), {
    webContents: contents, isDestroyed: () => false, loadURL: () => navigation.promise, show: vi.fn(), invalidateShadow: vi.fn(),
  })
  const presented = presentDesktopSecondaryWindow(window as unknown as BrowserWindow, url)

  contents.emit('ipc-message', { sender: contents, senderFrame: { url } }, desktopBootPaintedChannel)
  expect(window.show).not.toHaveBeenCalled()

  contents.mainFrame.url = url.split('#')[0]!
  contents.emit('ipc-message', { sender: contents, senderFrame: contents.mainFrame }, desktopBootPaintedChannel)
  expect(window.show).toHaveBeenCalledOnce()
  expect(contents.send).toHaveBeenCalledWith(desktopBootShownChannel)

  window.emit('ready-to-show')
  navigation.resolve()
  await presented
  expect(window.show).toHaveBeenCalledOnce()
})
