import { initialCheckpoint } from '../../fixtures/run-checkpoint.js'
import { flushBackgroundWaits, registerBackgroundWait } from '../../../src/agent/subagent/background-wait.js'
import { createAgentInbox } from '../../../src/agent/subagent/inbox.js'
import { desktopFileReferenceKey, readDesktopTurnReferences, resolveDesktopChatReferences } from '../../../src/agent/sessions/desktop-references.js'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'kysely'
import { expect, it, vi } from 'vitest'
import { initializeSqlite, openSqliteRuntime } from '../../../src/data/sqlite.js'
import { createDesktopAgentSession, readDesktopAgentMessages } from '../../../src/agent/sessions/desktop.js'
import { createSubagentDeliveryStore } from '../../../src/agent/subagent/delivery-store.js'
import { createSqliteAgentRunLeasePort, createSqliteAgentRunStore } from '../../../src/agent/run/sqlite-store.js'
import { createAgentRunCodec } from '../../../src/agent/run/codec.js'
import { createDesktopAgentEventReader } from '../../../src/runtime/desktop-agent-events.js'
import { createDesktopMemoryFiles } from '../../../src/agent/memory/desktop-files.js'
import { createSqliteRememberMemory } from '../../../src/agent/memory/sqlite.js'
import { compactDesktopConversation } from '../../../src/runtime/desktop-manual-compaction.js'
import { applyRememberEdit } from '../../../src/agent/memory/remember.js'
import { settleExclusiveSqliteAgentRuns, settleStoppedSqliteAgentRun } from '../../../src/agent/run/sqlite-recovery.js'
import { loadSqliteAgentRunSecret } from '../../../src/agent/run/sqlite-secret.js'
import { createSqliteAgentPersistence, createSqliteAgentRuntime } from '../../../src/agent/run/sqlite-runtime.js'
import { admitSqliteBackgroundWake, createSqliteAgentAdmission } from '../../../src/agent/run/sqlite-admission.js'
import { createSqliteAgentRunCoordination } from '../../../src/agent/run/sqlite-coordination.js'
import { applySqliteAgentSnapshot, createSqliteAgentSessionSource } from '../../../src/agent/context/sqlite-source.js'
import { savePreparedContext } from '../../../src/agent/context/history/attachment-refs.js'
import { prepareContext } from '../../../src/agent/context/assemble.js'
import { selectSessionHistory, restoreHistoryForRequest } from '../../../src/agent/context/history/ordering.js'
import { formatAgentHistoryMessageTime } from '../../../src/agent/context/history/time.js'
import { contentText } from '../../../src/agent/context/compaction.js'
import { MessageArea, stableJson } from '../../../src/agent/context/history/canonical-history.js'
import { createConversationRagSource } from '../../../src/agent/rag/conversation-index-source.js'
import { createSqlRagRebuildWorker } from '../../../src/agent/rag/rebuild-worker.js'
import { writeSqliteAgentHistory } from '../../../src/agent/run/sqlite-history.js'
import { contextAccessScopeHash, createCanonicalSourceLoader } from '../../../src/agent/context/prepare.js'
import { ProviderStreamSanitizer, stripThinking } from '../../../src/agent/providers/index.js'
import type { CanonicalRunContext, CurrentUser, RunCheckpoint, RunEvent } from '../../../src/agent/models.js'

