import { expect, it } from 'vitest'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initializeSqlite, openSqliteRuntime } from '../../src/data/sqlite.js'
import { dataContext } from '../../src/contracts/index.js'
import type { DataServices } from '../../src/data/services.js'

it('联系人和项目维护序列保留原子回滚、CAS、归档及错误类别', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'gugu-service-parity-')),
    database = join(folder, 'node.db')
  const sequence = JSON.parse(
    readFileSync(new URL('../fixtures/service-sequence.json', import.meta.url), 'utf8'),
  )
  let runtime: Awaited<ReturnType<typeof openSqliteRuntime>> | undefined
  try {
    await initializeSqlite(database)
    runtime = await openSqliteRuntime(database)
    const context = dataContext(runtime.ownerId),
      actual = []
    async function command(data: DataServices, item: any): Promise<unknown> {
      switch (item.method) {
        case 'clients.create':
          return data.clients.create(item.fields)
        case 'clients.update':
          return data.clients.update(item.id, item.fields)
        case 'clients.delete':
          await data.clients.delete(item.id)
          return null
        case 'clients.list':
          return data.clients.list()
        case 'projects.create':
          return data.projects.create(item.fields)
        case 'projects.update':
          return data.projects.update(item.id, item.version, item.fields)
        case 'projects.list':
          return data.projects.list(item.archived ?? false)
        default:
          throw new Error('不支持的合成测试命令')
      }
    }
    for (const item of sequence) {
      try {
        const result = await runtime.runtime.transaction(context, async (data) => {
          if (item.batch) {
            const results = []
            for (const part of item.batch) results.push(await command(data, part))
            return results
          }
          return command(data, item)
        })
        actual.push({ result })
      } catch (error: any) {
        actual.push({ error: error.code ?? 'unexpected' })
      }
    }
    const contact = { id: 1, name: '合成联系人', email: 'test@example.invalid', phone: null }
    const updated = { ...contact, notes: '已更新' }
    const project = { id: 1, name: '合成计划', start_date: '2026-01-10', deadline: '2026-01-20' }
    const archived = { ...project, archived: true, version: 2 }
    expect(actual).toMatchObject([
      { result: { ...contact, notes: '原始内容' } },
      { result: updated },
      { error: 'invalid_request' },
      { error: 'invalid_request' },
      { result: [updated] },
      { error: 'not_found' },
      { error: 'invalid_request' },
      { result: { ...project, version: 1, archived: false } },
      { error: 'invalid_request' },
      { result: archived },
      { error: 'conflict' },
      { result: [] },
      { result: [archived] },
      { result: null },
      { error: 'not_found' },
      { result: [] },
    ])
  } finally {
    await runtime?.runtime.close()
    rmSync(folder, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 100,
    })
  }
})
