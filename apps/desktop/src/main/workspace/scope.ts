import { ipcMain } from 'electron'

/** 每次打开工作区时登记的进程级资源，由该工作区关闭时释放。 */
export function createWorkspaceScope() {
  const disposers: (() => void | Promise<void>)[] = []
  function add(dispose: () => void | Promise<void>) { disposers.push(dispose) }
  const ipc: Pick<typeof ipcMain, 'handle' | 'on'> = {
    handle(channel, handler) {
      ipcMain.handle(channel, handler)
      add(() => ipcMain.removeHandler(channel))
    },
    on(channel, listener) {
      ipcMain.on(channel, listener)
      add(() => { ipcMain.removeListener(channel, listener) })
      return ipcMain
    },
  }
  async function close(report: (error: unknown) => void) {
    // 先同步解绑 IPC 和监听器，再等待异步资源释放。
    const work = disposers.splice(0).reverse().map(async dispose => { await dispose() })
    for (const result of await Promise.allSettled(work)) if (result.status === 'rejected') report(result.reason)
  }
  return { add, ipc, close }
}
