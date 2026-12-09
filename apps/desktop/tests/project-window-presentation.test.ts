import { EventEmitter } from 'node:events'
import { expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { desktopBootPaintedChannel, desktopBootShownChannel } from '@gugu/desktop-contracts'
import { presentDesktopSecondaryWindow } from '../src/main/windows.js'

vi.mock('../src/main/platform/index.js', () => ({ desktopPlatform: vi.fn() }))

it('项目骨架就绪后先显示窗口，入口加载完成后不重复开窗', async () => {
  const url = 'https://example.test/desktop.html?projectWindow=3#project-boot'
  const navigation = Promise.withResolvers<void>()
  const contents = Object.assign(new EventEmitter(), {
    mainFrame: { url }, isDestroyed: () => false, send: vi.fn(),
  })
  const window = Object.assign(new EventEmitter(), {
    webContents: contents, isDestroyed: () => false, loadURL: () => navigation.promise, show: vi.fn(),
  })
  const presented = presentDesktopSecondaryWindow(window as unknown as BrowserWindow, url)

  contents.emit('ipc-message', { sender: contents, senderFrame: { url } }, desktopBootPaintedChannel)
  expect(window.show).not.toHaveBeenCalled()

  contents.emit('ipc-message', { sender: contents, senderFrame: contents.mainFrame }, desktopBootPaintedChannel)
  expect(window.show).toHaveBeenCalledOnce()
  expect(contents.send).toHaveBeenCalledWith(desktopBootShownChannel)

  window.emit('ready-to-show')
  navigation.resolve()
  await presented
  expect(window.show).toHaveBeenCalledOnce()
})