it('桌面快照重启后可恢复，未变上下文复用密文且提交失败不会推进版本', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-checkpoint-context-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const original = await openSqliteRuntime(path)
    const context = { history: '合成长上下文'.repeat(32_768) }
    const secret = '合成密钥'
    let legacy: RunCheckpoint<typeof context>
    try {
      const { db } = original.runtime
      const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, original.ownerId, '合成会话'))
      const identity = { ownerId: original.ownerId, sessionId: String(session.id), runId: 'legacy-context' }
      legacy = { identity, version: 0, sequence: 0, status: 'running', phase: 'provider', context } as RunCheckpoint<typeof context>
      const { nonce, payload } = createAgentRunCodec(secret).encryptCheckpoint(legacy)
      await db.transaction().execute(async tx => {
        await sql`INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,version,sequence,status,phase,nonce,payload)
          VALUES(${original.ownerId.replaceAll('-', '')},${session.id},${identity.runId},0,0,'running','provider',${nonce},${payload})`.execute(tx)
      })
    } finally { await original.runtime.close() }

    const { runtime } = await openSqliteRuntime(path)
    try {
      const { db } = runtime
      const store = createSqliteAgentRunStore<typeof context>(db, secret, {
        async writeHistory() { throw new Error('合成历史提交失败') },
      })
      expect(await store.read(legacy.identity)).toEqual(legacy)
      const leases = createSqliteAgentRunLeasePort(db)
      const lease = (await leases.acquire(legacy.identity))!
      try {
        const base = { identity: legacy.identity, lease, events: [], history: null, interactionReceipt: null }
        await store.commit({ ...base, expectedVersion: 0, checkpoint: { ...legacy, version: 1 } })
        await store.commit({ ...base, expectedVersion: 1, checkpoint: { ...legacy, version: 2 }, reuseCheckpointContext: true })
        const readStorage = async () => (await sql<{ version: number; shell: number }>`
          SELECT x.version,LENGTH(c.payload) AS shell FROM agent_run_checkpoints c
          JOIN desktop_agent_checkpoint_context x USING(user_id,session_id,run_id)`.execute(db)).rows[0]
        const reused = await readStorage()
        expect(reused?.version).toBe(1)
        expect(reused!.shell).toBeLessThan(1024)
        const replacement = { history: '合成新上下文' }
        const checkpoint = { ...legacy, version: 3, sequence: 1, context: replacement }
        const event: RunEvent = { identity: legacy.identity, id: '新正文', sequence: 1, round: 2, type: 'round_start', payload: {} }
        await expect(store.commit({ ...base, expectedVersion: 2, checkpoint, events: [event],
          history: { outcome: 'success', context: replacement, text: '' } })).rejects.toThrow('合成历史提交失败')
        expect(await store.read(legacy.identity)).toEqual({ ...legacy, version: 2 })
        expect(await store.readEventsAfter(legacy.identity, 0)).toEqual([])
        await store.commit({ ...base, expectedVersion: 2, checkpoint, events: [event] })
        const reopened = createSqliteAgentRunStore<typeof context>(db, secret, { async writeHistory() {} })
        expect(await reopened.read(legacy.identity)).toEqual(checkpoint)
        expect(await reopened.readEventsAfter(legacy.identity, 0)).toEqual([event])
        expect(await readStorage()).toMatchObject({ version: 3 })
        await reopened.commit({ ...base, expectedVersion: 3, checkpoint: { ...checkpoint, version: 4, context: null } })
        expect(await readStorage()).toBeUndefined()
        expect(await store.read(legacy.identity)).toMatchObject({ version: 4, context: null })
      } finally { await leases.release(legacy.identity, lease) }
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('已确认的正文增量仍可从中间游标冷启动补读，桌面与 IM 获得原展示正文', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-text-delta-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const { db } = runtime
      const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const { identity } = await createSqliteAgentAdmission(db).prepare(ownerId, {
        session_id: session.id, message: '合成消息',
      })
      const secret = await loadSqliteAgentRunSecret(db, path)
      const store = createSqliteAgentRunStore(db, secret, { async writeHistory() {} })
      const leases = createSqliteAgentRunLeasePort(db)
      const lease = (await leases.acquire(identity))!
      try {
        const checkpoint = { identity, version: 0, sequence: 0, status: 'running', phase: 'provider',
          context: null } as RunCheckpoint<unknown>
        await store.create(checkpoint, lease, [])
        const chunks = ['甲🙂'.repeat(500), '乙🙂'.repeat(500), '丙🙂'.repeat(500)]
        const events: RunEvent[] = []
        let text = ''
        for (const chunk of chunks) {
          const offset = text.length
          text += chunk
          const sequence = events.length + 1
          const event: RunEvent = { identity, id: `event-${sequence}`, sequence, round: 1, type: 'token',
            payload: { text: chunk, display: { eventId: '回复', kind: 'assistant', text } } }
          await store.commit({ identity, lease, expectedVersion: sequence - 1, events: [event],
            displayTextOffset: offset, checkpoint: { ...checkpoint, version: sequence, sequence },
            history: null, interactionReceipt: null })
          events.push(event)
        }
        const sizes = (await sql<{ bytes: number }>`SELECT LENGTH(payload) AS bytes FROM agent_run_events ORDER BY sequence`.execute(db)).rows
        expect(sizes.at(-1)!.bytes - sizes[0]!.bytes).toBeLessThan(100)
        await store.acknowledgeEvents(identity, events.slice(0, 2).map(event => event.id))
        const reopen = () => createSqliteAgentRunStore(db, secret, { async writeHistory() {} })
        expect(await reopen().pendingEvents(identity)).toEqual(events.slice(2))
        expect(await reopen().readEventsAfter(identity, 1)).toEqual(events.slice(1))
        const read = createDesktopAgentEventReader(db, path, ownerId)
        const page = await read(session.id, identity.runId, 2, false, true, true)
        expect(page.cursor).toBe(3)
        expect(page.events).toEqual([
          { type: 'display_event', item: { eventId: '回复', kind: 'assistant', text } },
          { type: 'im_stream', runEvent: { ...events[2]!, payload: { text: chunks[2] } } },
        ])
        const tool: RunEvent = { identity, id: 'event-4', sequence: 4, round: 1, type: 'tool_done', payload: {
          name: 'agent_wait', status: 'success', toolCallId: 'delegate-call', result: { agentId: 'builtin:searcher', finalMessage: '内部结果' },
          display: { kind: 'tool', eventId: 'delegate-display', toolCallId: 'delegate-call', toolName: 'agent_wait',
            toolStatus: 'success', toolDurationMs: 6000, toolInput: '内部参数', toolResult: '内部结果' },
        } }
        await store.commit({ identity, lease, expectedVersion: 3, events: [tool],
          checkpoint: { ...checkpoint, version: 4, sequence: 4 }, history: null, interactionReceipt: null })
        const imPage = await read(session.id, identity.runId, 3, false, true, true, false, true)
        expect(imPage.cursor).toBe(4)
        expect(imPage.events).toContainEqual({ type: 'im_stream', runEvent: { ...tool,
          payload: { name: 'agent_wait', status: 'success', toolCallId: 'delegate-call', toolDurationMs: 6000,
            display: { subagentTarget: 'Searcher' } } } })
        expect(imPage.events).toContainEqual({ type: 'display_event', item: {
          kind: 'tool', eventId: 'delegate-display', toolCallId: 'delegate-call', toolName: 'agent_wait',
          toolStatus: 'success', toolDurationMs: 6000, subagentTarget: 'Searcher',
        } })
        expect(JSON.stringify(imPage.events)).not.toMatch(/内部参数|内部结果/)
        const appPage = await read(session.id, identity.runId, 3)
        expect(appPage.events).toContainEqual({ type: 'display_event', item: tool.payload.display })
      } finally { await leases.release(identity, lease) }
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('桌面事件订阅按提交的游标补读，无需解码运行中的恢复快照', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-event-state-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const { db } = runtime
      const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const { identity } = await createSqliteAgentAdmission(db).prepare(ownerId, {
        session_id: session.id, message: '合成消息',
      })
      const secret = await loadSqliteAgentRunSecret(db, path)
      const store = createSqliteAgentRunStore(db, secret, { async writeHistory() {} })
      const leases = createSqliteAgentRunLeasePort(db)
      const lease = (await leases.acquire(identity))!
      try {
        const event: RunEvent = { identity, id: 'round-30', sequence: 1, round: 30, type: 'round_start', payload: {} }
        const initial = { identity, version: 0, sequence: 1, status: 'running', phase: 'provider', context: null } as RunCheckpoint<unknown>
        await store.create(initial, lease, [event])
        // 恢复快照损坏时，独立提交并校验的展示事件仍应可读。
        await sql`UPDATE agent_run_checkpoints SET payload=X'00' WHERE run_id=${identity.runId}`.execute(db)
        await expect(store.read(identity)).rejects.toThrow()
        const read = createDesktopAgentEventReader(db, path, ownerId)
        expect(await read(session.id, identity.runId, 0, true)).toMatchObject({
          status: 'running', cursor: 1, events: [], hasMore: false,
        })
        expect(await read(session.id, identity.runId, 0)).toMatchObject({
          status: 'running', cursor: 1, hasMore: false, events: [{ type: 'round_start', round_id: `${identity.runId}:30` }],
        })
        await store.commit({ identity, lease, expectedVersion: 0, events: [], history: null, interactionReceipt: null,
          agentInboxWaiting: true, checkpoint: { ...initial, version: 1, status: 'waiting', agentInboxWaiting: true } })
        expect(await read(session.id, identity.runId, 1, true)).toMatchObject({ status: 'running', cursor: 1 })
        expect(await read(session.id, identity.runId, 1, true, false, false, true))
          .toMatchObject({ status: 'waiting_agent', cursor: 1 })
      } finally { await leases.release(identity, lease) }
      const next = await createSqliteAgentAdmission(db).prepare(ownerId, { session_id: session.id, message: '后台等待期间的新消息' })
      expect(next.identity.runId).not.toBe(identity.runId)
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('SQLite 自动回滚后保留原始错误，并允许下一次运行写入', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-rollback-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime } = await openSqliteRuntime(path)
    try {
      const { db } = runtime
      await sql`CREATE TEMP TABLE rollback_probe (id INTEGER PRIMARY KEY)`.execute(db)
      await expect(db.transaction().execute(async tx => {
        await sql`INSERT INTO rollback_probe VALUES (1)`.execute(tx)
        await sql`INSERT OR ROLLBACK INTO rollback_probe VALUES (1)`.execute(tx)
      })).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_PRIMARYKEY' })
      await db.transaction().execute(tx => sql`INSERT INTO rollback_probe VALUES (1)`.execute(tx))
    } finally {
      await runtime.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

it('SQLite 续期遇到一次写争用后仍能维持原运行的租约', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-lease-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const identity = { ownerId, sessionId: String(session.id), runId: 'lease-renewal' }
      let busy = false
      const db = runtime.db.withPlugin({
        transformQuery({ node }) {
          if (busy && node.kind === 'RawNode') {
            busy = false
            throw Object.assign(new Error('合成 SQLite 写争用'), { code: 'SQLITE_BUSY' })
          }
          return node
        },
        async transformResult({ result }) { return result },
      })
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
      const leases = createSqliteAgentRunLeasePort(db, { ttlMs: 300, renewIntervalMs: 100 })
      const lease = (await leases.acquire(identity))!
      try {
        busy = true
        await vi.advanceTimersByTimeAsync(325)
        expect(busy).toBe(false)
        await leases.assert(identity, lease)
      } finally {
        await leases.release(identity, lease)
        vi.useRealTimers()
      }
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('本机续租回调延迟后可保存结果，已接管或撤销的租约仍被拒绝', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-lease-delay-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const { db } = runtime
      const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const identity = { ownerId, sessionId: String(session.id), runId: 'delayed-renewal' }
      let now = 1_000
      const clock = { now: () => now }
      const leases = createSqliteAgentRunLeasePort(db, { ...clock, ttlMs: 30_000 })
      const contender = createSqliteAgentRunLeasePort(db, { ...clock, ttlMs: 30_000 })
      const store = createSqliteAgentRunStore(db, '合成密钥', { ...clock, writeHistory: async () => {} })
      const initial = { identity, version: 0, sequence: 0, status: 'running', phase: 'tools', context: null } as RunCheckpoint<unknown>
      const first = (await leases.acquire(identity))!
      try {
        await store.create(initial, first, [])
        // 模拟时钟已经超过租约，但同进程续租回调尚未执行。
        now += 30_001
        const change = { identity, expectedVersion: 0, checkpoint: { ...initial, version: 1 }, events: [], interactionReceipt: null, history: null }
        await expect(store.commit({ ...change, lease: first })).rejects.toMatchObject({ code: 'lease_lost' })
        await leases.assert(identity, first)
        await store.commit({ ...change, lease: first })
        expect((await store.read(identity))?.version).toBe(1)
        expect(await contender.acquire(identity)).toBeNull()

        now += 30_001
        const next = (await contender.acquire(identity))!
        try {
          expect(next.fence).toBe(first.fence + 1)
          await expect(leases.assert(identity, first)).rejects.toMatchObject({ code: 'lease_lost' })
          await sql`UPDATE agent_run_leases SET expires_at_ms=0 WHERE token=${next.token}`.execute(db)
          await expect(contender.assert(identity, next)).rejects.toMatchObject({ code: 'lease_lost' })
        } finally {
          await contender.release(identity, next)
        }
      } finally {
        await leases.release(identity, first)
      }
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('SQLite Agent Run 加密重读，阻止跨用户、过期租约与重复确认，失败时回滚事件和历史', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-run-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const identity = { ownerId, sessionId: String(session.id), runId: 'test-run' }
      const stranger = { ...identity, ownerId: randomUUID() }
      let now = 1000
      const clock = { now: () => now }
      const leases = createSqliteAgentRunLeasePort(runtime.db, { ...clock, ttlMs: 100_000 })
      const writeHistory = async () => { throw new Error('合成历史写入失败') }
      const store = createSqliteAgentRunStore(runtime.db, '合成密钥', { ...clock, writeHistory })
      const deliveries = createSubagentDeliveryStore(runtime.db, '合成密钥', undefined, 'sqlite')
      const child = await deliveries.admit(identity, '合成派单', '合成任务输入', { input: { task: '合成任务输入' }, modelIdentity: '合成模型' })
      await deliveries.complete(identity, child.runId, { status: 'completed', finalMessage: '合成子任务结论' })
      const checkpoint = {
        identity, version: 0, sequence: 1, status: 'running', phase: 'prepare', context: null, text: '合成受限正文',
      } as RunCheckpoint<unknown>
      const started: RunEvent = { identity, id: 'e1', sequence: 1, round: 1, type: 'run_started', payload: {} }
      expect(await leases.acquire(stranger)).toBeNull()
      const first = (await leases.acquire(identity))!
      expect(first.fence).toBe(1)
      expect(await leases.acquire({ ...identity, runId: 'another' })).toBeNull()
      await store.create(checkpoint, first, [started])
      expect(await store.read(stranger)).toBeNull()
      expect(await store.read(identity)).toEqual(checkpoint)
      const row = await sql<{ payload: Buffer }>`SELECT payload FROM agent_run_checkpoints`.execute(runtime.db)
      expect(row.rows[0]!.payload.includes(Buffer.from(checkpoint.text))).toBe(false)

      now += 100_001
      const next = (await leases.acquire(identity))!
      expect(next.fence).toBe(2)
      const change = { identity, expectedVersion: 0, checkpoint: { ...checkpoint, version: 1 }, events: [], interactionReceipt: 'receipt-1', history: null }
      try {
        await expect(store.commit({ ...change, lease: first })).rejects.toMatchObject({ code: 'lease_lost' })
        await leases.release(identity, first)
        await leases.assert(identity, next)
        const token: RunEvent = { identity, id: 'e2', sequence: 2, round: 1, type: 'token', payload: { text: '合成增量' } }
        await expect(store.commit({
          ...change, lease: next, checkpoint: { ...change.checkpoint, sequence: 2 }, events: [token], subagentFinalIds: [child.childId],
          history: { outcome: 'success', text: '', context: {} },
        })).rejects.toThrow('合成历史写入失败')
        expect((await store.read(identity))?.version).toBe(0)
        expect(await store.readEventsAfter(identity, 1)).toEqual([])
        expect(await store.readSubagentFinals!(identity)).toMatchObject([{ childId: child.childId, finalMessage: '合成子任务结论' }])
        await store.commit({ ...change, lease: next, subagentFinalIds: [child.childId] })
        expect(await store.readSubagentFinals!(identity)).toEqual([])
        expect((await deliveries.read(identity, child.childId))?.consumed).toBe(true)
        await expect(store.commit({ ...change, checkpoint: { ...checkpoint, version: 2 }, expectedVersion: 1, lease: next }))
          .rejects.toMatchObject({ code: 'conflict' })
        await store.acknowledgeEvents(identity, ['e1'])
        expect(await store.pendingEvents(identity)).toEqual([])
      } finally {
        await leases.release(identity, first)
        await leases.release(identity, next)
      }
    } finally { await runtime.close() }

    const reopened = await openSqliteRuntime(path)
    try {
      const identity = { ownerId: reopened.ownerId, sessionId: '1', runId: 'test-run' }
      const store = createSqliteAgentRunStore(reopened.runtime.db, '合成密钥', { writeHistory: async () => {} })
      expect((await store.read(identity))?.version).toBe(1)
      expect(await store.readEventsAfter(identity, 0)).toMatchObject([{ id: 'e1', sequence: 1 }])
      expect(await store.readEventsAfter(identity, 1)).toEqual([])
    } finally { await reopened.runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('桌面事件订阅补读已提交事件，取消和启动失败可重启恢复', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-run-control-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const identity = { ownerId, sessionId: '1', runId: 'control-test' }
    try {
      await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const store = createSqliteAgentRunStore(runtime.db, '合成密钥', { writeHistory: async () => {} })
      const controls = createSqliteAgentRunCoordination(runtime.db, store)
      const leases = createSqliteAgentRunLeasePort(runtime.db)
      const lease = (await leases.acquire(identity))!
      const checkpoint = {
        identity, version: 0, sequence: 1, status: 'running', phase: 'prepare', context: null,
      } as RunCheckpoint<unknown>
      try {
        const first: RunEvent = { identity, id: 'started', sequence: 1, round: 0, type: 'run_started', payload: {} }
        const last: RunEvent = { identity, id: 'done', sequence: 2, round: 0, type: 'final', payload: {} }
        await store.create(checkpoint, lease, [first])
        const stream = (await controls.events.open(identity, 1))[Symbol.asyncIterator]()
        try {
          const pending = stream.next()
          await store.commit({
            identity, expectedVersion: 0, lease, events: [last], interactionReceipt: null, history: null,
            checkpoint: { ...checkpoint, version: 1, sequence: 2, status: 'completed' },
          })
          await controls.events.notify(identity)
          expect(await pending).toEqual({ done: false, value: last })
          expect((await stream.next()).done).toBe(true)
        } finally { await stream.return?.() }
      } finally { await leases.release(identity, lease) }

      const cancelIdentity = { ...identity, runId: 'cancelled-before-start' }
      const unrelated = { ...identity, runId: 'other-run' }
      const received: string[] = []
      const stop = await controls.cancellation.subscribe(cancelIdentity, () => received.push('取消'))
      const stopOther = await controls.cancellation.subscribe(unrelated, () => received.push('其他运行'))
      await controls.cancellation.request(cancelIdentity)
      expect(received).toEqual([])
      await controls.cancellation.notify(cancelIdentity)
      expect(received).toEqual(['取消'])
      stop()
      stopOther()
      await controls.cancellation.notify(cancelIdentity)
      expect(received).toEqual(['取消'])
      await controls.failStart(cancelIdentity)
      expect(await leases.acquire(cancelIdentity)).toBeNull()
    } finally { await runtime.close() }

    const reopened = await openSqliteRuntime(path)
    try {
      const store = createSqliteAgentRunStore(reopened.runtime.db, '合成密钥', { writeHistory: async () => {} })
      const controls = createSqliteAgentRunCoordination(reopened.runtime.db, store)
      const cancelIdentity = { ...identity, runId: 'cancelled-before-start' }
      expect(await controls.cancellation.isRequested(cancelIdentity)).toBe(true)
      expect(await controls.cancellation.isRequested({ ...cancelIdentity, ownerId: randomUUID() })).toBe(false)
      expect(await controls.cancellation.isRequested(identity)).toBe(false)
      const replay = []
      for await (const event of await controls.events.open(cancelIdentity)) replay.push(event)
      expect(replay).toMatchObject([{ type: 'final', payload: { status: 'failed' } }])
    } finally { await reopened.runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('桌面追问沿用本会话前一条图片引用的槽位，其他会话和 owner 无法读取', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-references-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const db = runtime.db
      const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const other = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '另一合成会话'))
      const admission = createSqliteAgentAdmission(db)
      const photo = { type: 'file', id: 'drop-synthetic-photo', label: '合成.png' }
      const references = [{ type: 'file', id: 'drop-synthetic-text', label: '合成.txt' }, photo]
      const first = await admission.prepare(ownerId, { session_id: session.id, message: '看图片', references })
      expect(await readDesktopTurnReferences(db, first.identity)).toEqual({ references, inherited: false })
      const store = createSqliteAgentRunStore(db, '合成密钥', { writeHistory: writeSqliteAgentHistory })
      await createSqliteAgentRunCoordination(db, store).failStart(first.identity)
      const followUp = await admission.prepare(ownerId, { session_id: session.id, message: '再试试' })
      const picked = await readDesktopTurnReferences(db, followUp.identity)
      expect(picked).toEqual({ references: [null, photo], inherited: true })
      const prompt = await resolveDesktopChatReferences(db, ownerId, picked.references, '再试试',
        async () => ({ name: photo.label, path: '/Users/synthetic/Desktop/合成.png', text: null }), picked.inherited)
      expect(prompt).toContain('最近明确引用的图片')
      expect(prompt).toContain('/Users/synthetic/Desktop/合成.png')
      expect(prompt).toContain(`[ID]"${desktopFileReferenceKey(photo.id)}"`)
      expect(prompt).not.toContain('/references/1')
      const outside = await admission.prepare(ownerId, { session_id: other.id, message: '再试试' })
      for (const identity of [outside.identity, { ...followUp.identity, ownerId: randomUUID() }])
        expect(await readDesktopTurnReferences(db, identity)).toEqual({ references: [], inherited: false })
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('SQLite 准入回执随失败事务回滚，重开后复用消息和 Run', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-chat-receipt-'))
  const path = join(directory, 'core.db')
  let opened: Awaited<ReturnType<typeof openSqliteRuntime>> | undefined
  try {
    await initializeSqlite(path)
    opened = await openSqliteRuntime(path)
    const { runtime, ownerId } = opened
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '测试'))
    const input = { session_id: session.id, client_message_id: 'receipt-1', message: '测试' }
    const failing = createSqliteAgentAdmission(runtime.db, { async bindRun() { throw new Error('合成绑定失败') } })
    await expect(failing.prepare(ownerId, input)).rejects.toThrow('合成绑定失败')
    expect((await sql`SELECT client_id FROM agent_chat_receipts`.execute(runtime.db)).rows).toEqual([])
    expect((await sql`SELECT run_id FROM agent_run_admissions`.execute(runtime.db)).rows).toEqual([])
    const admitted = await createSqliteAgentAdmission(runtime.db).prepare(ownerId, input)
    await runtime.close()
    opened = await openSqliteRuntime(path)
    const restarted = createSqliteAgentAdmission(opened.runtime.db)
    await expect(restarted.prepare(ownerId, input)).resolves.toMatchObject({
      identity: admitted.identity, userMessageId: admitted.userMessageId, replay: true,
    })
    await expect(restarted.prepare(ownerId, { ...input, message: '改写' })).rejects.toMatchObject({ code: 'conflict' })
    await expect(restarted.prepare(randomUUID(), input)).rejects.toMatchObject({ code: 'not_found' })
    const { rows } = await sql<{ n: number }>`SELECT count(*) AS n FROM agent_run_admissions`.execute(opened.runtime.db)
    expect(rows[0]?.n).toBe(1)
  } finally {
    await opened?.runtime.close()
    await rm(directory, { recursive: true, force: true })
  }
})

it('共享聊天服务通过 SQLite 原子登记，重复发送只重放同一运行', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-agent-admission-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const failing = createSqliteAgentAdmission(runtime.db, { bindRun: async () => { throw new Error('合成绑定失败') } })
      const input = { session_id: session.id, message: '合成问题', client_message_id: 'synthetic-message' }
      await expect(failing.prepare(ownerId, input)).rejects.toThrow('合成绑定失败')
      const admission = createSqliteAgentAdmission(runtime.db)
      expect(await admission.active(ownerId, session.id)).toEqual({ identity: null, executionState: 'idle' })
      expect((await sql`SELECT id FROM conversation_messages WHERE session_id=${session.id}`.execute(runtime.db)).rows).toEqual([])
      expect((await sql`SELECT client_id FROM agent_chat_receipts WHERE session_id=${session.id}`.execute(runtime.db)).rows).toEqual([])
      await expect(admission.prepare(randomUUID(), input)).rejects.toMatchObject({ code: 'not_found' })

      await sql`UPDATE conversation_sessions SET session_context=${JSON.stringify({
        goal_text: '合成目标', goal_mode: true, goal_status: 'active',
      })} WHERE id=${session.id}`.execute(runtime.db)
      const source = createSqliteAgentSessionSource(runtime.db)
      const committed = [] as Array<Promise<Awaited<ReturnType<typeof readDesktopAgentMessages>>>>
      const { store, leases, createChat } = createSqliteAgentPersistence<CanonicalRunContext>({
        db: runtime.db,
        secret: '合成密钥',
        admission: { onCommitted: identity => {
          committed.push(readDesktopAgentMessages(runtime.db, identity.ownerId, Number(identity.sessionId)))
        } },
        history: { writeHistory: writeSqliteAgentHistory, applyPreparedContext: applySqliteAgentSnapshot },
        projection: { interaction: async () => { throw new Error('测试不触发交互') } },
      })
      let starts = 0
      let originalUser: CurrentUser | undefined
      const service = createChat({
        async *start(identity) {
          expect(await Promise.all(committed)).toEqual([[expect.objectContaining({ role: 'user', text: input.message })]])
          starts++
          const { currentUser } = await source.currentTurn(identity)
          expect(currentUser?.rawText).toBe(input.message)
          originalUser = currentUser
          await expect(source.currentTurn({ ...identity, ownerId: randomUUID() })).rejects.toThrow('运行消息锚点不存在')
          const snapshot = (await source.readSnapshot(identity))!
          const history = await source.historyReader.read(identity)
          expect(history.rows.map(row => row.id)).toEqual([currentUser!.persistedMessageId])
          await expect(source.historyReader.read({ ...identity, ownerId: randomUUID() })).rejects.toThrow('Agent 会话不存在')
          const area = new MessageArea({ digest: value => createHash('sha256').update(stableJson(value)).digest('hex'), nextId: randomUUID })
          area.append({ role: 'user', content: '合成召回' }, { source: 'rag', persistencePolicy: 'commit_on_success' })
          area.append(currentUser!.message, {
            source: 'user', persistencePolicy: 'already_persisted', persistedMessageId: currentUser!.persistedMessageId,
          })
          area.append({ role: 'assistant', content: '合成工具轮次' }, { source: 'tool_round', persistencePolicy: 'commit_on_success' })
          const prepared = await prepareContext({ ...identity, history: [], fixedPrefix: [], currentUser: currentUser! }, {
            digest: value => createHash('sha256').update(stableJson(value)).digest('hex'), nextId: randomUUID,
            buildRag: async () => ({ tail: [] }), formatMessageTime: formatAgentHistoryMessageTime,
          })
          const context: CanonicalRunContext = {
            identity, modelIdentity: 'synthetic', accessScopeHash: 'synthetic', capabilities: null,
            replyContext: { userRequest: input.message, locale: 'zh-CN', decisionGuardEnabled: false }, contextWindow: 8000,
            continuationRef: null, pendingRound: null, failedCompactionInput: null, currentProviderInput: null, providerCacheAnchor: null, compactions: [],
            prepared: await savePreparedContext({ ...prepared, area }, identity, { dehydrate: async entry => entry.message, hydrate: async entry => entry.message }), historyBaseline: history.baselineIdentity,
            sourceEffects: { sessionSnapshot: {
              expectedEpoch: snapshot.contextEpoch, expectedSnapshotHash: snapshot.snapshotHash, phase: 'rebuild',
              state: { ...snapshot, contextEpoch: snapshot.contextEpoch + 1, snapshotHash: 'synthetic-snapshot', context: { ...snapshot.context, timezone: 'UTC' } },
            } },
          }
          const lease = (await leases.acquire(identity))!
          const started: RunEvent = { identity, id: 'started', sequence: 1, round: 0, type: 'run_started', payload: {} }
          const done: RunEvent = { identity, id: 'done', sequence: 2, round: 0, type: 'final', payload: { status: 'completed' } }
          const checkpoint = { identity, version: 0, sequence: 1, status: 'running', phase: 'prepare', context: null } as RunCheckpoint<CanonicalRunContext>
          try {
            await store.create(checkpoint, lease, [started])
            yield started
            const stale = { ...context, sourceEffects: { sessionSnapshot: {
              ...context.sourceEffects!.sessionSnapshot, expectedEpoch: snapshot.contextEpoch + 10,
            } } } as CanonicalRunContext
            await expect(store.commit({
              identity, expectedVersion: 0, checkpoint: { ...checkpoint, version: 1, context: stale },
              lease, events: [], history: null, interactionReceipt: null,
            })).rejects.toThrow('会话快照已变化')
            expect(await source.readSnapshot(identity)).toEqual(snapshot)
            await sql`UPDATE conversation_sessions SET session_context=${JSON.stringify({ goal_mode: false })}
              WHERE id=${session.id}`.execute(runtime.db)
            await store.commit({
              identity, expectedVersion: 0, checkpoint: { ...checkpoint, version: 1, sequence: 2, status: 'completed', context, files: [], displayTimeline: [] },
              lease, events: [done], history: { outcome: 'success', context, text: '合成回复' }, interactionReceipt: null,
            })
            const saved = await source.readSnapshot(identity)
            expect(saved).toMatchObject({ snapshotHash: 'synthetic-snapshot', context: { timezone: 'UTC', goal_mode: false } })
            expect(saved?.context).not.toHaveProperty('goal_text')
            expect(saved?.context).not.toHaveProperty('goal_status')
            yield done
            return (await store.read(identity))!
          } finally { await leases.release(identity, lease) }
        },
        async cancel() { return false },
      })
      const first = await collect(await service.start(ownerId, input, undefined))
      const second = await collect(await service.start(ownerId, input, undefined))
      expect(first.map(event => event.type)).toEqual(['session_id', 'done'])
      expect(second).toEqual(first)
      expect(starts).toBe(1)
      expect(await admission.active(ownerId, session.id)).toEqual({ identity: null, executionState: 'idle' })
      const runId = String(first[0]?.run_id)
      const resumed = await service.resume(ownerId, session.id, undefined, runId)
      expect(resumed && await collect(resumed)).toEqual(first.slice(1))
      expect(await service.resume(randomUUID(), session.id, undefined, runId)).toBeNull()
      const rows = await sql<{ content: string; history_anchor_seq: number | null }>`
        SELECT content,history_anchor_seq FROM conversation_messages WHERE session_id=${session.id} ORDER BY conversation_seq`.execute(runtime.db)
      expect(rows.rows).toEqual([
        { content: '合成问题', history_anchor_seq: null },
        { content: '合成召回', history_anchor_seq: 1 },
        { content: '合成工具轮次', history_anchor_seq: null },
        { content: '合成回复', history_anchor_seq: null },
      ])
      const historyIdentity = { ownerId, sessionId: String(session.id) }
      expect(originalUser?.messageTimestamp).toBeTruthy()
      const currentUser = { ...originalUser, message: { role: 'user' as const, content: input.message } }
      const prepared = await prepareContext({ ...historyIdentity, history: [], fixedPrefix: [], currentUser, userTimezone: 'UTC' }, {
        digest: value => createHash('sha256').update(stableJson(value)).digest('hex'), nextId: randomUUID,
        buildRag: async () => ({ tail: [] }), formatMessageTime: formatAgentHistoryMessageTime,
      })
      const originalUserPrompt = contentText(prepared.area.messages[0]!.content)
      expect(originalUserPrompt).toMatch(/^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}\]:/)
      const persisted = await source.historyReader.read(historyIdentity)
      const ordered = selectSessionHistory(historyIdentity, persisted.rows, persisted.baselineSeq).rows
      expect(ordered.slice(0, 2).map(row => row.content)).toEqual(['合成召回', '合成问题'])
      const restored = restoreHistoryForRequest(ordered[1]!, {
        userTimezone: 'UTC', formatMessageTime: formatAgentHistoryMessageTime,
      })
      expect(contentText(restored!.content)).toBe(originalUserPrompt)
      expect(await readDesktopAgentMessages(runtime.db, ownerId, session.id)).toMatchObject([
        { role: 'user', text: '合成问题', runId },
        { role: 'assistant', text: '合成回复', runId },
      ])
      const rebuildConversation = createSqlRagRebuildWorker(runtime.db, 'sqlite', {
        conversation: createConversationRagSource(runtime.db, 'sqlite'),
      })
      expect(await rebuildConversation()).toBe('ready')
      const indexed = await sql<{ content: string }>`SELECT content FROM knowledge_index_entries
        WHERE source_type='conversation' AND deleted_at IS NULL`.execute(runtime.db)
      expect(indexed.rows).toEqual(expect.arrayContaining([
        { content: expect.stringContaining('合成问题') }, { content: expect.stringContaining('合成回复') },
      ]))
      await expect(admission.prepare(ownerId, { ...input, message: '标识相同但正文不同' }))
        .rejects.toMatchObject({ code: 'conflict' })
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

async function collect<T>(source: AsyncIterable<T>): Promise<T[]> {
  const result: T[] = []
  for await (const value of source) result.push(value)
  return result
}

it('SQLite 共享 Agent 实际执行模型请求，下一轮读取已落库的上下文', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-agent-runtime-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const digest = (value: unknown) => createHash('sha256').update(stableJson(value)).digest('hex')
      const selection = { modelIdentity: 'synthetic', contextWindow: 256_000, locale: 'zh-CN', groupChat: false,
        workspaceBinding: null, contextPolicy: { loadOwnerContext: false, memoryEnabled: false } }
      const source = createCanonicalSourceLoader({
        ...createSqliteAgentSessionSource(runtime.db),
        digest, nextId: randomUUID, now: Date.now,
        select: async () => selection,
        currentRevision: async () => 0,
        data: { loadTimezone: async () => 'UTC', loadProjects: async () => [], loadEvents: async () => [], loadNotes: async () => [],
          loadFilesOverview: async () => ({}), loadStylePreferences: async () => ({}), loadImChannels: async () => ({}),
          loadMemory: async () => ({}), loadImMemory: async () => ({}), loadKnowledge: async () => [] },
        builder: {
          buildSnapshot: () => ({ systemPrompt: '合成系统', snapshotContext: '', sessionInfo: {}, userTimezone: 'UTC' }),
          buildRequest: () => ({ systemPrompt: '合成系统', systemInMessages: false, fixedPrefix: [] }),
        },
      })
      const requests: string[] = []
      const [secret, concurrent] = await Promise.all([
        loadSqliteAgentRunSecret(runtime.db, path), loadSqliteAgentRunSecret(runtime.db, path),
      ])
      expect(concurrent).toBe(secret)
      const keyPath = path + '.agent-run-key'
      if (process.platform !== 'win32') expect((await stat(keyPath)).mode & 0o777).toBe(0o600)
      const agent = createSqliteAgentRuntime({
        db: runtime.db, secret, admission: {},
        projection: { async interaction() { throw new Error('测试不触发交互') } },
        context: {
          digest, nextId: randomUUID,
          async load(identity, signal) {
            const loaded = await source.load(identity, signal)
            return { ...loaded, capabilities: { toolNames: ['agent_wait'], tools: [{ name: 'agent_wait', schema: { type: 'function', function: { name: 'agent_wait', parameters: { type: 'object' } } } }] } }
          },
          preparation: { buildRag: async () => ({ tail: [] }) },
          prepareRequest: async () => ({ prefix: [], dynamicTail: [] }),
          references: { dehydrate: async entry => entry.message, hydrate: async entry => entry.message },
          compaction: { async summarize() { throw new Error('测试不触发压缩') } },
          finalization: { complete: async () => {} }, currentRequest: () => null,
          async stageContinuation() { throw new Error('测试不触发原生续接') },
          releaseContinuations: async () => {}, diagnoseCompactionFailure: () => {},
        },
        executor: {
          async authorize() { throw new Error('测试不执行进程') },
          executor: { async execute() { throw new Error('测试不执行进程') } },
        },
        runtime: {
          clock: { now: () => new Date().toISOString() },
          tools: { async dispatch() { throw new Error('测试不调用工具') }, reconcile: async () => ({ kind: 'unknown' }) },
          interactions: { async activate() { throw new Error('测试不触发交互') } },
          sanitizeText: stripThinking, createStreamSanitizer: () => new ProviderStreamSanitizer(),
          presentError: () => ({ code: 'failed', text: '合成模型错误' }), presentToolResult: async value => value,
          publish: async () => {}, diagnose: () => {},
        },
        provider: {
          resolve: async identity => ({ modelIdentity: selection.modelIdentity, accessScopeHash: contextAccessScopeHash(identity, selection, digest),
            config: { provider: 'openai', model: 'synthetic', api_key: 'synthetic-key' }, systemPrompt: '合成系统' }),
          transport: { async request(request) {
            requests.push(JSON.stringify(request.body))
            const body = (async function* () {
              yield Buffer.from('data: {"choices":[{"delta":{"content":"合成模型回复"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
            })()
            return { status: 200, headers: {}, body, cancel: async () => {} }
          } },
        },
      })
      try {
        const first = await collect(await agent.service.start(ownerId, { session_id: session.id, message: '第一条合成提问' }, undefined))
        expect(first.at(-1)).toMatchObject({ type: 'done' })
        expect(first.filter(event => event.type === 'error')).toEqual([])
        const second = await collect(await agent.service.start(ownerId, { session_id: session.id, message: '第二条合成提问' }, undefined))
        expect(second.at(-1)).toMatchObject({ type: 'done' })
        expect(second.some(event => event.type === 'error')).toBe(false)
        expect(requests).toHaveLength(2)
        expect(requests.at(-1)).toContain('第一条合成提问')
        expect(requests.at(-1)).toContain('合成模型回复')
        expect(requests.at(-1)).toContain('第二条合成提问')
        const replay = await agent.service.resume(ownerId, session.id, undefined, String(first[0]?.run_id))
        const replayed = first.slice(1).map(event => event.type === 'display_event' ? { ...event, replayed: true } : event)
        expect(replay && await collect(replay)).toEqual(replayed)
        const readEvents = createDesktopAgentEventReader(runtime.db, path, ownerId)
        const runId = String(first[0]?.run_id)
        const page = await readEvents(session.id, runId, 0)
        expect(page).toMatchObject({ runId, events: first.slice(1), status: 'completed', hasMore: false })
        expect(await readEvents(session.id, runId, page.cursor)).toMatchObject({ events: [], cursor: page.cursor, hasMore: false })
        await expect(readEvents(session.id, 'unknown-run', 0)).rejects.toMatchObject({ code: 'not_found' })
        const parent = { ownerId, sessionId: String(session.id), runId }
        const deliveries = createSubagentDeliveryStore(runtime.db, secret, undefined, 'sqlite')
        const child = await deliveries.admit(parent, '合成后台调用', '合成请求', {
          input: { task: '合成任务' }, modelIdentity: selection.modelIdentity,
        })
        await runtime.db.transaction().execute(tx => registerBackgroundWait(tx, parent, {
          toolCallId: '合成等待调用', childParentRunId: parent.runId, childId: child.childId, deadlineMs: 1,
        }))
        const inbox = createAgentInbox(runtime.db, secret)
        expect(await flushBackgroundWaits(runtime.db, ownerId, Date.now(), inbox.enqueueBackgroundWait)).toBe(1)
        const wake = { ...parent, runId: randomUUID() }
        const wakeAnchor = await runtime.db.transaction().execute(tx => admitSqliteBackgroundWake(tx, wake))
        expect(wakeAnchor).not.toBeNull()
        const wakeEvents = await collect(agent.harness.start(wake))
        expect(wakeEvents.at(-1)).toMatchObject({ type: 'final', payload: { status: 'completed' } })
        expect(requests.at(-1)).toContain('timedOut')
        expect(await inbox.pending(wake)).toEqual([])
        const admission = createSqliteAgentAdmission(runtime.db)
        const next = await admission.prepare(ownerId, { session_id: session.id, message: '待取消的合成消息' })
        const store = createSqliteAgentRunStore(runtime.db, secret, { async writeHistory() {} })
        const { cancellation } = createSqliteAgentRunCoordination(runtime.db, store)
        expect(await admission.requestCancel(ownerId, session.id, runId)).toEqual({ ok: true, outcome: 'already_completed' })
        expect(await cancellation.isRequested(next.identity)).toBe(false)
        await expect(admission.requestCancel(randomUUID(), session.id, next.identity.runId)).rejects.toMatchObject({ code: 'not_found' })
        const leases = createSqliteAgentRunLeasePort(runtime.db)
        const lease = (await leases.acquire(next.identity))!
        const memory = createSqliteRememberMemory(runtime.db)
        const input = { target: 'profile' as const, text: '合成用户偏好', remove: [] }
        const call = { ...next.identity, roundId: 'round-1', toolCallId: 'synthetic-memory' }
        const signal = new AbortController().signal
        try {
          const disk = createDesktopMemoryFiles(runtime.db, directory, next.identity.ownerId)
          const groupMemory = createSqliteRememberMemory(runtime.db, disk)
          const group = { owner_user_id: next.identity.ownerId, platform: 'qq' as const, bot_id: '7', scope_type: 'group' as const, scope_id: 'alpha' }
          const rule = { ...input, group, type: 'rule' as const, text: '本群禁止剧透' }
          const groupCall = { ...call, toolCallId: 'group-rule' }
          await sql`CREATE TEMP TRIGGER fail_group_receipt BEFORE INSERT ON desktop_agent_memory_receipts
            BEGIN SELECT RAISE(ABORT, '模拟收据失败'); END`.execute(runtime.db)
          try {
            await expect(groupMemory.mutate(groupCall, rule, signal, rows => applyRememberEdit(rows, rule, 1, () => ''))).rejects.toThrow()
            expect(await disk.readImScope(group, 'profile.json')).toBeNull()
            expect(await groupMemory.reconcile(groupCall, rule)).toEqual({ kind: 'unknown' })
          } finally { await sql`DROP TRIGGER fail_group_receipt`.execute(runtime.db) }
          const written = await groupMemory.mutate(groupCall, rule, signal, rows => applyRememberEdit(rows, rule, 1, () => ''))
          expect(written).toMatchObject({ successful: true, value: { scope: 'current_group' } })
          expect(await groupMemory.reconcile(groupCall, rule)).toEqual(written)
          expect(await groupMemory.reconcile(groupCall, input)).toEqual({ kind: 'unknown' })
          expect(JSON.parse((await disk.readImScope(group, 'profile.json'))!)).toEqual([{ text: rule.text, type: 'rule', ts: 1 }])
          const other = { ...group, scope_id: 'beta' }
          expect(await disk.readImScope(other, 'profile.json')).toBeNull()
          const prior = disk.withImScopeLock(other, 'profile.json', async () => {
            await disk.writeImScope(other, 'profile.json', JSON.stringify([{ text: '原规则', type: 'rule', ts: 1 }]))
          })
          const update = { ...rule, group: other }
          await Promise.all([prior, groupMemory.mutate({ ...groupCall, toolCallId: 'group-next' }, update, signal,
            rows => applyRememberEdit(rows, update, 2, () => ''))])
          expect(JSON.parse((await disk.readImScope(other, 'profile.json'))!).map((row: { text: string }) => row.text))
            .toEqual(['原规则', rule.text])
          expect(await disk.readTarget('profile')).toBeUndefined()
          const saved = await memory.mutate(call, input, signal, rows => applyRememberEdit(rows, input, 0, () => 'synthetic'))
          expect(saved).toMatchObject({ kind: 'completed', successful: true, mutated: true, value: { added: 1 } })
          expect(await memory.mutate(call, input, signal, () => { throw new Error('重放不得再次编辑') })).toEqual(saved)
          expect(await memory.reconcile({ ...call, ownerId: randomUUID() }, input)).toEqual({ kind: 'unknown' })
          expect(await memory.mutate({ ...call, toolCallId: 'remove' }, { ...input, remove: [input.text] }, signal,
            () => { throw new Error('未确认删除不得编辑') })).toMatchObject({ successful: false, mutated: false })
        } finally { await leases.release(next.identity, lease) }
        expect(await admission.requestCancel(ownerId, session.id, next.identity.runId)).toEqual({ ok: true, outcome: 'requested' })
        expect(await cancellation.isRequested(next.identity)).toBe(true)
        expect(await loadSqliteAgentRunSecret(runtime.db, path)).toBe(secret)
        await rename(keyPath, keyPath + '.test-backup')
        try {
          await expect(loadSqliteAgentRunSecret(runtime.db, path)).rejects.toThrow('本机 Agent 运行密钥缺失')
        } finally { await rename(keyPath + '.test-backup', keyPath) }
      } finally { await agent.close() }
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('独占重启结算遗留运行，保留事件并允许会话再次发送', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-agent-recovery-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path, { exclusive: true })
    try {
      const create = () => runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const session = await create(), queued = await create(), compacting = await create(), streaming = await create()
      const admission = createSqliteAgentAdmission(runtime.db)
      const input = { session_id: session.id, message: '合成旧消息' }
      const accepted = await admission.prepare(ownerId, input)
      const { identity } = accepted
      const early = await admission.prepare(ownerId, { ...input, session_id: queued.id })
      const owner = ownerId.replaceAll('-', '')
      await sql`UPDATE conversation_sessions SET execution_state='baseline_updating',baseline_message_hash='已保存摘要指纹'
        WHERE user_id=${owner} AND id=${compacting.id}`.execute(runtime.db)
      for (const job of [accepted, early]) {
        const isExhausted = job.identity.runId === early.identity.runId
        await sql`INSERT INTO desktop_agent_reflection_jobs
          (user_id,session_id,run_id,user_message_id,model_identity,assistant_text,status,attempts,claimed_at_ms,created_at_ms)
          VALUES(${owner},${Number(job.identity.sessionId)},${job.identity.runId},${job.userMessageId},
            'synthetic-model','合成反思','processing',${isExhausted ? 3 : 1},${Date.now()},${Date.now()})`.execute(runtime.db)
      }
      const secret = await loadSqliteAgentRunSecret(runtime.db, path)
      const store = createSqliteAgentRunStore(runtime.db, secret, { async writeHistory() {} })
      const leases = createSqliteAgentRunLeasePort(runtime.db)
      const partial = (await admission.prepare(ownerId, { ...input, session_id: streaming.id })).identity
      const partialLease = (await leases.acquire(partial))!
      const at = '2026-01-01T00:00:00.000Z'
      await store.create({
        identity: partial, version: 0, sequence: 1, status: 'running', phase: 'provider', round: 17,
        context: null, text: '合成回复片段', displayTimeline: [
          { eventId: 'sent-file', kind: 'tool', runId: partial.runId, roundId: `${partial.runId}:16`,
            toolName: 'send_item', toolCallId: 'file', toolStatus: 'success', createdAt: at, updatedAt: at },
          { eventId: 'streamed-text', kind: 'assistant', runId: partial.runId, roundId: `${partial.runId}:17`,
            text: '合成回复片段', createdAt: at, updatedAt: at },
        ],
      } as unknown as RunCheckpoint<unknown>, partialLease, [{ id: 'partial-token', identity: partial,
        sequence: 1, round: 17, type: 'token', payload: { text: '合成回复片段' } }])
      await leases.release(partial, partialLease)
      const lease = (await leases.acquire(identity))!
      const started: RunEvent = { id: 'started', identity, sequence: 1, round: 1, type: 'run_started', payload: {} }
      try {
        const createdAt = '2026-01-01T00:00:00.000Z'
        const tool = (id: string, status: string, sequence: number) => ({
          eventId: id, kind: 'tool', runId: identity.runId, roundId: `${identity.runId}:1`,
          sequence, anchorMessageId: String(accepted.userMessageId), timelineOrder: null,
          createdAt, updatedAt: createdAt, toolCallId: id, toolStatus: status,
        })
        const displayTimeline = [
          tool('completed', 'success', 1), tool('search-a', 'running', 2),
          tool('search-b', 'running', 3), tool('queued', 'queued', 4), tool('waiting', 'waiting', 5),
        ]
        await store.create({
          identity, version: 0, sequence: 1, status: 'running', phase: 'tools', round: 1, context: null, displayTimeline,
          inflightCalls: ['search-a', 'search-b', 'queued'].map(id => ({ id, name: 'deep_research', input: { query: id } })),
        } as unknown as RunCheckpoint<unknown>, lease, [started])
        await settleStoppedSqliteAgentRun(runtime.db, path, identity)
        expect(await store.read(identity)).toMatchObject({ status: 'running', sequence: 1 })
        const requested: string[] = []
        const reconcile: NonNullable<Parameters<typeof settleExclusiveSqliteAgentRuns>[3]> = async (call, source) => {
          expect(source).toEqual({ ...identity, roundId: `${identity.runId}:1` })
          requested.push(call.id)
          if (call.id === 'search-a')
            return { kind: 'completed', successful: true, mutated: false, value: { answer: '合成搜索结果' } }
          return { kind: 'unknown' }
        }
        await settleExclusiveSqliteAgentRuns(runtime.db, path, ownerId, reconcile)
        await settleExclusiveSqliteAgentRuns(runtime.db, path, ownerId, reconcile)
        expect(requested).toEqual(['search-a', 'search-b'])
        expect(await store.read(partial)).toMatchObject({ status: 'failed', remoteStatusUnknown: false, text: '合成回复片段' })
        expect(await store.readEventsAfter(partial, 1)).toEqual([expect.objectContaining({
          type: 'final', payload: expect.objectContaining({ status: 'failed', remoteStatusUnknown: false, text: '本次回复中断，可能不完整。' }),
        })])
        const recovered = await store.read(identity)
        expect(recovered).toMatchObject({ status: 'unknown', remoteStatusUnknown: true, sequence: 2 })
        expect(recovered?.displayTimeline.map(item => [item.eventId, item.toolStatus])).toEqual([
          ['completed', 'success'], ['search-a', 'success'], ['search-b', 'unknown'],
          ['queued', 'stopped'], ['waiting', 'stopped'],
        ])
        expect(recovered?.displayTimeline.find(item => item.toolCallId === 'search-a')?.toolResult)
          .toEqual({ answer: '合成搜索结果' })
        expect(await store.readEventsAfter(identity, 0)).toEqual([
          started, expect.objectContaining({ type: 'final', sequence: 2, payload: expect.objectContaining({
            status: 'unknown', sealedTools: recovered?.displayTimeline.slice(1),
          }) }),
        ])
        const state = createSqliteAgentRunCoordination(runtime.db, store).readState
        expect(await state(early.identity)).toMatchObject({ status: 'startup_failed' })
        const compacted = await sql`SELECT execution_state,baseline_message_hash FROM conversation_sessions
          WHERE user_id=${owner} AND id=${compacting.id}`.execute(runtime.db)
        expect(compacted.rows).toEqual([{ execution_state: 'idle', baseline_message_hash: '已保存摘要指纹' }])
        await expect(admission.prepare(ownerId, { ...input, session_id: compacting.id })).resolves.toHaveProperty('userMessageId')
        const reflection = await sql`SELECT status, attempts, claimed_at_ms, last_error
          FROM desktop_agent_reflection_jobs WHERE user_id=${owner} ORDER BY attempts`.execute(runtime.db)
        expect(reflection.rows).toEqual([
          { status: 'queued', attempts: 1, claimed_at_ms: null, last_error: 'reflection_interrupted' },
          { status: 'failed', attempts: 3, claimed_at_ms: null, last_error: 'reflection_interrupted' },
        ])
        const next = await admission.prepare(ownerId, { ...input, message: '合成新消息' })
        expect(next.identity.runId).not.toBe(identity.runId)
      } finally { await leases.release(identity, lease) }
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('等待用户选择时保留会话归属，选项续跑原 Run 后才准入下一条消息', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-question-admission-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const { db } = runtime
      const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const admission = createSqliteAgentAdmission(db)
      const { identity } = await admission.prepare(ownerId, { session_id: session.id, message: '请先提问' })
      const store = createSqliteAgentRunStore(db, await loadSqliteAgentRunSecret(db, path), { async writeHistory() {} })
      const leases = createSqliteAgentRunLeasePort(db)
      const firstLease = (await leases.acquire(identity))!
      const initial = { ...await initialCheckpoint(identity), version: 0, sequence: 0 }
      await store.create(initial, firstLease, [])
      const waiting = { ...initial, version: 1, status: 'waiting' as const, phase: 'tools' as const,
        pending: { id: 'question', kind: 'question' as const, toolCall: { id: 'ask', name: 'ask_user', input: {} } } }
      try {
        await store.commit({ identity, lease: firstLease, expectedVersion: 0, checkpoint: waiting,
          events: [], history: null, interactionReceipt: null })
      } finally { await leases.release(identity, firstLease) }
      const followup = { session_id: session.id, message: '下一条普通消息' }
      await expect(admission.prepare(ownerId, followup)).rejects.toMatchObject({ code: 'conflict' })
      expect(await admission.active(ownerId, session.id)).toMatchObject({ identity, executionState: 'running' })
      const resumedLease = (await leases.acquire(identity))!
      try {
        await store.commit({ identity, lease: resumedLease, expectedVersion: 1,
          checkpoint: { ...waiting, version: 2, status: 'completed', phase: 'idle', pending: null },
          events: [], history: null, interactionReceipt: null })
      } finally { await leases.release(identity, resumedLease) }
      expect((await admission.prepare(ownerId, followup)).identity.runId).not.toBe(identity.runId)
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('Desktop 独占恢复只续跑结果就绪的等待，先结算取消且清理等待关系', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-subagent-wait-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path, { exclusive: true })
    try {
      const db = runtime.db
      const secret = await loadSqliteAgentRunSecret(db, path)
      const store = createSqliteAgentRunStore(db, secret, { async writeHistory() {} })
      const deliveries = createSubagentDeliveryStore(db, secret, undefined, 'sqlite')
      const leases = createSqliteAgentRunLeasePort(db)
      const admission = createSqliteAgentAdmission(db)
      async function createWaiting() {
        const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成等待会话'))
        const { identity } = await admission.prepare(ownerId, { session_id: session.id, message: '合成任务' })
        const child = await deliveries.admit(identity, '派单', '合成输入', { input: { task: '合成输入' }, modelIdentity: '合成模型' })
        const lease = (await leases.acquire(identity))!
        const checkpoint = { ...await initialCheckpoint(identity), identity, version: 0, sequence: 0, status: 'running', phase: 'tools', round: 1,
          context: null, text: '', displayTimeline: [] } as RunCheckpoint<unknown>
        try {
          await store.create(checkpoint, lease, [])
          await store.commit({ identity, lease, expectedVersion: 0, events: [], history: null, interactionReceipt: null,
            subagentWaitChildId: child.childId, checkpoint: { ...checkpoint, version: 1, status: 'waiting', subagentWaitChildId: child.childId } })
        } finally { await leases.release(identity, lease) }
        return { identity, child }
      }
      const pending = await createWaiting()
      const cancelled = await createWaiting()
      const interrupted = await createWaiting()
      const child = await deliveries.childIdentity(interrupted.identity, interrupted.child.runId)
      expect(child).not.toBeNull()
      const childLease = (await leases.acquire(child!))!
      const childCheckpoint = { ...await initialCheckpoint(child!), identity: child!, version: 0, sequence: 0, status: 'running', phase: 'provider', round: 1,
        context: null, text: '', displayTimeline: [] } as RunCheckpoint<unknown>
      await store.create(childCheckpoint, childLease, [])
      await leases.release(child!, childLease)
      await settleStoppedSqliteAgentRun(db, path, child!, interrupted.identity)
      expect(await store.read(child!)).toMatchObject({ status: 'failed', remoteStatusUnknown: false })
      expect(await deliveries.pending(interrupted.identity)).toMatchObject([{ status: 'failed', reasonCode: 'desktop_run_interrupted' }])
      expect(await store.read(pending.identity)).toMatchObject({ status: 'waiting' })
      await createSqliteAgentRunCoordination(db, store).cancellation.request(interrupted.identity)
      await createSqliteAgentRunCoordination(db, store).cancellation.request(cancelled.identity)
      const resumed: string[] = []
      const recover = () => settleExclusiveSqliteAgentRuns(db, path, ownerId, undefined, async checkpoint => {
        resumed.push(checkpoint.identity.runId)
        return true
      })
      await recover()
      expect(resumed).toEqual([])
      expect((await store.read(pending.identity))?.status).toBe('waiting')
      expect(await store.read(cancelled.identity)).toMatchObject({ status: 'cancelled', subagentWaitChildId: null })
      for (const task of [pending, cancelled])
        await deliveries.complete(task.identity, task.child.runId, { status: 'completed', finalMessage: '合成结果' })
      await recover()
      expect(resumed).toEqual([pending.identity.runId])
      expect((await sql`SELECT 1 FROM agent_subagent_waits WHERE parent_run_id=${cancelled.identity.runId}`.execute(db)).rows).toEqual([])
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it.each([
  [false, 'completed', false],
  [true, 'completed', false],
  [false, 'cancelled', false],
  [false, 'failed', false],
  [false, 'completed', true],
] as const)('SQLite 压缩推进水位并保留原文（移除准入锚点：%s，终态：%s，精确覆盖：%s）', async (anchorCompacted, status, exactCoverage) => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-sqlite-compaction-'))
  const path = join(directory, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const db = runtime.db
      const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
      const at = '2026-01-01 00:00:00'
      await sql`INSERT INTO conversation_messages(session_id,conversation_seq,role,content,run_id,round_id,created_at)
        VALUES(${session.id},1,'user','旧历史','older','round-1',${at}),
          (${session.id},2,'assistant','保留的上一轮','previous','round-12',${at})`.execute(db)
      await sql`UPDATE conversation_sessions SET last_message_seq=2 WHERE id=${session.id}`.execute(db)
      const { identity } = await createSqliteAgentAdmission(db).prepare(ownerId, {
        session_id: session.id, message: '当前问题', client_message_id: 'synthetic-compaction',
      })
      const source = createSqliteAgentSessionSource(db)
      const { currentUser } = await source.currentTurn(identity)
      const snapshot = (await source.readSnapshot(identity))!
      const history = await source.historyReader.read(identity)
      const area = new MessageArea({
        digest: value => createHash('sha256').update(stableJson(value)).digest('hex'), nextId: randomUUID,
      })
      if (!anchorCompacted) area.append(currentUser!.message, {
        source: 'user', persistencePolicy: 'already_persisted', persistedMessageId: currentUser!.persistedMessageId,
      })
      const coveredId = String(history.rows.find(row => row.content === '旧历史')!.id)
      const inlineSummary = exactCoverage ? '精确覆盖旧历史的摘要' : '本轮临时摘要'
      const context = {
        identity, prepared: { area: area.snapshot() }, historyBaseline: history.baselineIdentity,
        sourceEffects: { sessionSnapshot: { state: snapshot } },
        compactions: [{ result: { changed: true, coversUnpersisted: !exactCoverage,
          coversUntilMessageIds: exactCoverage ? [coveredId] : [],
          messages: [{ role: 'user', content: `<compacted-summary>${inlineSummary}</compacted-summary>` }] } }],
      } as unknown as CanonicalRunContext
      const checkpoint = { identity, status, round: 12, files: [], displayTimeline: [] } as unknown as RunCheckpoint<CanonicalRunContext>
      const store = createSqliteAgentRunStore<CanonicalRunContext>(db, '合成密钥', {
        writeHistory: writeSqliteAgentHistory,
      })
      const leases = createSqliteAgentRunLeasePort(db)
      const lease = (await leases.acquire(identity))!
      const final: RunEvent = { identity, id: randomUUID(), sequence: 1, round: 12, type: 'final', payload: { status } }
      try {
        await store.create({ ...checkpoint, context: null, status: 'running', phase: 'decision', version: 0, sequence: 0 }, lease, [])
        await store.commit({
          identity, lease, expectedVersion: 0, events: [final], interactionReceipt: null,
          checkpoint: { ...checkpoint, context: null, phase: 'idle', version: 1, sequence: 1 },
          history: { outcome: status === 'completed' ? 'success' : 'interruption', context, text: '当前回答' },
        })
        expect(await store.readEventsAfter(identity, 0)).toEqual([final])
        expect((await sql`SELECT execution_state, active_run_id FROM conversation_sessions WHERE id=${session.id}`.execute(db)).rows)
          .toEqual([{ execution_state: 'idle', active_run_id: null }])
      } finally { await leases.release(identity, lease) }
      const next = await source.historyReader.read({ ownerId: identity.ownerId, sessionId: identity.sessionId })
      expect(next.baselineSeq).toBe(1)
      const restored = selectSessionHistory(identity, next.rows, next.baselineSeq).rows
      expect(restored[0]).toMatchObject({ role: 'summary', coversUntilSeq: 1 })
      expect(restored[0]!.content).toContain(exactCoverage ? inlineSummary : '旧历史')
      const original = await sql`SELECT content FROM conversation_messages WHERE session_id=${session.id} AND conversation_seq=1`.execute(db)
      expect(original.rows).toEqual([{ content: '旧历史' }])
      expect(restored[0]!.content).not.toMatch(/本轮临时摘要|保留的上一轮|当前问题/)
      const reply = status === 'cancelled' ? '当前回答\n\n[本轮已中止，以上内容未完成]' : '当前回答'
      expect(restored.slice(1).map(item => item.content)).toEqual(['保留的上一轮', '当前问题', reply])
      expect(restored.at(-1)?.roundId).toBe('round-12')
      if (anchorCompacted || status !== 'completed') return
      const empty = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成空会话'))
      const noPlan = await compactDesktopConversation(db, ownerId, empty.id, {
        provider: 'local', api_format: 'openai', base_url: 'http://127.0.0.1:1/v1', model: 'synthetic',
      }, { text: '/compact', clientId: randomUUID() }, randomUUID(), new AbortController().signal, {
        snapshot() { throw new Error('空历史不应建立模型连接') },
      })
      expect(noPlan.text).toBe('当前历史还不够长，暂时无需整理上下文。')
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('桌面只引用文件技能时仍可准入并冻结可信引用信息', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-skill-admission-'))
  try {
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const { createUserSkillBundle } = await import('../../../src/agent/skills/bundle-store.js')
      await createUserSkillBundle(directory, ownerId, 'demo', '---\nname: 文件技能\ndescription: 描述\n---\n秘密正文')
      const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '测试会话'))
      const admission = createSqliteAgentAdmission(runtime.db, { skillDataRoot: directory })
      await admission.prepare(ownerId, { session_id: session.id, message: '', references: [{ type: 'skill', id: 'demo', label: '伪造' }] })
      const { rows: [row] } = await sql<{ content_json: string }>`SELECT content_json FROM conversation_messages WHERE session_id=${session.id}`.execute(runtime.db)
      expect(row).toBeDefined()
      expect(row!.content_json).toContain('文件技能')
      expect(row!.content_json).not.toContain('秘密正文')
      expect(row!.content_json).not.toContain('伪造')
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})
