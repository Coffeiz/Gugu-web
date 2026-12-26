import { cp, lstat, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import type { RemoteSession } from '@gugu/auth/contracts'
import { openLocalFile } from '@gugu/fs/node'
import { maxMemoryValueBytes, personalMemoryFiles } from '@gugu/sync/memory/records'
import { listDesktopImMemoryPaths } from '@gugu/core/agent/memory/desktop-files'
import { DesktopError, type CoreHost } from '../../core-host.js'

type Source = { database: string; uid: string; files: string }

async function stageWorkspaceMemory(source: Source, filesRoot: string, signal: AbortSignal) {
  const info = await lstat(source.files).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!info) return
  if (!info.isDirectory()) throw new DesktopError('storage_error', '本地工作区文件目录无效')
  const destination = join(filesRoot, 'local')
  async function stage(path: string) {
    signal.throwIfAborted()
    const file = await openLocalFile(source.files, path)
    if (!file) return
    try {
      if (file.size > maxMemoryValueBytes) throw new DesktopError('storage_error', '记忆文件超过同步大小限制')
      const bytes = Buffer.alloc(file.size + 1)
      const { bytesRead } = await file.handle.read(bytes, { position: 0 })
      if (bytesRead !== file.size) throw new DesktopError('storage_error', '记忆文件在同步时发生变化')
      const target = join(destination, path)
      await mkdir(dirname(target), { recursive: true, mode: 0o700 })
      await writeFile(target, bytes.subarray(0, bytesRead), { flag: 'wx', mode: 0o600, signal })
    } finally { await file.handle.close() }
  }
  for (const name of Object.values(personalMemoryFiles)) await stage('.agent/memories/' + name)
  for await (const { path } of listDesktopImMemoryPaths(source.files, source.uid)) await stage(path)
}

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
        const attachments = join(dirname(local.database), '.chat_attachments')
        const attachmentInfo = await lstat(attachments).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error
        })
        if (attachmentInfo?.isDirectory()) {
          await cp(attachments, join(directory, '.chat_attachments'), { recursive: true, verbatimSymlinks: true })
        }
        const filesRoot = join(directory, 'files')
        await stageWorkspaceMemory(local, filesRoot, signal)
        const path = join(directory, 'workspace.zip')
        const exporter = await options.launch(snapshot, filesRoot, local.uid)
        const cancelExport = () => { void exporter.close().catch(() => {}) }
        signal.addEventListener('abort', cancelExport, { once: true })
        try {
          signal.throwIfAborted()
          if (exporter.ownerId !== local.uid) throw new DesktopError('conflict', '本地工作区身份已变化')
          await exporter.request('preferences.exportBusinessArchive', { path, includeDrafts: true, includeImMemory: true })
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
