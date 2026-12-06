import { cp, lstat, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import type { RemoteSession } from '@gugu/auth/contracts'
import { DesktopError, type CoreHost } from '../core-host.js'

type Source = { database: string; uid: string }
export function createLocalWorkspaceSync(options: {
  readSession(): Promise<RemoteSession | null>
  source(): Promise<Source>
  destination: Pick<CoreHost, 'request' | 'ownerId'>
  launch(database: string, root: string, owner: string): Promise<CoreHost>
}) {
  let operation: AbortController | undefined

  return {
    isBusy: () => !!operation,
    stop: () => operation?.abort(),
    async sync(target: unknown) {
      if (operation) throw new DesktopError('busy', '正在同步本地数据')
      operation = new AbortController()
      const { signal } = operation
      let directory: string | undefined
      try {
        const session = await options.readSession()
        const expected = target as { origin?: unknown; accountId?: unknown } | null
        if (!session || expected?.origin !== session.origin || expected.accountId !== session.accountId)
          throw new DesktopError('session_changed', '目标账号已变化，请重新确认')
        const local = await options.source()
        if (local.uid === options.destination.ownerId)
          throw new DesktopError('conflict', '请先切换到要导入数据的账号')
        const info = await lstat(local.database).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return undefined
          throw error
        })
        if (!info) return { sent: 0, skipped: 0, rejected: 0 }
        if (!info.isFile()) throw new DesktopError('storage_error', '本地工作区数据库无效')
        directory = await mkdtemp(join(tmpdir(), 'gugu-local-sync-'))
        const snapshot = join(directory, 'core.db')
        const source = new DatabaseSync(local.database, { readOnly: true })
        try {
          if (source.prepare("SELECT value FROM core_runtime_meta WHERE key='owner_id'").get()?.value !== local.uid)
            throw new DesktopError('conflict', '本地工作区身份已变化')
          await backup(source, snapshot)
        } finally { source.close() }

        signal.throwIfAborted()
        const attachments = join(dirname(local.database), 'agent-attachments')
        const attachmentInfo = await lstat(attachments).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
        })
        if (attachmentInfo?.isDirectory()) {
          await cp(attachments, join(directory, 'agent-attachments'), { recursive: true, verbatimSymlinks: true })
        }
        const path = join(directory, 'workspace.zip')
        const exporter = await options.launch(snapshot, join(directory, 'files'), local.uid)
        const cancelExport = () => { void exporter.close().catch(() => {}) }
        signal.addEventListener('abort', cancelExport, { once: true })
        try {
          signal.throwIfAborted()
          if (exporter.ownerId !== local.uid) throw new DesktopError('conflict', '本地工作区身份已变化')
          await exporter.request('preferences.exportBusinessArchive', { path, includeDrafts: true, includeImMemory: false })
        } finally {
          signal.removeEventListener('abort', cancelExport)
          await exporter.close()
        }
        signal.throwIfAborted()
        const { digest } = await options.destination.request<{ digest: string }>('preferences.preflightBusinessArchive', { path })
        signal.throwIfAborted()
        const { added, skipped } = await options.destination.request<{ added: number; skipped: number }>(
          'preferences.applyBusinessArchive', { path, digest })
        return { sent: added, skipped, rejected: 0 }
      } finally {
        try { if (directory) await rm(directory, { recursive: true, force: true }) }
        finally { operation = undefined }
      }
    },
  }
}
