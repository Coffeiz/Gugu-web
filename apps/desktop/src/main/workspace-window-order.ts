import type { BrowserWindow } from 'electron'

function isVisibleWorkspaceWindow(window: BrowserWindow) {
  return !window.isDestroyed() && window.isVisible() && !window.isMinimized()
}

/** 从后到前记录普通窗口的相对顺序，只在主窗口真正恢复时重放。 */
export function createWorkspaceWindowOrder() {
  const windows = new Map<BrowserWindow, () => void>()

  function track(window: BrowserWindow, main = false) {
    let beforeMinimize: BrowserWindow[] | undefined
    let restoring = false
    let disposed = false
    const remember = () => {
      windows.delete(window)
      windows.set(window, dispose)
    }
    const minimize = () => {
      beforeMinimize = [...windows.keys()]
      restoring = false
    }
    const applyRestore = () => {
      if (!restoring) return
      setImmediate(() => {
        if (disposed || !restoring || !isVisibleWorkspaceWindow(window) || !window.isFocused()) return
        restoring = false
        const snapshot = beforeMinimize ?? []
        const order = [...new Set([...snapshot, ...windows.keys()])]
        beforeMinimize = undefined
        for (const item of order) {
          const stop = windows.get(item)
          if (!stop) continue
          windows.delete(item)
          windows.set(item, stop)
          if (isVisibleWorkspaceWindow(item)) item.moveTop()
        }
      })
    }
    const restore = () => {
      if (!beforeMinimize) return
      restoring = true
      applyRestore()
    }
    const focus = () => {
      if (!beforeMinimize) remember()
      applyRestore()
    }
    const dispose = () => {
      disposed = true
      windows.delete(window)
      window.off('focus', focus)
      window.off('minimize', minimize)
      window.off('restore', restore)
      window.off('closed', dispose)
    }
    remember()
    window.on('focus', focus)
    window.once('closed', dispose)
    if (main) {
      window.on('minimize', minimize)
      window.on('restore', restore)
    }
  }

  const front = () => [...windows.keys()].findLast(isVisibleWorkspaceWindow)
  return {
    track,
    front,
    activateFromDock(openMainWindow: () => void) {
      // 分离聊天和悬浮球不属于工作区，不能阻止 Dock 恢复隐藏的主窗口。
      if (!front()) openMainWindow()
    },
    dispose() {
      for (const stop of windows.values()) stop()
    },
  }
}
