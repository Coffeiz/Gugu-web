import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { CoreHost } from '../src/main/core-host.js'
import { createDesktopWorkspaces } from '../src/main/auth/workspaces.js'

async function fixture(run: (root: string, files: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'gugu-account-workspaces-'))
  try { await run(root, join(root, 'Gugu-data')) }
  finally { await rm(root, { recursive: true, force: true }) }
}

function legacyDatabase(root: string, owner: string, bound = false) {
  const db = new DatabaseSync(join(root, 'core.db'))
  try {
    db.exec("CREATE TABLE core_runtime_meta(key TEXT,value TEXT); CREATE TABLE example(title TEXT); INSERT INTO example VALUES ('旧数据')")
    db.prepare("INSERT INTO core_runtime_meta VALUES ('owner_id',?)").run(owner)
    if (bound) db.exec('CREATE TABLE desktop_project_sync(state_json TEXT); INSERT INTO desktop_project_sync VALUES (\'{}\')')
  } finally { db.close() }
}

it('本地旧库保留原 UID 与旧附件字节，SaaS 和同 UID 的 WebHost 分别分配工作区', async () => fixture(async (root, files) => {
  const localUid = randomUUID(), remoteId = randomUUID()
  legacyDatabase(root, localUid)
  await mkdir(join(files, localUid, 'personal'), { recursive: true })
  await writeFile(join(files, localUid, 'personal', 'original'), '原有个人文件')
  await mkdir(join(root, localUid, '.agent', 'prompt'), { recursive: true })
  await writeFile(join(root, localUid, '.agent', 'prompt', 'persona.md'), '本机人格')
  await mkdir(join(root, 'agent-attachments'))
  await writeFile(join(root, 'agent-attachments', 'fixture'), '本机附件')
  const manager = await createDesktopWorkspaces(root, files, false)
  expect(manager.usageStatisticsEnabled()).toBe(false)
  const personal = await manager.resolve(null)
  expect(personal.uid).toBe(localUid)
  expect(personal.files).toBe(join(files, 'local'))
  expect(await readFile(join(personal.files, 'personal', 'original'), 'utf8')).toBe('原有个人文件')
  expect(await readFile(join(personal.directory, localUid, '.agent', 'prompt', 'persona.md'), 'utf8')).toBe('本机人格')
  await expect(readFile(join(personal.directory, '.chat_attachments', 'fixture'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await readFile(join(root, 'agent-attachments', 'fixture'), 'utf8')).toBe('本机附件')
  expect(await readFile(join(personal.directory, 'agent-attachments', 'fixture'), 'utf8')).toBe('本机附件')
  const db = new DatabaseSync(personal.database, { readOnly: true })
  try { expect(db.prepare('SELECT title FROM example').get()?.title).toBe('旧数据') }
  finally { db.close() }
  const saas = { origin: 'https://cloud.example.test', accountId: remoteId }
  const host = { origin: 'https://host.example.test', accountId: remoteId }
  const cloudWorkspace = await manager.resolve(saas)
  expect(cloudWorkspace.uid).toBe(remoteId)
  const webWorkspace = await manager.resolve(host)
  expect(webWorkspace.uid).not.toBe(remoteId)
  const restarted = await createDesktopWorkspaces(root, files, false)
  expect(await restarted.resolve(null)).toEqual(personal)
  expect(await restarted.resolve(saas)).toEqual(cloudWorkspace)
  expect(await restarted.resolve(host)).toEqual(webWorkspace)
}))

it('保留已绑定的旧库与文件，新的本地账号和远程账号无法采用旧 UID', async () => fixture(async (root, files) => {
  const legacy = randomUUID()
  legacyDatabase(root, legacy, true)
  await mkdir(join(files, 'personal'), { recursive: true })
  await writeFile(join(files, 'personal', 'fixture'), '归属待确认')
  const original = await readFile(join(root, 'core.db'))
  const manager = await createDesktopWorkspaces(root, files, false)
  expect((await manager.resolve(null)).uid).not.toBe(legacy)
  expect((await manager.resolve({ origin: 'https://cloud.example.test', accountId: legacy })).uid).not.toBe(legacy)
  expect(await readFile(join(root, 'core.db'))).toEqual(original)
  expect(await readFile(join(files, '.owner-layout-v1'), 'utf8')).toBe(legacy + '\n')
  expect(await readFile(join(files, 'personal', 'fixture'), 'utf8')).toBe('归属待确认')
}))

it('本地库沿用既有数据库 owner，原目录和已保存的数据仍可读取', async () => fixture(async (root, files) => {
  const initial = await (await createDesktopWorkspaces(root, files, false)).resolve(null)
  const actualOwner = randomUUID()
  legacyDatabase(initial.directory, actualOwner)
  const workspaces = await createDesktopWorkspaces(root, files, false)
  expect(await workspaces.resolve(null)).toEqual({ ...initial, uid: actualOwner })
  const remote = await workspaces.resolve({ origin: 'https://cloud.example.test', accountId: actualOwner })
  expect(remote.uid).not.toBe(actualOwner)
  const db = new DatabaseSync(initial.database)
  try {
    expect(db.prepare('SELECT title FROM example').get()?.title).toBe('旧数据')
    db.exec('CREATE TABLE desktop_project_sync(state_json TEXT); INSERT INTO desktop_project_sync VALUES (\'{}\')')
  }
  finally { db.close() }
  await expect(createDesktopWorkspaces(root, files, false)).rejects.toThrow('本机工作区数据库归属冲突')
}))

it('退出 A 时可提前启动本地 Core，本地与 B 都无法看到 A 的离线数据，返回 A 后原样保留', async () => fixture(async (root, files) => {
  const manager = await createDesktopWorkspaces(root, files, false)
  const local = await manager.resolve(null)
  const server = 'https://cloud.example.test'
  const accountA = { origin: server, accountId: randomUUID() }
  const accountB = { origin: server, accountId: randomUUID() }
  const a = await manager.resolve(accountA), b = await manager.resolve(accountB)
  const account = JSON.stringify([server, accountA.accountId])
  let pending: unknown
  const entry = fileURLToPath(new URL('../../../packages/core/dist/runtime/transport/stdio.js', import.meta.url))
  async function run(workspace: typeof a, expected: string[], create?: string, beforeClose?: () => Promise<void>) {
    const core = await CoreHost.launch(process.execPath, entry, workspace.database, undefined, undefined,
      files, undefined, undefined, undefined, undefined, workspace.uid, workspace === local)
    try {
      expect(core.ownerId).toBe(workspace.uid)
      const rows = await core.request<{ items: Array<{ name: string }> }>('projects.board.list', { collection: 'active', offset: 0 })
      expect(rows.items.map(row => row.name)).toEqual(expected)
      if (create) await core.request('projects.create', { name: create })
      const sync = (action: string, fields = {}) => core.request('projects.sync.desktop', { action, account, ...fields })
      if (workspace === a) {
        if (create) {
          await sync('enable-auto')
          await sync('initial-complete', { cursor: '0' })
          await sync('enroll')
          pending = await sync('prepare')
          expect(pending).toMatchObject({ operation: 'upsert', data: { name: create } })
        } else {
          expect(await sync('status')).toMatchObject({ bound: true, initialized: true, cursor: '0' })
          expect(await sync('prepare')).toEqual(pending)
        }
      } else expect(await sync('status')).toEqual({ bound: false, blocked: false })
      await beforeClose?.()
    } finally { await core.close() }
  }
  await run(local, [], '本地项目')
  await run(a, [], '账号 A 离线项目', async () => {
    await mkdir(join(a.files, 'personal'), { recursive: true })
    await writeFile(join(a.files, 'personal', 'a-only'), '账号 A 文件')
    expect((await stat(join(local.files, '.agent', 'memories'))).isDirectory()).toBe(true)
    await run(local, ['本地项目'])
    await expect(readFile(join(local.files, 'personal', 'a-only'))).rejects.toMatchObject({ code: 'ENOENT' })
  })
  await run(b, [])
  await expect(readFile(join(b.files, 'personal', 'a-only'))).rejects.toMatchObject({ code: 'ENOENT' })
  await run(a, ['账号 A 离线项目'])
  expect(await readFile(join(a.files, 'personal', 'a-only'), 'utf8')).toBe('账号 A 文件')
}), 30_000)

it('注销按服务器和账号映射清理 SQLite 主库及日志，保留工作区文件与其他账号', async () => fixture(async (root, files) => {
  const manager = await createDesktopWorkspaces(root, files, false)
  const accountId = randomUUID()
  const account = { origin: 'https://cloud.example.test', accountId }
  const otherAccount = { origin: 'https://host.example.test', accountId }
  const workspace = await manager.resolve(account)
  const other = await manager.resolve(otherAccount)
  const local = await manager.resolve(null)
  for (const entry of [workspace, other, local]) legacyDatabase(entry.directory, entry.uid)
  const artifacts = ['-wal', '-shm', '-journal']
  // 已关闭的真实 SQLite 主库上覆盖普通日志文件，用于检查精确的清理边界。
  await mkdir(workspace.files, { recursive: true })
  await writeFile(join(workspace.files, '工作区文件.txt'), '需要保留')
  await writeFile(join(workspace.directory, 'core.backup.db'), '用户备份')
  // WAL 和 SHM 需为 SQLite 可打开的状态；空文件模拟关闭后残留的日志。
  for (const suffix of artifacts) await writeFile(workspace.database + suffix, '')
  await manager.removeAccountDatabase(account)
  await manager.removeAccountDatabase(account)
  for (const suffix of ['', ...artifacts])
    await expect(stat(workspace.database + suffix)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await readFile(join(workspace.files, '工作区文件.txt'), 'utf8')).toBe('需要保留')
  expect(await readFile(join(workspace.directory, 'core.backup.db'), 'utf8')).toBe('用户备份')
  expect((await stat(other.database)).isFile()).toBe(true)
  expect((await stat(local.database)).isFile()).toBe(true)
  await expect(manager.removeAccountDatabase({ ...account, accountId: local.uid })).rejects.toThrow('无法确认')
}))

it('注销遇到归属不匹配的数据库时停止清理', async () => fixture(async (root, files) => {
  const manager = await createDesktopWorkspaces(root, files, false)
  const account = { origin: 'https://cloud.example.test', accountId: randomUUID() }
  const workspace = await manager.resolve(account)
  legacyDatabase(workspace.directory, randomUUID())
  await expect(manager.removeAccountDatabase(account)).rejects.toThrow('归属不匹配')
  expect((await stat(workspace.database)).isFile()).toBe(true)
}))

it('新安装默认分享统计，关闭后切换账号及重启均保留选择', async () => fixture(async (root, files) => {
  const fresh = await createDesktopWorkspaces(root, files, false)
  expect(fresh.usageStatisticsEnabled(false)).toBe(true)
  const account = { origin: 'https://cloud.example.test', accountId: randomUUID() }
  const [workspace] = await Promise.all([
    fresh.resolve(account),
    fresh.setDeviceUsageStatistics(false),
  ])
  expect(fresh.usageStatisticsEnabled(true)).toBe(false)
  const restarted = await createDesktopWorkspaces(root, files, true)
  expect((await restarted.resolve(account)).uid).toBe(workspace.uid)
  expect(restarted.usageStatisticsEnabled(true)).toBe(false)
  await restarted.setDeviceUsageStatistics(true)
  expect(restarted.usageStatisticsEnabled(false)).toBe(true)
}))

it('旧安装升级保留工作区统计偏好，未选择过的用户保持关闭', async () => fixture(async (root, files) => {
  await writeFile(join(root, 'workspace-registry.json'), JSON.stringify({ local: randomUUID(), accounts: {} }))
  const existing = await createDesktopWorkspaces(root, files, false)
  expect(existing.usageStatisticsEnabled()).toBe(false)
  expect(existing.usageStatisticsEnabled(false)).toBe(false)
  expect(existing.usageStatisticsEnabled(true)).toBe(true)
  await existing.setDeviceUsageStatistics(true)
  expect(existing.usageStatisticsEnabled(false)).toBe(false)
}))
