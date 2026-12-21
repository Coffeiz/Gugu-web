import { createHash, randomUUID } from 'node:crypto'
import { cp, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { RemoteSession } from '@gugu/auth/contracts'

type Account = Pick<RemoteSession, 'origin' | 'accountId'>
type Registry = { local: string; shareUsageStatistics?: boolean; legacy?: string; accounts: Record<string, string> }
const uidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const key = (account: Account) => createHash('sha256').update(JSON.stringify([
  account.origin, account.accountId.toLowerCase(),
])).digest('hex')

async function info(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
}

function inspectLegacy(path: string) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const owner = db.prepare("SELECT value FROM core_runtime_meta WHERE key='owner_id'").get()?.value
    if (typeof owner !== 'string' || !uidPattern.test(owner)) throw new Error('旧工作区 UID 无效')
    const bound = ['desktop_project_sync', 'desktop_workspace_sync', 'desktop_task_notice_consent'].some(table =>
      db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)
      && db.prepare('SELECT 1 FROM ' + table + ' LIMIT 1').get())
    return { owner, bound }
  } finally { db.close() }
}

async function copyLegacyEntry(from: string, to: string) {
  const source = await info(from)
  if (!(source?.isFile() || source?.isDirectory()) || await info(to)) return
  const temporary = to + '.' + randomUUID()
  try {
    await cp(from, temporary, { recursive: true, errorOnExist: true, force: false })
    await rename(temporary, to)
  } finally { await rm(temporary, { recursive: true, force: true }) }
}

async function copyLegacySettings(root: string, directory: string) {
  const settings = /^(?:agent-model|auxiliary-models|embedding-model|mail-version-key|file-workspaces\.json|blob_storage|im-(?:qq|wechat|feishu|telegram)(?:-[A-Za-z0-9_-]+)?)$/u
  for (const sourceRoot of [root, join(root, 'credentials')]) {
    if (!(await info(sourceRoot))?.isDirectory()) continue
    for (const name of (await readdir(sourceRoot)).filter(name => settings.test(name)))
      await copyLegacyEntry(join(sourceRoot, name), join(directory, name))
  }
}

