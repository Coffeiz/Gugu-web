import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createDesktopAgentSession } from '../../src/agent/sessions/desktop.js'
import { initializeSqlite, openSqliteRuntime } from '../../src/data/sqlite.js'
import { createDesktopLoopScope } from '../../src/runtime/desktop-loopscope.js'

it('独立采集 Worker 保留授权会话信息与终态，并注明超出输入预算的事件', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-loopscope-'))
  const snapshots: Array<{ title?: string; status?: string; output?: unknown; attributes?: Record<string, unknown>; spans?: unknown[] }> = []
  const collector = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk)
    if (request.url === '/api/collector/runs') snapshots.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
    response.writeHead(200).end()
  })
  try {
    collector.listen(0, '127.0.0.1')
    await once(collector, 'listening')
    const address = collector.address()
    if (!address || typeof address === 'string') throw new Error('采集测试地址无效')
    const database = join(directory, 'core.db')
    await initializeSqlite(database)
    const { runtime, ownerId } = await openSqliteRuntime(database)
    try {
      const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const trace = createDesktopLoopScope({
        LOOPSCOPE_ENABLED: '1', LOOPSCOPE_ENDPOINT: `http://127.0.0.1:${address.port}`,
      }, runtime.db, ownerId)
      if (!trace) throw new Error('采集 Worker 未启动')
      try {
        const identity = { ownerId, sessionId: String(session.id), runId: 'synthetic-run' }
        for (let round = 1; round <= 40; round++) {
          trace.observation.record({ identity, at: round, kind: 'provider', name: 'request', round,
            input: { messages: [{ role: 'user', content: `合成问题 ${round}` }] } })
        }
        trace.observation.record({ identity, at: 41, kind: 'tool', name: '超限事件', output: '中'.repeat(21 * 1024 * 1024) })
        trace.observation.record({ identity, at: 42, kind: 'run', name: 'finished', status: 'cancelled', output: '合成终止' })
      } finally { await trace.close() }
      const final = snapshots.at(-1)
      expect(final).toMatchObject({
        title: '合成会话', status: 'cancelled', output: { text: '合成终止' },
        attributes: { observation_queue_dropped: true },
        spans: expect.arrayContaining([expect.objectContaining({
          kind: 'llm', input: expect.objectContaining({ messages: [{ role: 'user', content: '合成问题 1' }] }),
        })]),
      })
      expect(final?.spans?.filter(span => (span as { kind?: string }).kind === 'llm')).toHaveLength(40)
      for (let round = 1; round <= 40; round++) {
        expect(final?.spans).toContainEqual(expect.objectContaining({
          kind: 'llm', input: expect.objectContaining({ messages: [{ role: 'user', content: `合成问题 ${round}` }] }),
        }))
      }
      expect(final?.spans).not.toContainEqual(expect.objectContaining({ name: '超限事件' }))
    } finally { await runtime.close() }
  } finally {
    await new Promise<void>(resolve => { collector.close(() => resolve()) })
    await rm(directory, { recursive: true, force: true })
  }
})
