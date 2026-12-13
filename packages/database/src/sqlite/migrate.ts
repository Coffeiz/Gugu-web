import { migrateSqliteLogical } from './logical-migrations.js'
export { migrateSqliteLogical } from './logical-migrations.js'
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type SQLite from 'better-sqlite3'
import { DatabaseError } from '../shared/error.js'
import { configureSqlite, loadSqliteDriver } from './driver.js'
import type { MigrationAction, MigrationStatus } from '../shared/command.js'
import { initializeSchema } from '../migrations/baseline/sqlite.js'
import { validateSqliteBaseline } from './validate.js'

async function createDatabase(path: string, ownerId?: string): Promise<boolean> {
  const target = resolve(path),
    parent = dirname(target),
    Driver = await loadSqliteDriver()
  if (existsSync(target)) return false
  mkdirSync(parent, { recursive: true })
  const directory = mkdtempSync(join(parent, '.core-initialize-')),
    temporary = join(directory, 'core.db')
  let db: SQLite.Database | undefined
  try {
    closeSync(openSync(temporary, 'wx', 0o600))
    db = new Driver(temporary)
    configureSqlite(db)
    if (db.pragma('journal_mode = WAL', { simple: true }) !== 'wal')
      throw new DatabaseError('storage_error', '本地数据库无法启用 WAL')
    db.exec('BEGIN IMMEDIATE')
    initializeSchema(db, ownerId)
    validateSqliteBaseline(db)
    migrateSqliteLogical(db, 'apply')
    db.exec('COMMIT')
    db.pragma('wal_checkpoint(TRUNCATE)')
    db.close()
    db = undefined
    // 完整文件发布前目标不可见；硬链接不覆盖已出现的用户文件。
    try { linkSync(temporary, target) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
      throw error
    }
    return true
  } finally {
    db?.close()
    for (const suffix of ['', '-wal', '-shm'])
      if (existsSync(temporary + suffix)) unlinkSync(temporary + suffix)
    rmdirSync(directory)
  }
}
export async function initializeSqlite(path: string, ownerId?: string): Promise<void> {
  if (ownerId !== undefined && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(ownerId))
    throw new DatabaseError('invalid_request', '本机工作区 UID 无效')
  if (!await createDatabase(path, ownerId)) throw new DatabaseError('storage_error', '数据库已存在，已拒绝覆盖')
}

const upgradeBackupSuffix = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z-[A-Za-z0-9]{6}\.bak$/u

function pruneUpgradeBackups(database: string, keep?: string): void {
  const parent = dirname(database)
  const prefix = `${basename(database)}.before-upgrade-`
  try {
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name === keep || !entry.name.startsWith(prefix)
        || !upgradeBackupSuffix.test(entry.name.slice(prefix.length))) continue
      try { unlinkSync(join(parent, entry.name)) } catch {
        // 清理失败时保留快照，后续启动会重试。
      }
    }
  } catch {
    // 无法枚举旧快照时，当前备份仍可用于升级和恢复。
  }
}

function snapshotSqlite(db: SQLite.Database, snapshot: string, exclusiveDriver?: typeof SQLite): void {
  if (process.platform === 'darwin' && exclusiveDriver) {
    // 独占连接在检查点完成后仍持有锁，克隆期间不会出现新的 WAL 写入。
    const [checkpoint] = db.pragma('wal_checkpoint(TRUNCATE)') as { busy: number; log: number }[]
    if (checkpoint?.busy === 0 && checkpoint.log <= 0) {
      // Node 直接请求原生克隆；不启动可能卡在系统授权中的 AppleScript 进程。
      let cloned = false
      try {
        copyFileSync(db.name, snapshot, constants.COPYFILE_FICLONE_FORCE | constants.COPYFILE_EXCL)
        cloned = true
      } catch {
        // 不支持克隆时使用下方 SQLite 一致快照，禁止退化成不受锁保护的普通复制。
      }
      if (cloned) {
        // 让快照能独立打开，避免只读检查时生成快照的 WAL 和 SHM。
        const copy = new exclusiveDriver(snapshot, { fileMustExist: true })
        try {
          if (copy.pragma('journal_mode = DELETE', { simple: true }) !== 'delete')
            throw new DatabaseError('storage_error', '本地数据库快照无法独立打开')
        } finally { copy.close() }
        return
      }
      if (existsSync(snapshot)) unlinkSync(snapshot)
    }
  }
  // SQLite 生成一致快照，包含仍在 WAL 中的已提交数据。
  db.prepare('VACUUM INTO ?').run(snapshot)
}