export async function createDesktopWorkspaces(root: string, filesRoot: string, hasLegacySession: boolean) {
  await mkdir(root, { recursive: true, mode: 0o700 })
  const registryPath = join(root, 'workspace-registry.json')
  async function persist(registry: Registry) {
    const temporary = registryPath + '.' + randomUUID()
    try {
      await writeFile(temporary, JSON.stringify(registry), { flag: 'wx', mode: 0o600 })
      await rename(temporary, registryPath)
    } finally { await rm(temporary, { force: true }) }
  }

  const encoded = await readFile(registryPath, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  let registry: Registry
  const migrated = encoded === undefined
  if (encoded !== undefined) {
    registry = JSON.parse(encoded) as Registry
    if (!uidPattern.test(registry.local) || (registry.legacy && !uidPattern.test(registry.legacy))
      || Object.keys(registry.accounts).some(account => !/^[a-f0-9]{64}$/u.test(account))
      || Object.values(registry.accounts).some(uid => !uidPattern.test(uid))
      || new Set([registry.local, ...Object.values(registry.accounts)]).size !== Object.keys(registry.accounts).length + 1)
      throw new Error('工作区映射无效')
  } else {
    const legacy = join(root, 'core.db')
    const previous = await info(legacy)
    registry = { local: randomUUID(), accounts: {} }
    // 仅全新安装使用设备级开关。已有注册表或旧数据继续读取原工作区偏好。
    if (!previous && !hasLegacySession && !await info(join(root, 'remote-session'))
      && !await info(join(root, 'device-id')) && !await info(join(root, 'memory-sync'))
      && !(await readdir(root)).some(name => uidPattern.test(name)))
      registry.shareUsageStatistics = true
    if (previous) {
      if (!previous.isFile()) throw new Error('旧工作区数据库无效')
      const { owner, bound } = inspectLegacy(legacy)
      if (bound || hasLegacySession || await info(join(root, 'remote-session')) || await info(join(root, 'memory-sync'))) {
        registry.legacy = owner
        // 旧版扁平目录一并保留，防止 Core 首次启动时把未知归属的文件移进新本地账号。
        await mkdir(filesRoot, { recursive: true, mode: 0o700 })
        await writeFile(join(filesRoot, '.owner-layout-v1'), owner + '\n', { flag: 'wx', mode: 0o600 })
          .catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error })
      }
      else {
        registry.local = owner
        const directory = join(root, owner)
        await mkdir(directory, { recursive: true, mode: 0o700 })
        if (!(await info(directory))?.isDirectory()) throw new Error('本机工作区目录无效')
        const dest = join(directory, 'core.db')
        if (!await info(dest)) {
          const copy = dest + '.' + randomUUID()
          const db = new DatabaseSync(legacy, { readOnly: true })
          try {
            db.prepare('VACUUM INTO ?').run(copy)
            await rename(copy, dest)
          } finally { db.close(); await rm(copy, { force: true }) }
        }
        await copyLegacySettings(root, directory)
        await copyLegacyEntry(join(root, 'agent-attachments'), join(directory, 'agent-attachments'))
        // 文本偏好以数据库父目录为根，升级后仍按原 UID 寻址。
        const oldPrompt = join(directory, '.agent', 'prompt')
        if (await info(oldPrompt)) {
          const profileAgent = join(directory, owner, '.agent')
          await mkdir(profileAgent, { recursive: true, mode: 0o700 })
          await copyLegacyEntry(oldPrompt, join(profileAgent, 'prompt'))
        }
        const oldFiles = join(filesRoot, owner)
        if (await info(oldFiles)) {
          if (!(await info(oldFiles))?.isDirectory() || await info(join(filesRoot, 'local')))
            throw new Error('本机文件工作区迁移路径冲突')
          await rename(oldFiles, join(filesRoot, 'local'))
        }
      }
    }
    await persist(registry)
  }

  const localDatabase = join(root, registry.local, 'core.db')
  const localDatabaseInfo = await info(localDatabase)
  let localOwner = registry.local
  if (localDatabaseInfo) {
    if (!localDatabaseInfo.isFile()) throw new Error('本机工作区数据库无效')
    const { owner, bound } = inspectLegacy(localDatabase)
    if (owner !== registry.local) {
      // 旧开发版可能先分配目录，再用随机 owner 建库。只恢复未绑定账号的本机库。
      if (bound || owner === registry.legacy || Object.values(registry.accounts).includes(owner) || await info(join(root, owner)))
        throw new Error('本机工作区数据库归属冲突')
      localOwner = owner
    }
  }

  // 设置变更与首次登录可能并发，按最新注册表串行合并，避免覆盖账号映射。
  let writing = Promise.resolve()
  function updateRegistry(change: (current: Registry) => Registry) {
    const task = writing.then(async () => {
      const next = change(registry)
      await persist(next)
      registry = next
    })
    writing = task.catch(() => {})
    return task
  }

  function usageStatisticsEnabled(workspaceValue?: boolean) {
    return registry.shareUsageStatistics === undefined ? workspaceValue === true : registry.shareUsageStatistics === true
  }

  async function setDeviceUsageStatistics(enabled: boolean) {
    if (registry.shareUsageStatistics === undefined) return
    await updateRegistry(current => ({ ...current, shareUsageStatistics: enabled }))
  }

  async function resolve(account: Account | null) {
    let uid = registry.local
    if (account) {
      const scope = key(account)
      uid = registry.accounts[scope] ?? ''
      if (!uid) {
        const occupied = new Set([registry.local, localOwner, registry.legacy, ...Object.values(registry.accounts)])
        uid = account.accountId.toLowerCase()
        while (!uidPattern.test(uid) || occupied.has(uid) || await info(join(root, uid)) || await info(join(filesRoot, uid)))
          uid = randomUUID()
        await updateRegistry(current => ({ ...current, accounts: { ...current.accounts, [scope]: uid } }))
      }
    }
    const directory = join(root, uid)
    await mkdir(directory, { recursive: true, mode: 0o700 })
    if (!(await info(directory))?.isDirectory()) throw new Error('账号工作区目录无效')
    return { uid: account ? uid : localOwner, directory, database: join(directory, 'core.db'), files: join(filesRoot, account ? uid : 'local') }
  }

  async function removeAccountDatabase(account: Account) {
    const uid = registry.accounts[key(account)]
    if (!uid || uid === registry.local || uid === localOwner || uid === registry.legacy)
      throw new Error('无法确认待清理的账号工作区')
    const directory = join(root, uid)
    if (!(await info(directory))?.isDirectory()) throw new Error('账号工作区目录无效')
    const database = join(directory, 'core.db')
    const paths = [database, database + '-wal', database + '-shm', database + '-journal']
    const entries = await Promise.all(paths.map(info))
    if (entries.some(entry => entry && !entry.isFile())) throw new Error('账号数据库文件路径无效')
    if (entries[0] && inspectLegacy(database).owner !== uid) throw new Error('账号数据库归属不匹配')
    // 主库无法删除时，保留日志以免破坏仍然存在的数据库。
    for (const path of paths) await rm(path, { force: true })
  }

  return { resolve, removeAccountDatabase, usageStatisticsEnabled, setDeviceUsageStatistics, migrated, hasMixedLegacy: registry.legacy !== undefined }
}

export const sameDesktopWorkspaceAccount = (left: Account | null, right: Account | null) =>
  left === null || right === null ? left === right : key(left) === key(right)
