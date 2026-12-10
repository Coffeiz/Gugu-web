import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'kysely'
import { expect, it } from 'vitest'
import { initializeSqlite, openSqliteRuntime } from '../../../packages/core/src/data/sqlite.js'
import { createDesktopAgentSession } from '../../../packages/core/src/agent/sessions/desktop.js'
import { createSqliteAgentAdmission } from '../../../packages/core/src/agent/run/sqlite-admission.js'
import type { RunCheckpoint } from '../../../packages/core/src/agent/models.js'
import { createSqliteAgentRunStore, createSqliteAgentRunLeasePort } from '../../../packages/core/src/agent/run/sqlite-store.js'
import { loadSqliteAgentRunSecret } from '../../../packages/core/src/agent/run/sqlite-secret.js'
import { createSqliteToolConfirmation, describeSqliteDelegatedConfirmation } from '../../../packages/core/src/agent/interactions/sqlite-confirmation.js'

it('桌面能从子运行已持久化的 MCP 意图读取确认，撤权后拒绝准备', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-searcher-mcp-'))
  try {
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const { db } = runtime
      const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成子会话'))
      const { identity } = await createSqliteAgentAdmission(db).prepare(ownerId, {
        session_id: session.id, message: '合成请求',
      })
      const secret = await loadSqliteAgentRunSecret(db, path)
      const store = createSqliteAgentRunStore(db, secret, { async writeHistory() {} })
      const lease = await createSqliteAgentRunLeasePort(db).acquire(identity)
      if (!lease) throw new Error('未获得运行租约')
      const checkpoint = { identity, version: 0, sequence: 0, status: 'running', phase: 'provider',
        context: null } as RunCheckpoint<unknown>
      await store.create(checkpoint, lease, [])
      let authorized = true
      const confirmation = createSqliteToolConfirmation(db, async () => authorized, 'call_mcp_tool')
      const call = { id: 'call-a', name: 'mcp_places_lookup', input: { query: '合成地点' } }
      const scope = { identity, roundId: 'round-a', resolution: null, signal: new AbortController().signal,
        async execute(): Promise<never> { throw new Error('确认不执行工具') } }
      const snapshot = { targetsDigest: 'server-tool', versionsDigest: 'config-schema' }
      const pending = await confirmation.gate.prepare(call, scope, 'args-a', snapshot)
      expect(pending.ok).toBe(true)
      if (!pending.ok) throw new Error('未准备确认')
      const prompt = await db.transaction().execute(tx => describeSqliteDelegatedConfirmation(tx, identity, pending.value))
      expect(prompt).toMatchObject({ kind: 'confirm', body: '调用 MCP 工具「mcp_places_lookup」' })
      expect(prompt.body).not.toContain('合成地点')
      authorized = false
      expect(await confirmation.gate.prepare({ ...call, id: 'call-b' }, scope, 'args-b', snapshot)).toMatchObject({ ok: false })
      const { rows } = await sql`SELECT 1 FROM desktop_agent_confirmation_intents`.execute(db)
      expect(rows).toHaveLength(1)
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})