function retainLegacyAttachmentFiles(db: SQLite.Database) {
  const rows = db.prepare("SELECT attach_id, size FROM chat_attachments WHERE storage_key='agent-attachments/' || attach_id")
    .all() as { attach_id: string; size: number }[]
  if (!rows.length) return
  const root = dirname(db.name)
  const oldDirectory = join(root, 'agent-attachments'), newDirectory = join(root, '.chat_attachments')
  mkdirSync(newDirectory, { recursive: true, mode: 0o700 })
  if (!lstatSync(oldDirectory).isDirectory() || !lstatSync(newDirectory).isDirectory())
    throw new DatabaseError('storage_error', '附件目录不可用')
  for (const { attach_id, size } of rows) {
    if (!/^[a-f0-9]{32}$/u.test(attach_id)) throw new DatabaseError('storage_error', '附件标识无效')
    const from = join(oldDirectory, attach_id), to = join(newDirectory, attach_id)
    const original = lstatSync(from)
    if (!original.isFile() || original.size !== size) throw new DatabaseError('storage_error', '旧附件缺失或大小不符')
    try { linkSync(from, to) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const existing = lstatSync(to)
      if (existing.dev !== original.dev || existing.ino !== original.ino) throw error
    }
  }
}

export function upgradeExistingSqlite(db: SQLite.Database, exclusiveDriver?: typeof SQLite) {
  const info = validateSqliteBaseline(db)
  if (migrateSqliteLogical(db, 'check') === 'applied') {
    pruneUpgradeBackups(db.name)
    return { info, status: 'unchanged' as const }
  }

  const timestamp = new Date().toISOString().replaceAll(':', '-')
  const directory = mkdtempSync(join(dirname(db.name), '.core-upgrade-'))
  const snapshot = join(directory, basename(db.name))
  const backup = `${db.name}.before-upgrade-${timestamp}-${basename(directory).slice('.core-upgrade-'.length)}.bak`
  try {
    snapshotSqlite(db, snapshot, exclusiveDriver)
    chmodSync(snapshot, 0o600)
    const snapshotFile = openSync(snapshot, 'r+')
    try { fsyncSync(snapshotFile) } finally { closeSync(snapshotFile) }
    linkSync(snapshot, backup)
  } finally {
    for (const suffix of ['', '-wal', '-shm', '-journal'])
      if (existsSync(snapshot + suffix)) unlinkSync(snapshot + suffix)
    rmdirSync(directory)
  }
  pruneUpgradeBackups(db.name, basename(backup))

  const status = db.transaction(() => {
    retainLegacyAttachmentFiles(db)
    const status = migrateSqliteLogical(db, 'apply')
    validateSqliteBaseline(db)
    if (migrateSqliteLogical(db, 'check') !== 'applied' || db.pragma('quick_check', { simple: true }) !== 'ok')
      throw new DatabaseError('storage_error', '本地数据库升级校验失败')
    return status
  }).immediate()
  pruneUpgradeBackups(db.name)
  return { info, status }
}

export async function migrateSqlite(path: string, action: MigrationAction): Promise<MigrationStatus> {
  const target = resolve(path)
  if (action === 'apply' && await createDatabase(target)) return 'applied'
  if (!existsSync(target)) return 'pending'
  const Driver = await loadSqliteDriver()
  const db = new Driver(target, { readonly: action === 'check', fileMustExist: true })
  try {
    configureSqlite(db)
    if (action === 'apply') return upgradeExistingSqlite(db).status
    validateSqliteBaseline(db)
    return migrateSqliteLogical(db, action)
  } finally {
    db.close()
  }
}
