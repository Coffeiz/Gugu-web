import { searchBatches, type SearchProgress } from '@gugu/search'
import { DESKTOP_CHANNELS, type DesktopSearchResult } from '@gugu/core/desktop'
import { DesktopError } from '../../core-host.js'
import { systemHandlers } from './system.js'
import { projectsHandlers } from './projects.js'
import { clientsHandlers } from './clients.js'
import { calendarHandlers } from './calendar.js'
import { canvasHandlers } from './canvas.js'
import { notesHandlers } from './notes.js'
import { operationsHandlers } from './operations.js'
import type { IpcHost, IpcHandlers } from '../../adapters/ipc/types.js'

type Hit = NonNullable<DesktopSearchResult['batch']>['items'][number]

export function workspaceHandlers(host: IpcHost, diagnostics: () => Promise<unknown>,
  searchFiles?: (queries: readonly string[], mode?: 'OR' | 'AND', perType?: number, signal?: AbortSignal, maxEntries?: number, progress?: SearchProgress<Hit>) => Promise<Pick<DesktopSearchResult, 'groups' | 'partial'> & { truncated?: boolean }>,
  resolveFileReference?: (id: string) => Promise<string | null>,
): IpcHandlers {
  // 生命周期限定在当前账号的处理器实例，窗口意外退出时回收未继续拉取的搜索。
  const tasks = new Map<string, { controller: AbortController; stream: ReturnType<typeof searchBatches<Hit>>; busy: boolean; timer?: NodeJS.Timeout }>()
  function cancel(id: string) {
    const task = tasks.get(id)
    if (!task) return
    tasks.delete(id)
    clearTimeout(task.timer)
    task.controller.abort()
    void task.stream.return(undefined).catch(() => {})
  }
  return {
    ...(searchFiles ? { [DESKTOP_CHANNELS.search]: async (value: unknown, expansion: unknown = 0) => {
      if (!Array.isArray(value) || value.length > 8 || value.some(term => typeof term !== 'string' || [...term].length > 64))
        throw new DesktopError('invalid_request', '搜索关键词无效')
      const queries = value.map((term: string) => term.trim()).filter(Boolean)
      if (expansion === 'business') return host.request<DesktopSearchResult>('desktop.search', { queries })
      if (expansion && typeof expansion === 'object') {
        const { action, id, references } = expansion as Record<string, unknown>
        if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{12,80}$/.test(id))
          throw new DesktopError('invalid_request', '搜索标识无效')
        if (action === 'cancel') { cancel(id); return { groups: [], total: 0 } }
        if (action === 'start' && queries.length && !tasks.has(id) && tasks.size < 16) {
          const controller = new AbortController()
          const stream = searchBatches<Hit>(controller.signal, references === true, async (progress, signal) => {
            const result = await searchFiles(queries, 'OR', 6, signal, undefined, progress)
            if (result.partial) progress.skip()
          })
          tasks.set(id, { controller, stream, busy: false })
        } else if (action !== 'next') throw new DesktopError('invalid_request', '搜索无法启动')
        const task = tasks.get(id)
        if (!task || task.busy) throw new DesktopError('invalid_request', '搜索已失效')
        task.busy = true
        clearTimeout(task.timer)
        try {
          const result = await task.stream.next()
          if (result.done) throw new DesktopError('invalid_request', '搜索已结束')
          if (result.value.done) cancel(id)
          else task.timer = setTimeout(() => cancel(id), 30_000).unref()
          return { groups: [], total: result.value.items.length, batch: result.value }
        } catch (error) {
          // 取消可能与正在等待下一批的 IPC 交错，正常结束该次拉取。
          if (task.controller.signal.aborted)
            return { groups: [], total: 0, batch: { items: [], scanned: 0, done: true, partial: true } }
          if (tasks.get(id) === task) cancel(id)
          throw error
        } finally { task.busy = false }
      }
      if (typeof expansion !== 'number' || !Number.isSafeInteger(expansion) || expansion < 0
        || !Number.isSafeInteger(10_000 * (expansion + 1)))
        throw new DesktopError('invalid_request', '搜索扩展次数无效')
      const perType = 6 * (expansion + 1)
      const [business, files] = await Promise.all([
        host.request<DesktopSearchResult>('desktop.search', { queries }),
        expansion ? searchFiles(queries, 'OR', perType, undefined, 10_000 * (expansion + 1)) : searchFiles(queries),
      ])
      return { ...business, partial: files.partial || files.truncated, total: business.total + files.groups.reduce((sum, group) => sum + group.items.length, 0),
        groups: [...business.groups, ...files.groups] }
    } } : {}),
    ...systemHandlers(host),
    ...projectsHandlers(host),
    ...clientsHandlers(host),
    ...calendarHandlers(host),
    ...canvasHandlers(host, resolveFileReference),
    ...notesHandlers(host),
    ...operationsHandlers(host, diagnostics),
  }
}
