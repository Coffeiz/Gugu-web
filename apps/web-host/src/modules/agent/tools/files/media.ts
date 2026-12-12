import { openAnchoredLocalFile } from '@gugu/fs/node'
import { posix } from 'node:path'
import { createViewMediaTool as createCoreViewMediaTool, withViewMediaReferences } from '@gugu/core/agent'
import type { RunIdentity } from '@gugu/core/agent'
import { readSessionToolAttachments } from './session-attachments.js'
import type { Pool } from 'pg'
import type { FileHandle } from 'node:fs/promises'
import type { ShellMountPlan } from '../../../terminals/sandbox/bubblewrap.js'

export { withViewMediaReferences }

/** Web 注入会话沙箱和附件授权，媒体读取与引用生命周期由 Core 处理。 */
export function createViewMediaTool(options: Omit<Parameters<typeof createCoreViewMediaTool>[0], 'openPath' | 'openAttachment'> & {
  mount(identity: RunIdentity, signal: AbortSignal): Promise<ShellMountPlan | null>
  attachments?: { pool: Pick<Pool, 'query'>; download(ownerId: string, attachId: string): Promise<{ handle: FileHandle }> }
}) {
  return createCoreViewMediaTool({ ...options, ...createWebMediaReaders(options) })
}

export function createWebMediaReaders(options: Pick<Parameters<typeof createViewMediaTool>[0], 'mount' | 'attachments' | 'authorize'> & { currentSessionOnly?: boolean }):
  Pick<Parameters<typeof createCoreViewMediaTool>[0], 'openPath' | 'openAttachment'> {
  const { attachments, mount } = options
  return {
    async openPath(identity, requested, signal) {
      if (requested.includes('\\') || requested.includes('\0') || requested.split('/').includes('..')) return null
      const plan = await mount(identity, signal)
      if (!plan) return null
      const path = posix.resolve(plan.sandboxCwd, requested)
      const entry = [...plan.sandboxMounts].sort((a, b) => b.target.length - a.target.length)
        .find(item => path === item.target || path.startsWith(item.target + '/'))
      let file: Awaited<ReturnType<typeof openAnchoredLocalFile>> = null
      try {
        if (entry?.descriptor !== undefined && path !== entry.target)
          file = await openAnchoredLocalFile(entry.descriptor, path.slice(entry.target.length + 1))
      } finally {
        try { await plan.close() }
        catch (error) { await file?.handle.close(); throw error }
      }
      return file ? { ...file, previewPath: path } : null
    },
    ...(attachments ? { openAttachment: async (identity, attachId, signal) => {
      const [row] = await readSessionToolAttachments(attachments.pool, identity, [attachId], !options.currentSessionOnly)
      signal.throwIfAborted()
      if (!row || !['image', 'video', 'audio', 'voice'].includes(row.kind) || !await options.authorize(identity, signal)) return null
      const { handle } = await attachments.download(identity.ownerId, attachId)
      try {
        const stats = await handle.stat()
        if (stats.isFile() && stats.size === Number(row.size) && !signal.aborted) return { handle, size: stats.size, name: row.ext ? `media.${row.ext}` : row.name }
      } catch (error) {
        await handle.close()
        throw error
      }
      await handle.close()
      return null
    } } : {}),
  }
}
