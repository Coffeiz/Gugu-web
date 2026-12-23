import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initializeSqlite, openSqliteRuntime } from '../../../packages/core/src/data/sqlite.js'
import { createKyselyProjectCreateRuntime } from '../../../packages/core/src/projects/create-store.js'
import { createProjectCreator } from '../../../packages/core/src/projects/project-create.js'

describe('桌面删除工具与 Web 共用同一份契约', () => {
  const cleanups: Array<() => Promise<void>> = []
  afterEach(async () => { await Promise.all(cleanups.splice(0).map(cleanup => cleanup())) })

  it('批量 delete_item 先整体核对目标再一次性移入废纸篓', async () => {
    const { createDesktopFileTools } = await import('../src/main/agent/runtime/file-tools.js')
    const calls: Array<{ method: string; params: Record<string, unknown> }> = []
    const { deleteItem } = await createDesktopFileTools({
      db: {} as Parameters<typeof createDesktopFileTools>[0]['db'],
      interactive: true,
      authorizeTrash: async () => true,
      authorizeShell: async () => false,
      authorize: async () => true,
      authorizeWrite: async () => true,
      digest: String,
      readDesktopShellPreferences: async () => ({ automaticMode: true, shellEnabled: false, dangerousEnabled: false }),
      resolveReferencedFile: async () => null,
      moveShellTargetToTrash: async () => { throw new Error('文件库删除不得依赖 Shell') },
      async hostRequest(method, params) {
        calls.push({ method, params })
        expect(method).toBe('agent.files.deleteItem')
        if (!params.expected) return `target:${String(params.path)}`
        return true
      },
    })
    expect(deleteItem.definition.schema.type).toBe('function')
    const input = { items: [{ kind: 'file' as const, path: '/文件/甲.txt' }, { kind: 'folder' as const, path: '/文件/乙' }] }
    expect(deleteItem.validate(input)).toMatchObject({ success: true })
    expect(deleteItem.validate({ path: '/文件/甲.txt' })).toMatchObject({ success: false })
    const result = await deleteItem.execute(input, {
      identity: { ownerId: 'owner', sessionId: '1', runId: 'run' }, signal: new AbortController().signal,
      resolution: null, roundId: 'round', async execute(): Promise<never> { throw new Error('不应执行 Shell') },
    }, { id: 'call', name: 'delete_item', input })
    expect(result).toMatchObject({ successful: true, mutated: true })
    expect((result.value as { deleted_count: number }).deleted_count).toBe(2)
    expect(calls.filter(call => call.params.expected === undefined)).toHaveLength(2)
    expect(calls.filter(call => call.params.expected !== undefined)).toHaveLength(2)
  })

  it('批量 delete_item 遇到缺失目标时一项不删', async () => {
    const { createDesktopFileTools } = await import('../src/main/agent/runtime/file-tools.js')
    const applied: string[] = []
    const { deleteItem } = await createDesktopFileTools({
      db: {} as Parameters<typeof createDesktopFileTools>[0]['db'],
      interactive: true,
      authorizeTrash: async () => true,
      authorizeShell: async () => false,
      authorize: async () => true,
      authorizeWrite: async () => true,
      digest: String,
      readDesktopShellPreferences: async () => ({ automaticMode: true, shellEnabled: false, dangerousEnabled: false }),
      resolveReferencedFile: async () => null,
      moveShellTargetToTrash: async () => { throw new Error('文件库删除不得依赖 Shell') },
      async hostRequest(method, params) {
        expect(method).toBe('agent.files.deleteItem')
        if (!params.expected) {
          if (params.path === '/文件/缺失.txt') return undefined
          return `target:${String(params.path)}`
        }
        applied.push(String(params.path))
        return true
      },
    })
    const input = { items: [{ kind: 'file' as const, path: '/文件/存在.txt' }, { kind: 'file' as const, path: '/文件/缺失.txt' }] }
    const result = await deleteItem.execute(input, {
      identity: { ownerId: 'owner', sessionId: '1', runId: 'run' }, signal: new AbortController().signal,
      resolution: null, roundId: 'round', async execute(): Promise<never> { throw new Error('不应执行 Shell') },
    }, { id: 'call', name: 'delete_item', input })
    expect(result).toMatchObject({ successful: false, mutated: false })
    expect(applied).toEqual([])
  })

  it('delete_project 与 Web 同名同参，确认前不删除项目', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-project-delete-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    cleanups.push(async () => { await runtime.close(); await rm(directory, { recursive: true, force: true }) })
    const create = createProjectCreator(createKyselyProjectCreateRuntime({
      db: runtime.db, backend: 'sqlite', async publishProjectCreated() {},
    }))
    const created = await create(ownerId, { name: '示例项目', start_date: '2026-01-01', deadline: '2026-02-01' } as never)
    const projectId = created.project.id
    const { createDesktopAgentSession } = await import('../../../packages/core/src/agent/sessions/desktop.js')
    const { createSqliteAgentAdmission } = await import('../../../packages/core/src/agent/run/sqlite-admission.js')
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
    const { identity } = await createSqliteAgentAdmission(runtime.db).prepare(ownerId, {
      session_id: session.id, message: '删除项目',
    })
    const { createSqliteAgentRunLeasePort, createSqliteAgentRunStore } = await import('../../../packages/core/src/agent/run/sqlite-store.js')
    const { loadSqliteAgentRunSecret } = await import('../../../packages/core/src/agent/run/sqlite-secret.js')
    const secret = await loadSqliteAgentRunSecret(runtime.db, path)
    const lease = await createSqliteAgentRunLeasePort(runtime.db).acquire(identity)
    if (!lease) throw new Error('未获得运行租约')
    await createSqliteAgentRunStore(runtime.db, secret, { async writeHistory() {} }).create(
      { identity, version: 0, sequence: 0, status: 'running', phase: 'provider', context: null } as never, lease, [])
    const { createDesktopProjectDeleteTool } = await import('../src/main/agent/runtime/project-tools.js')
    const calls: Array<{ method: string; params: Record<string, unknown> }> = []
    const tool = createDesktopProjectDeleteTool({
      core: runtime, db: runtime.db, interactive: true,
      authorizeWrite: async () => true,
      hostRequest: async (method, params) => { calls.push({ method, params }); return null },
      digest: String,
    })
    expect(tool.definition.name).toBe('delete_project')
    expect(tool.validate({ project_id: projectId })).toMatchObject({ success: true })
    expect(tool.validate({})).toMatchObject({ success: false })
    const input = { project_id: projectId }
    const pending = await tool.execute(input, {
      identity, signal: new AbortController().signal,
      resolution: null, roundId: 'round', async execute(): Promise<never> { throw new Error('不应执行 Shell') },
    }, { id: 'call', name: 'delete_project', input })
    expect(pending.kind).toBe('waiting')
    expect(calls).toEqual([])
    const missing = await tool.execute({ project_id: projectId + 999 }, {
      identity, signal: new AbortController().signal,
      resolution: null, roundId: 'round', async execute(): Promise<never> { throw new Error('不应执行 Shell') },
    }, { id: 'call-2', name: 'delete_project', input: { project_id: projectId + 999 } })
    expect(missing).toMatchObject({ kind: 'completed', successful: false, mutated: false })
  })

  it('delete_project 确认后真正删除项目，并回读校验删除结果', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-project-delete-apply-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    cleanups.push(async () => { await runtime.close(); await rm(directory, { recursive: true, force: true }) })
    const create = createProjectCreator(createKyselyProjectCreateRuntime({
      db: runtime.db, backend: 'sqlite', async publishProjectCreated() {},
    }))
    const created = await create(ownerId, { name: '待删项目', start_date: '2026-01-01', deadline: '2026-02-01' } as never)
    const projectId = created.project.id
    const { createDesktopAgentSession } = await import('../../../packages/core/src/agent/sessions/desktop.js')
    const { createSqliteAgentAdmission } = await import('../../../packages/core/src/agent/run/sqlite-admission.js')
    const { createSqliteAgentRunLeasePort, createSqliteAgentRunStore } = await import('../../../packages/core/src/agent/run/sqlite-store.js')
    const { loadSqliteAgentRunSecret } = await import('../../../packages/core/src/agent/run/sqlite-secret.js')
    const { createSqliteToolConfirmation } = await import('../../../packages/core/src/agent/interactions/sqlite-confirmation.js')
    const { createSqliteInteractionActivator } = await import('../../../packages/core/src/agent/interactions/sqlite-activate.js')
    const { consumeSqliteInteraction } = await import('../../../packages/core/src/agent/interactions/sqlite-consume.js')
    const { sql } = await import('kysely')
    const { createHash } = await import('node:crypto')
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成会话'))
    const { identity } = await createSqliteAgentAdmission(runtime.db).prepare(ownerId, {
      session_id: session.id, message: '删除项目',
    })
    const secret = await loadSqliteAgentRunSecret(runtime.db, path)
    const lease = await createSqliteAgentRunLeasePort(runtime.db).acquire(identity)
    if (!lease) throw new Error('未获得运行租约')
    await createSqliteAgentRunStore(runtime.db, secret, { async writeHistory() {} }).create(
      { identity, version: 0, sequence: 0, status: 'running', phase: 'provider', context: null } as never, lease, [])
    const time = new Date().toISOString()
    await sql`UPDATE agent_run_checkpoints SET status='running', phase='tools'
      WHERE user_id=${ownerId.replaceAll('-', '')} AND session_id=${identity.sessionId} AND run_id=${identity.runId}`.execute(runtime.db)
    const deleted: number[] = []
    const { createDesktopProjectDeleteTool } = await import('../src/main/agent/runtime/project-tools.js')
    const tool = createDesktopProjectDeleteTool({
      core: runtime, db: runtime.db, interactive: true,
      authorizeWrite: async () => true,
      hostRequest: async (method, params) => {
        expect(method).toBe('agent.projects.delete')
        const id = Number((params as { id: number }).id)
        deleted.push(id)
        await runtime.db.updateTable('projects').set({ deleted_at: time }).where('id', '=', id).execute()
        return null
      },
      digest: String,
    })
    const input = { project_id: projectId }
    const call = { id: 'call-delete', name: 'delete_project', input }
    const scope = {
      identity, roundId: 'round', signal: AbortSignal.timeout(10_000), resolution: null,
      async execute(): Promise<never> { throw new Error('不应执行 Shell') },
    }
    const pending = await tool.execute(input, scope, call)
    expect(pending.kind).toBe('waiting')
    if (pending.kind !== 'waiting') return
    expect(deleted).toEqual([])
    const confirmation = createSqliteToolConfirmation(runtime.db, async () => true, 'delete_project')
    await createSqliteInteractionActivator(runtime.db, { describe: confirmation.describe }).activate(identity, pending.interaction, scope.signal)
    const { rows: [form] } = await sql<{ id: number }>`SELECT id FROM interaction_prompts`.execute(runtime.db)
    if (!form) throw new Error('未生成确认表单')
    // 单个 project_id 的确认摘要必须能解析出项目名，而不是“目标未能解析”。
    const { rows: prompts } = await sql`SELECT * FROM interaction_prompts`.execute(runtime.db)
    expect(JSON.stringify(prompts)).toContain('待删项目')
    const token = 'synthetic-project-delete'
    await sql`UPDATE interaction_actions SET token_hash=${createHash('sha256').update(token).digest('hex')}
      WHERE prompt_id=${form.id} AND option_id='confirm'`.execute(runtime.db)
    await sql`UPDATE agent_run_checkpoints SET status='waiting' WHERE run_id=${identity.runId}`.execute(runtime.db)
    const { resolution } = await consumeSqliteInteraction(runtime.db, identity, form.id, { token }, 'synthetic-project-delete')
    const applied = await tool.execute(input, { ...scope, resolution }, call)
    expect(applied).toMatchObject({ kind: 'completed', successful: true, mutated: true })
    expect(deleted).toEqual([projectId])
    expect((applied.value as { deleted_count: number }).deleted_count).toBe(1)
    const { rows: [record] } = await sql<{ deleted_at: string | null }>`SELECT deleted_at FROM projects WHERE id=${projectId}`.execute(runtime.db)
    expect(record?.deleted_at).toBe(time)
  })

  it('delete_item 批量确认正文超过 1000 字符时保留全部目标路径', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-delete-long-body-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    cleanups.push(async () => { await runtime.close(); await rm(directory, { recursive: true, force: true }) })
    const { createDesktopAgentSession } = await import('../../../packages/core/src/agent/sessions/desktop.js')
    const { createSqliteAgentAdmission } = await import('../../../packages/core/src/agent/run/sqlite-admission.js')
    const { createSqliteAgentRunLeasePort, createSqliteAgentRunStore } = await import('../../../packages/core/src/agent/run/sqlite-store.js')
    const { loadSqliteAgentRunSecret } = await import('../../../packages/core/src/agent/run/sqlite-secret.js')
    const { createSqliteToolConfirmation } = await import('../../../packages/core/src/agent/interactions/sqlite-confirmation.js')
    const { createSqliteInteractionActivator } = await import('../../../packages/core/src/agent/interactions/sqlite-activate.js')
    const { sql } = await import('kysely')
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成长路径会话'))
    const { identity } = await createSqliteAgentAdmission(runtime.db).prepare(ownerId, {
      session_id: session.id, message: '批量删除长路径',
    })
    const secret = await loadSqliteAgentRunSecret(runtime.db, path)
    const lease = await createSqliteAgentRunLeasePort(runtime.db).acquire(identity)
    if (!lease) throw new Error('未获得运行租约')
    await createSqliteAgentRunStore(runtime.db, secret, { async writeHistory() {} }).create(
      { identity, version: 0, sequence: 0, status: 'running', phase: 'provider', context: null } as never, lease, [])
    const firstPath = `/personal/${'a'.repeat(600)}.txt`
    const secondPath = `/personal/${'b'.repeat(600)}.txt`
    const confirmation = createSqliteToolConfirmation(runtime.db, async () => true, 'delete_item')
    const call = { id: 'call-long', name: 'delete_item', input: { items: [
      { kind: 'file', path: firstPath },
      { kind: 'file', path: secondPath },
    ] } }
    const prepared = await confirmation.gate.prepare(
      call,
      { identity, roundId: 'round-long', signal: AbortSignal.timeout(10_000), resolution: null,
        async execute(): Promise<never> { throw new Error('不应执行 Shell') } },
      'args-digest-long',
      { targetsDigest: 'targets-long', versionsDigest: 'versions-long' },
    )
    expect(prepared.ok).toBe(true)
    if (!prepared.ok) return
    await createSqliteInteractionActivator(runtime.db, { describe: confirmation.describe })
      .activate(identity, prepared.value, AbortSignal.timeout(10_000))
    const { rows: [prompt] } = await sql<{ body: string }>`SELECT body FROM interaction_prompts`.execute(runtime.db)
    expect(prompt?.body).toContain(firstPath)
    expect(prompt?.body).toContain(secondPath)
  })

  it('delete_project 批量确认正文超过 1000 字符时保留全部项目名称', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-delete-project-long-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    cleanups.push(async () => { await runtime.close(); await rm(directory, { recursive: true, force: true }) })
    const create = createProjectCreator(createKyselyProjectCreateRuntime({
      db: runtime.db, backend: 'sqlite', async publishProjectCreated() {},
    }))
    const projectIds: number[] = []
    let lastProjectName = ''
    for (let index = 1; index <= 20; index++) {
      const name = `批量长项目-${String(index).padStart(2, '0')}-${'甲'.repeat(50)}`
      lastProjectName = name
      const created = await create(ownerId, { name, start_date: '2026-01-01', deadline: '2026-02-01' } as never)
      projectIds.push(created.project.id)
    }
    const { createDesktopAgentSession } = await import('../../../packages/core/src/agent/sessions/desktop.js')
    const { createSqliteAgentAdmission } = await import('../../../packages/core/src/agent/run/sqlite-admission.js')
    const { createSqliteAgentRunLeasePort, createSqliteAgentRunStore } = await import('../../../packages/core/src/agent/run/sqlite-store.js')
    const { loadSqliteAgentRunSecret } = await import('../../../packages/core/src/agent/run/sqlite-secret.js')
    const { createSqliteToolConfirmation } = await import('../../../packages/core/src/agent/interactions/sqlite-confirmation.js')
    const { createSqliteInteractionActivator } = await import('../../../packages/core/src/agent/interactions/sqlite-activate.js')
    const { sql } = await import('kysely')
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成长项目批量会话'))
    const { identity } = await createSqliteAgentAdmission(runtime.db).prepare(ownerId, {
      session_id: session.id, message: '批量删除长名项目',
    })
    const secret = await loadSqliteAgentRunSecret(runtime.db, path)
    const lease = await createSqliteAgentRunLeasePort(runtime.db).acquire(identity)
    if (!lease) throw new Error('未获得运行租约')
    await createSqliteAgentRunStore(runtime.db, secret, { async writeHistory() {} }).create(
      { identity, version: 0, sequence: 0, status: 'running', phase: 'provider', context: null } as never, lease, [])
    const confirmation = createSqliteToolConfirmation(runtime.db, async () => true, 'delete_project')
    const call = { id: 'call-long-projects', name: 'delete_project', input: { project_ids: projectIds } }
    const prepared = await confirmation.gate.prepare(
      call,
      { identity, roundId: 'round-long-projects', signal: AbortSignal.timeout(10_000), resolution: null,
        async execute(): Promise<never> { throw new Error('不应执行 Shell') } },
      'args-digest-long-projects',
      { targetsDigest: 'targets-long-projects', versionsDigest: 'versions-long-projects' },
    )
    expect(prepared.ok).toBe(true)
    if (!prepared.ok) return
    await createSqliteInteractionActivator(runtime.db, { describe: confirmation.describe })
      .activate(identity, prepared.value, AbortSignal.timeout(10_000))
    const { rows: [prompt] } = await sql<{ body: string }>`SELECT body FROM interaction_prompts`.execute(runtime.db)
    expect(prompt?.body.length).toBeGreaterThan(1000)
    expect(prompt?.body).toContain(lastProjectName)
  })
})
