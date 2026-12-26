import { sql } from 'kysely'
import { manageBackground } from '../../src/agent/tools/shell/manage.js'
import { expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { initializeSqlite, openSqliteRuntime } from '../../src/data/sqlite.js'
import { readBackgroundWakeCandidates, registerBackgroundWait } from '../../src/agent/subagent/background-wait.js'
import { createAgentInbox } from '../../src/agent/subagent/inbox.js'
import { createSqliteToolConfirmation } from '../../src/agent/interactions/sqlite-confirmation.js'
import { BackgroundShell } from '../../src/agent/tools/shell/tasks.js'
import { ShellWatchdog } from '../../src/agent/tools/shell/watchdog.js'
import { readLog, ShellLog } from '../../src/agent/tools/shell/log.js'
import { createDesktopShellTool } from '../../src/runtime/desktop-shell.js'
import { createDesktopAgentSession } from '../../src/agent/sessions/desktop.js'
import { shellActivity } from '@gugu/sandbox/activity'

it('静默仅启动采样，三次完整静止才停止，硬上限优先', async () => {
  const watch = new ShellWatchdog(0, 3600)
  const read = async () => new Map([['p', [0n, 0n]]])
  for (const time of [600, 630, 660]) expect(await watch.check(time * 1000, read)).toBeUndefined()
  expect(await watch.check(690000, read)).toBe('stalled')
  const hard = new ShellWatchdog(0, 690)
  for (const time of [600, 630, 660]) await hard.check(time * 1000, read)
  expect(await hard.check(690000, read)).toBe('timed_out')
})
it('子进程活动、采样失败和新输出均打断连续静止', async () => {
  const watch = new ShellWatchdog(0, 3600)
  for (let tick = 0; tick < 20; tick++) {
    const time = 600000 + tick * 30000
    const sample = async () =>
      tick === 8
        ? null
        : new Map([
            ['parent', [0n]],
            ['child', [BigInt(Math.min(3, Math.floor(tick / 3)))]],
          ])
    if (tick === 12) watch.output(time)
    expect(await watch.check(time, sample)).toBeUndefined()
  }
})
it('日志分流、截断、进度和敏感字段处理', () => {
  const log = new ShellLog()
  log.append('stdout', Buffer.from('[45%] ok\n'))
  log.append('stderr', Buffer.from('token=private-value\nhttps://demo:private-value@example.org/asset\n/workspace/reports/示例.txt'))
  expect(log.progress).toBe(45)
  expect(readLog(log.snapshot().rows, { stream: 'stdout', offset: 0, tail_chars: 5 }).content).toBe('[45%]')
  expect(readLog(log.snapshot().rows, {}).content).not.toContain('private-value')
  expect(readLog(log.snapshot().rows, {}).content).toContain('/workspace/reports/示例.txt')
  for (let i = 0; i < 12; i++) log.append('stdout', Buffer.alloc(1024 * 1024, 97))
  expect(log.truncated).toBe(true)
  expect(log.bytes).toBeLessThanOrEqual(10 * 1024 * 1024)
})
it('独立控制器、会话隔离、取消与加密完成回执', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'background-test-'))
  const path = join(dir, 'test.db')
  await initializeSqlite(path)
  const { runtime, ownerId } = await openSqliteRuntime(path)
  const db = runtime.db
  const session = await db.transaction().execute((tx) => createDesktopAgentSession(tx, ownerId, '合成任务'))
  const who = { ownerId, sessionId: String(session.id), runId: 'run' }
  let notifications = 0
  const tasks = new BackgroundShell(db, 'test-secret', () => {
    notifications++
  })
  try {
    let executionSeconds = 0
    const run = async (signal: AbortSignal, seconds: number) => {
      executionSeconds = seconds
      shellActivity.getStore()!.start()
      shellActivity.getStore()!.output('stdout', Buffer.from('probe'))
      await sleep(10000, undefined, { signal })
      return { kind: 'completed' as const, successful: true, mutated: false, value: {} }
    }
    expect(tasks.hasLiveTasks()).toBe(false)
    expect(await tasks.launch({ ...who, sessionId: '999' }, 'missing', {}, 'sandbox', run)).toMatchObject({ successful: false })
    expect(tasks.hasLiveTasks()).toBe(false)
    expect(await tasks.launch(who, 'call', { timeout: 1.5 }, 'sandbox', run)).toMatchObject({ successful: false })
    expect(tasks.hasLiveTasks()).toBe(false)
    const first = await tasks.launch(who, 'call', { timeout: 1200 }, 'sandbox', run)
    expect(tasks.hasLiveTasks()).toBe(true)
    expect(first).toMatchObject({ successful: true, value: { status: 'running' } })
    if (first.kind !== 'completed') throw new Error('未取得后台任务回执')
    const id = (first.value as { task_id: string }).task_id
    expect(executionSeconds).toBe(1200)
    const stored = await sql`SELECT max_runtime_seconds FROM agent_background_tasks WHERE id=${id}`.execute(db)
    expect(stored.rows).toEqual([{ max_runtime_seconds: executionSeconds }])
    const checkReceipt = (value: unknown) => {
      expect(value).toMatchObject({ task_id: id })
      expect(value).not.toHaveProperty('max_runtime_seconds')
      expect(value).not.toHaveProperty('idle_timeout_seconds')
    }
    checkReceipt(first.value)
    const list = await tasks.query(who, { action: 'list' }) as { items: unknown[] }
    checkReceipt(list.items[0])
    checkReceipt(await tasks.query(who, { action: 'status', task_id: id }))
    expect(await tasks.launch(who, 'call', {}, 'sandbox', run)).toMatchObject({ successful: false })
    expect(await tasks.query({ ...who, sessionId: '999' }, { action: 'cancel', task_id: id })).toHaveProperty('error')
    expect(await tasks.query({ ...who, ownerId: 'other' }, { action: 'logs', task_id: id })).toHaveProperty('error')
    await sql`INSERT INTO agent_run_checkpoints
      (user_id,session_id,run_id,version,sequence,status,phase,nonce,payload)
      SELECT user_id,id,${who.runId},1,1,'running','decision',X'00',X'00' FROM agent_sessions WHERE id=${session.id}`.execute(db)
    const gate = createSqliteToolConfirmation(db, async () => true, 'background_task')
    const tool = manageBackground(tasks, gate.gate, async () => false)
    const input = { action: 'cancel', task_id: id }
    const pending = await tool.execute(input, {
      identity: who, signal: AbortSignal.timeout(5000), roundId: 'r', resolution: null,
      async execute() { throw new Error() },
    }, { id: 'stop', name: 'background_task', input })
    expect(pending.kind).toBe('waiting')
    expect(await tasks.query(who, { action: 'status', task_id: id })).toMatchObject({ status: 'running' })
    // 暂时拒绝终态写入，恢复后仍须交付真实取消结果和日志，不得重跑。
    await sql`CREATE TRIGGER deny_finish BEFORE UPDATE ON agent_background_tasks
      WHEN NEW.status='cancelled' BEGIN SELECT RAISE(ABORT,'synthetic'); END`.execute(db)
    const cancelling = tasks.query(who, { action: 'cancel', task_id: id })
    await sleep(160)
    expect(tasks.hasLiveTasks()).toBe(true)
    await sql`DROP TRIGGER deny_finish`.execute(db)
    const cancelled = await cancelling
    expect(cancelled).toMatchObject({ status: 'cancelled' })
    checkReceipt(cancelled)
    expect(await tasks.query(who, { action: 'logs', task_id: id, offset: 0, tail_chars: 2 })).toMatchObject({ content: 'pr', has_more: true })
    expect(await tasks.query({ ...who, ownerId: 'other' }, { action: 'logs', task_id: id, offset: 2 })).toHaveProperty('error')
    const nextPage = await tasks.query(who, { action: 'logs', task_id: id, offset: 2 })
    expect(nextPage).toMatchObject({ content: 'obe', has_more: false })
    checkReceipt(nextPage)
    expect(await tasks.query(who, { action: 'logs', task_id: id })).toMatchObject({ content: 'probe' })
    expect(tasks.hasLiveTasks()).toBe(false)
    expect(notifications).toBe(1)
    const inbox = createAgentInbox(db, 'test-secret')
    expect(await inbox.pending(who)).toHaveLength(1)
    expect(await inbox.pending({ ...who, runId: 'other' })).toHaveLength(0)
    // 任务先完成、随后才提交等待意图，仍须恰好唤醒原会话一次。
    expect(await readBackgroundWakeCandidates(db, ownerId)).toEqual([])
    for (let i = 0; i < 2; i++) await registerBackgroundWait(db, who, { shell: true, toolCallId: 'wait' })
    expect(await readBackgroundWakeCandidates(db, ownerId)).toEqual([who])
    expect(await readBackgroundWakeCandidates(db, 'other')).toEqual([])
    expect(await inbox.pending({ ...who, sessionId: '999', runId: 'other' })).toEqual([])
    expect(await inbox.pending({ ...who, runId: 'other' })).toHaveLength(1)
    // 模拟旧宿主已退出，重复对账不能再投递一次，也不能改写刚取消的任务。
    await sql`INSERT INTO agent_background_tasks
      (id,user_id,session_id,run_id,tool_call_id,description,scope,status,created_at,heartbeat_at,max_runtime_seconds,idle_timeout_seconds)
      VALUES('bg_11111111-1111-1111-1111-111111111111',${ownerId},${who.sessionId},'run','stale','探针','sandbox','running',0,0,3600,600)`.execute(db)
    await tasks.recover(ownerId)
    await tasks.recover(ownerId)
    expect(await inbox.pending(who)).toHaveLength(2)
    await sql`UPDATE agent_inbox_messages SET consumed_checkpoint_version=1 WHERE call_id=${'bg_task_done:' + id}`.execute(db)
    expect(await readBackgroundWakeCandidates(db, ownerId)).toEqual([])
    expect(await tasks.query(who, { action: 'status', task_id: 'bg_11111111-1111-1111-1111-111111111111' }))
      .toMatchObject({ status: 'interrupted', termination_reason: 'host_restart' })
    expect(await tasks.query(who, { action: 'status', task_id: id })).toMatchObject({ status: 'cancelled' })
  } finally {
    await tasks.close()
    await runtime.close()
    await rm(dir, { recursive: true, force: true })
  }
})
it.skipIf(process.platform !== 'darwin')(
  'macOS 原生后台 Shell 运行、日志及超时',
  async ({ signal }) => {
    const dir = await mkdtemp(join(tmpdir(), 'background-real-'))
    const path = join(dir, 'test.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const db = runtime.db
    const session = await db.transaction().execute((tx) => createDesktopAgentSession(tx, ownerId, '合成任务'))
    const identity = { ownerId, sessionId: String(session.id), runId: 'run' }
    const access = async () => ({ automaticMode: true, shellEnabled: true, dangerousEnabled: true })
    const tasks = new BackgroundShell(db, 'test-secret', () => {})
    try {
      let authorized = true
      const tool = await createDesktopShellTool(
        db,
        createSqliteToolConfirmation(db, async () => true, 'shell'),
        JSON.stringify,
        access,
        undefined,
        undefined,
        undefined,
        undefined,
        tasks,
        async () => authorized ? access() : null,
      )
      expect(tool?.validate({ command: 'pwd', idle_timeout_seconds: 2 }).success).toBe(false)
      // 同一参数按执行方式限制最长时限。
      expect(tool?.validate({ command: 'pwd', background: true, timeout: 7201 }).success).toBe(false)
      expect(tool?.validate({ command: 'pwd', background: true, timeout: 7200 }).success).toBe(true)
      expect(tool?.validate({ command: 'pwd', timeout: 1801 }).success).toBe(false)
      expect(tool?.validate({ command: 'pwd', timeout: 1800 }).success).toBe(true)
      for (const [index, command] of ['echo background-ok', 'sleep 4'].entries()) {
        const input = { command, background: true, timeout: index ? 1 : 8 }
        const result = await tool!.execute(
          input,
          {
            identity,
            signal,
            roundId: 'r',
            resolution: null,
            async execute() {
              throw new Error()
            },
          },
          { id: 'call' + index, name: 'shell', input },
        )
        expect(result).toMatchObject({ successful: true })
        const id = result.kind === 'completed' && (result.value as { task_id: string }).task_id
        await expect
          .poll(() => tasks.query(identity, { action: 'status', task_id: id }), { timeout: 10000 })
          .toMatchObject({ status: index ? 'timed_out' : 'succeeded' })
        if (!index)
          expect(await tasks.query(identity, { action: 'logs', task_id: id })).toMatchObject({
            content: 'background-ok\n',
          })
      }
      const submit = async (id: string) => {
        const input = { command: 'sleep 2', background: true, timeout: 10 }
        return tool!.execute(
          input,
          {
            identity,
            signal,
            roundId: 'r',
            resolution: null,
            async execute() {
              throw new Error()
            },
          },
          { id, name: 'shell', input },
        )
      }
      const ids: string[] = []
      for (const key of ['a', 'b', 'c']) {
        const result = await submit(key)
        if (result.kind !== 'completed' || !result.successful) throw Error('启动失败')
        ids.push((result.value as { task_id: string }).task_id)
      }
      const state = (task_id: string) => tasks.query(identity, { action: 'status', task_id })
      await expect.poll(() => Promise.all(ids.map(state))).toMatchObject(ids.map(() => ({ status: 'running' })))
      expect(await submit('d')).toMatchObject({ successful: false })
      expect(await tasks.query(identity, { action: 'cancel', task_id: ids[0] })).toMatchObject({ status: 'cancelled' })
      await expect
        .poll(() => Promise.all(ids.slice(1).map(state)), { timeout: 8000 })
        .toMatchObject([{ status: 'succeeded' }, { status: 'succeeded' }])
      const revoked = await submit('revoked')
      if (revoked.kind !== 'completed' || !revoked.successful) throw Error('启动失败')
      const revokedId = (revoked.value as { task_id: string }).task_id
      await expect.poll(() => state(revokedId)).toMatchObject({ status: 'running' })
      authorized = false
      await expect.poll(() => state(revokedId), { timeout: 4000 }).toMatchObject({ status: 'failed' })
    } finally {
      await tasks.close()
      await runtime.close()
      await rm(dir, { recursive: true, force: true })
    }
  },
  20000,
)
