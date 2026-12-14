import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, zipSync } from 'fflate'
import { sql } from 'kysely'
import { expect, it } from 'vitest'
import { createDesktopMemoryFiles } from '../../src/agent/memory/desktop-files.js'
import { initializeSqlite, openSqliteRuntime } from '../../src/data/sqlite.js'
import { importDesktopBusinessArchive } from '../../src/data-portability/desktop-import.js'

// 使用 1.7.13 Python 导出 Worker 和合成账号生成。完整包额外包含两条未知种类附件，
// 分别挂在消息和草稿上，与受支持的 TXT 共用同一段字节。
const fixture = (suffix = '') => fileURLToPath(new URL('../fixtures/portability/v1.7.13' + suffix + '.zip', import.meta.url))

it.each([true, false])('1.7.13 归档预检和增量导入保留项目、正文和草稿，包含文件=%s', async includeFiles => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-compat-'))
  const database = join(directory, 'local.db')
  await initializeSqlite(database)
  const { runtime, ownerId } = await openSqliteRuntime(database)
  try {
    const memory = createDesktopMemoryFiles(runtime.db, directory, ownerId)
    await memory.initialize()
    const file = fixture(includeFiles ? '' : '-no-files')
    const run = (path: string, digest?: string) => importDesktopBusinessArchive(
      runtime.db, ownerId, path, digest, undefined, memory, { attachmentRoot: directory, skillRoot: directory },
    )
    if (includeFiles) {
      // 跳过文件库也必须校验其字节。
      const zip = unzipSync(await readFile(file))
      zip['assets/files/file.bin']![0] = 0
      const bad = join(directory, 'bad.zip')
      await writeFile(bad, zipSync(zip))
      await expect(run(bad)).rejects.toMatchObject({ code: 'invalid_request' })
    }
    const plan = await run(file)
    // 保留本地账号，完整包另跳过一个文件库文件和两个未知种类附件。
    expect(plan.skipped).toBe(includeFiles ? 4 : 1)
    expect((await sql`SELECT id FROM projects`.execute(runtime.db)).rows).toHaveLength(0)
    expect(await run(file, plan.digest)).toEqual(plan)
    expect((await sql`SELECT name FROM projects`.execute(runtime.db)).rows).toEqual([{ name: '本账号项目' }])
    const message = (await sql<{ content: string; files: string | null }>`SELECT content,files FROM conversation_messages`.execute(runtime.db)).rows[0]!
    expect(message.content).toBe('测试正文')
    const cards = JSON.parse(message.files ?? '[]')
    expect(cards).toHaveLength(includeFiles ? 1 : 0)
    const draft = (await sql<{ items: string }>`SELECT items FROM conversation_pending_queues`.execute(runtime.db)).rows[0]!
    expect(JSON.parse(draft.items)).toMatchObject([{ text: '草稿', attachments: [] }])
    if (includeFiles) {
      const root = join(directory, '.chat_attachments')
      expect(await readdir(root)).toEqual([cards[0].attach_id])
      expect(await readFile(join(root, cards[0].attach_id), 'utf8')).toBe('abc')
    }
    expect((await run(file, plan.digest)).added).toBe(0)
  } finally {
    await runtime.close()
    await rm(directory, { recursive: true, force: true })
  }
})
