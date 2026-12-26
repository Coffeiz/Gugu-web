import { EventEmitter } from 'node:events'
import { setImmediate as nextTurn } from 'node:timers/promises'
import type { BrowserWindow } from 'electron'
import { expect, it } from 'vitest'
import { createWorkspaceWindowOrder } from '../src/main/platform/workspace-window-order.js'

it.each([false, true])('主窗口恢复时保留原有前后顺序，主窗口在前：%s', async mainWasFront => {
  const raised: string[] = []
  class WorkspaceWindow extends EventEmitter {
    minimized = false
    focused = false
    constructor(readonly name: string) { super() }
    isDestroyed() { return false }
    isVisible() { return true }
    isMinimized() { return this.minimized }
    isFocused() { return this.focused }
    moveTop() { raised.push(this.name) }
    get window() { return this as unknown as BrowserWindow }
  }
  const order = createWorkspaceWindowOrder()
  const main = new WorkspaceWindow('主窗口')
  const project = new WorkspaceWindow('项目')
  const preview = new WorkspaceWindow('预览')
  order.track(main.window, true)
  order.track(project.window)
  order.track(preview.window)
  if (mainWasFront) main.emit('focus')
  expect(order.front()).toBe(mainWasFront ? main.window : preview.window)

  main.minimized = true
  main.emit('minimize')
  project.minimized = true
  expect(order.front()).toBe(preview.window)
  main.minimized = false
  main.emit('restore')
  await nextTurn()
  expect(raised).toEqual([])
  main.focused = true
  main.emit('focus')
  await nextTurn()

  expect(raised).toEqual(mainWasFront ? ['预览', '主窗口'] : ['主窗口', '预览'])
  expect(order.front()).toBe(mainWasFront ? main.window : preview.window)
  order.dispose()
  expect(order.front()).toBeUndefined()
})

it('Dock 激活时恢复隐藏的主窗口，已有可见工作区窗口时保留原层级', () => {
  const order = createWorkspaceWindowOrder()
  let visible = false
  let opens = 0
  const windowStub = (isVisible: () => boolean) => Object.assign(new EventEmitter(), {
    isDestroyed: () => false, isVisible, isMinimized: () => false,
  }) as unknown as BrowserWindow
  order.track(windowStub(() => visible), true)
  const activate = () => order.activateFromDock(() => { opens++; visible = true })
  activate()
  expect(opens).toBe(1)
  activate()
  expect(opens).toBe(1)
  visible = false
  order.track(windowStub(() => true))
  activate()
  expect(opens).toBe(1)
  order.dispose()
})
