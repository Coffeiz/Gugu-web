import { createHash, randomUUID } from 'node:crypto'
import { lstat, open, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { openLocalFile } from '@gugu/fs/node'
import { strToU8, Zip, ZipPassThrough } from 'fflate'
import type { Kysely } from 'kysely'
import type { DesktopMemoryFiles } from '../agent/memory/desktop-files.js'
import { discoverSkillBundles } from '../agent/skills/bundle-store.js'
import { CoreError, dataContext } from '../contracts/index.js'
import { clientRecord, projectRecord, utc, uuid } from '../data/codec.js'
import type { Database } from '../data/schema.js'
import { exportDesktopRelatedRecords } from './desktop-export-records.js'
import { maxDesktopArchiveRecordBytes } from './desktop-preflight.js'

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const zip32Boundary = 0xffffffff

/** path 是主进程创建的私有临时目录中的新文件。 */
export async function exportDesktopBusinessArchive(db: Kysely<Database>, ownerId: string, path: string, signal?: AbortSignal, memory?: Pick<DesktopMemoryFiles, 'readAll' | 'listImMemoryFiles'>,
  options: { includeDrafts?: boolean; includeImMemory?: boolean; attachmentRoot?: string; skillRoot?: string } = {},
) {
  const owner = dataContext(ownerId).ownerId.replaceAll('-', '')
  const origin = uuid(sha256('gugu.desktop.portability:' + owner).slice(0, 32))
  const entries: Array<{ path: string; category: string; size: number; sha256: string; records: number }> = []
  const categories: Record<string, { included: boolean; records: number; bytes: number }> = {}
  const output = await open(path, 'wx', 0o600)
  const chunks: Uint8Array[] = []
  let offset = 0
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    if (chunk.length) chunks.push(chunk)
  })

  async function flush() {
    for (const chunk of chunks.splice(0)) {
      if (offset + chunk.byteLength >= zip32Boundary) throw new CoreError('invalid_request', '归档超出 ZIP32 格式容量')
      for (let start = 0; start < chunk.length;) {
        signal?.throwIfAborted()
        const { bytesWritten } = await output.write(chunk, start, chunk.length - start, offset)
        if (!bytesWritten) throw new CoreError('storage_error', '归档写入不完整')
        start += bytesWritten
        offset += bytesWritten
      }
    }
  }

  async function add(path: string, source: Iterable<string | Uint8Array> | AsyncIterable<string | Uint8Array>, category?: string) {
    const entry = new ZipPassThrough(path)
    zip.add(entry)
    const hash = createHash('sha256')
    let size = 0
    let records = 0
    for await (const text of source) {
      signal?.throwIfAborted()
      const data = typeof text === 'string' ? strToU8(text) : text
      if (typeof text === 'string' && category && category !== 'archive_docs' && data.length > maxDesktopArchiveRecordBytes)
        throw new CoreError('invalid_request', '单条归档记录超出格式支持的大小')
      size += data.length
      hash.update(data)
      records++
      entry.push(data)
      await flush()
    }
    entry.push(new Uint8Array(), true)
    await flush()
    if (category) {
      if (category === 'archive_docs' || category === 'owner_memory' || path.startsWith('memory/im/scopes/') || path.startsWith('assets/')) records = 0
      if (entries.length >= 4096) throw new CoreError('invalid_request', '归档条目超过格式限制')
      entries.push({ path, category, size, sha256: hash.digest('hex'), records })
      const group = categories[category] ??= { included: true, records: 0, bytes: 0 }
      group.records += records
      group.bytes += size
    }
  }

  const portableId = (type: string, key: number | string, created: string) =>
    uuid(sha256(`${origin}:${type}:${key}:${utc(created)}`).slice(0, 32))

  function record(type: string, key: number | string, created: string, updated: string | null, deleted: string | null, fields: object, relations: object[] = []) {
    return JSON.stringify({
      record_schema: `gugu.${type}.v1`,
      portable_id: portableId(type, key, created),
      source_type: type, created_at: utc(created), updated_at: updated === null ? null : utc(updated),
      deleted_at: deleted === null ? null : utc(deleted), fields, relations,
    }) + '\n'
  }

  try {
    await db.transaction().execute(async tx => {
      const projectIds = new Map<number, string>()
      async function* projects() {
        for await (const row of tx.selectFrom('projects').selectAll().where('user_id', '=', owner).orderBy('id').stream()) {
          const { id, created_at, updated_at, deleted_at, name, summary, client, status, start_date, deadline,
            color, progress, stages_json, current_stage, priority, archived, done_at } = projectRecord(row)
          const stages: unknown = JSON.parse(stages_json)
          if (!Array.isArray(stages)) throw new CoreError('storage_error', '项目阶段数据无效')
          projectIds.set(id, portableId('project', id, created_at))
          yield record('project', id, created_at, updated_at, deleted_at, {
            name, summary, client, status, start_date, deadline, color, progress, stages, current_stage, priority, archived, done_at,
          })
        }
      }
      async function* clients() {
        for await (const row of tx.selectFrom('clients').selectAll().where('user_id', '=', owner).orderBy('id').stream()) {
          const { id, created_at, name, email, phone, address, notes } = clientRecord(row)
          yield record('client', id, created_at, null, null, { name, ...(row.contact == null ? {} : { contact: row.contact }), email, phone, address, notes })
        }
      }
      await add('records/projects.jsonl', projects(), 'projects')
      await add('records/clients.jsonl', clients(), 'clients')
      await exportDesktopRelatedRecords(tx, owner, add, record, portableId, projectIds, memory, options)
    })
    if (options.skillRoot) {
      const root = options.skillRoot
      async function exportBundleFiles(directory: string, archiveRoot: string, segments: string[] = []) {
        const folder = join(directory, ...segments)
        if (!(await lstat(folder)).isDirectory()) throw new CoreError('storage_error', '技能目录无效')
        const files = await readdir(folder, { withFileTypes: true })
        for (const item of files.sort((a, b) => a.name.localeCompare(b.name))) {
          signal?.throwIfAborted()
          const parts = [...segments, item.name]
          if (item.name === '.git' || item.name === '.env' || item.name.startsWith('.env.')) continue
          if (item.isDirectory()) {
            await exportBundleFiles(directory, archiveRoot, parts)
          } else if (item.isFile()) {
            const file = await openLocalFile(directory, parts.join('/'))
            if (!file) throw new CoreError('storage_error', '技能文件在导出期间丢失')
            try {
              await add(`${archiveRoot}/${parts.map(encodeURIComponent).join('/')}`,
                file.handle.createReadStream({ autoClose: false }), 'skills')
            } finally { await file.handle.close() }
          }
        }
      }
      for (const source of ['user', 'clawhub'] as const) {
        const { skills } = await discoverSkillBundles(root, ownerId, source)
        for (const skill of skills) await exportBundleFiles(skill.path, `assets/skills/${source}/${skill.slug}`)
      }
    }
    await add('README.txt', [
      '咕咕用户数据归档\n格式版本：1.0\n业务记录和记忆可增量导入。\n',
      '对话附件的名称、字节偏移、大小和校验值见 records/conversations/attachments.jsonl。\n',
      '技能包保存在 assets/skills/ 下。桌面增量导入会恢复聊天附件与技能包。\n',
    ], 'archive_docs')
    await add('manifest.json', [JSON.stringify({
      format_version: '1.0', origin_id: origin, export_id: randomUUID(), created_at: new Date().toISOString(),
      complete: false, categories, entries,
    }) + '\n'])
    await add('checksums.sha256', entries.map(entry => `${entry.sha256}  ${entry.path}\n`))
    zip.end()
    await flush()
    await output.sync()
  } finally {
    zip.terminate()
    await output.close()
  }
}
