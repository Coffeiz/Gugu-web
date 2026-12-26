import { randomUUID } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { sampleShell, shellActivity } from '@gugu/sandbox/activity'
import type { Database } from '../../../data/schema.js'
import type { RunIdentity, ToolResult } from '../../models.js'
import { createAgentRunCodec } from '../../run/codec.js'
import { createAgentInbox } from '../../subagent/inbox.js'
import { ShellLog, readLog } from './log.js'
import { ShellWatchdog, quietSeconds } from './watchdog.js'
import { z } from 'zod'

export const taskQuery = z
  .object({
    action: z.enum(['list', 'status', 'logs', 'cancel']),
    task_id: z
      .string()
      .regex(/^bg_[a-f0-9-]{36}$/)
      .optional(),
    stream: z.enum(['stdout', 'stderr', 'both']).optional(),
    offset: z.number().int().nonnegative().optional(),
    tail_chars: z.number().int().min(1).max(20000).optional(),
  })
  .strict()
  .refine((q) => (q.action === 'list' ? !q.task_id : !!q.task_id))
type Db = Kysely<Database>
type Session = Pick<RunIdentity, 'ownerId' | 'sessionId'>
type Row = {
  id: string
  user_id: string
  session_id: string
  run_id: string
  tool_call_id: string
  description: string
  status: string
  started_at: number | null
  finished_at: number | null
  last_output_at: number | null
  max_runtime_seconds: number
  termination_reason: string | null
  exit_code: number | null
  log_ref: string | null
  truncated: number
  signal: string | null
}
type End = 'failed' | 'succeeded' | 'interrupted' | 'timed_out' | 'cancelled' | 'stalled'
type Live = {
  log: ShellLog
  started: number | null
  last: number | null
  watch?: ShellWatchdog
  stop(reason: End): void
  done: Promise<void>
}
const iso = (value: number | null) => (value == null ? null : new Date(Number(value)).toISOString())
const where = (who: Session) => sql`user_id=${who.ownerId} AND session_id=${who.sessionId}`
const active = sql`status IN ('queued','running')`
const failure = (error: string): ToolResult => ({
  kind: 'completed',
  successful: false,
  executed: false,
  mutated: false,
  value: { error },
})

export class BackgroundShell {
  private live = new Map<string, Live>()
  private codec
  private inbox
  private timer?: NodeJS.Timeout
  private closing = false
  constructor(
    private db: Db,
    secret: string,
    private wake: (who: RunIdentity) => void | Promise<void>,
  ) {
    this.codec = createAgentRunCodec(secret)
    this.inbox = createAgentInbox(db, secret)
  }
  // 包括排队、运行和终态回执提交期间，防止开发热重载提前关闭宿主。
  hasLiveTasks() {
    return this.live.size > 0
  }
  async recover(owner?: string) {
    const cutoff = Date.now() - 90_000
    const { rows } = await sql<Row>`SELECT id,user_id,session_id,run_id,started_at FROM agent_background_tasks
      WHERE ${active} AND heartbeat_at < ${cutoff} ${owner ? sql`AND user_id=${owner}` : sql``}`.execute(this.db)
    for (const r of rows) {
      if (!this.live.has(r.id))
        await this.finish(
          { ownerId: r.user_id, sessionId: r.session_id, runId: r.run_id },
          r.id,
          'interrupted',
          null,
          cutoff,
        )
    }
  }
  async startRecovery(owner?: string) {
    if (this.timer || this.closing) return
    await this.recover(owner)
    if (!this.closing) this.timer = setInterval(() => void this.recover(owner).catch(() => {}), 30_000).unref()
  }
  async close() {
    this.closing = true
    clearInterval(this.timer)
    for (const task of this.live.values()) task.stop('interrupted')
    await Promise.allSettled([...this.live.values()].map((task) => task.done))
  }
  private async finish(who: RunIdentity, id: string, status: End, exit: number | null, cutoff?: number) {
    const now = Date.now()
    const task = this.live.get(id)
    const reason =
      status === 'stalled'
        ? 'idle_timeout'
        : status === 'timed_out'
          ? 'max_runtime'
          : status === 'interrupted'
            ? 'host_restart'
            : status === 'succeeded'
              ? null
              : status
    const encrypted = task ? this.codec.encryptContinuation(who, id, task.log.snapshot()) : null
    const ref = encrypted ? Buffer.concat([encrypted.nonce, encrypted.payload]).toString('base64') : null
    const committed = await this.db.transaction().execute(async (tx) => {
      const {
        rows: [row],
      } = await sql<Row>`UPDATE agent_background_tasks SET slot=NULL,status=${status},finished_at=${now},
        exit_code=${exit},termination_reason=${reason},log_ref=${ref},log_bytes=${task?.log.bytes ?? 0},
        truncated=${task?.log.truncated ? 1 : 0},last_output_at=${task?.last ?? null},inbox_delivered=1
        WHERE ${where(who)} AND id=${id} AND run_id=${who.runId} AND ${active}
        ${cutoff === undefined ? sql`` : sql`AND heartbeat_at < ${cutoff}`} RETURNING started_at`.execute(tx)
      if (!row) return false
      await this.inbox.enqueueShell(tx, who, {
        task_id: id,
        status,
        exit_code: exit,
        termination_reason: reason,
        elapsed_ms: row.started_at ? Math.max(0, now - Number(row.started_at)) : 0,
      })
      return true
    })
    if (committed) await this.wake(who)
  }
  async launch(
    who: RunIdentity,
    call: string,
    input: { description?: string | undefined; max_runtime_seconds?: number | undefined },
    scope: 'system' | 'sandbox',
    run: (signal: AbortSignal, seconds: number) => Promise<ToolResult>,
  ): Promise<ToolResult> {
    if (this.closing) return failure('宿主正在退出')
    const id = 'bg_' + randomUUID()
    const seconds = input.max_runtime_seconds ?? 3600
    const description =
      input.description &&
      !/(?:password|secret|token|api ?key|bearer|密码|密钥)/iu.test(input.description) &&
      /^[\p{L}\p{N} ，。；、（）]{1,80}$/u.test(input.description)
        ? input.description
        : '后台 Shell'
    const now = Date.now()
    const inserted = await this.db.transaction().execute(async (tx) => {
      // 每个用户仅有三个活动槽位，唯一约束也阻止同一调用重复拉起。
      for (let attempt = 0; attempt < 3; attempt++) {
        const { rows } = await sql`INSERT INTO agent_background_tasks
        (id,user_id,session_id,run_id,tool_call_id,description,scope,status,created_at,heartbeat_at,max_runtime_seconds,idle_timeout_seconds,slot)
        SELECT ${id},${who.ownerId},${who.sessionId},${who.runId},${call},${description},${scope},'queued',${now},${now},${seconds},${quietSeconds},candidate.slot
        FROM (SELECT 1 AS slot UNION ALL SELECT 2 UNION ALL SELECT 3) candidate
        WHERE NOT EXISTS (SELECT 1 FROM agent_background_tasks WHERE user_id=${who.ownerId} AND slot=candidate.slot)
          AND (SELECT count(*) FROM agent_background_tasks WHERE user_id=${who.ownerId} AND ${active}) < 3
        ORDER BY candidate.slot LIMIT 1
        ON CONFLICT DO NOTHING RETURNING id`.execute(tx)
        if (rows.length) return true
      }
      return false
    })
    if (!inserted) return failure('后台任务已提交或并发已达上限')
    const controller = new AbortController()
    let reason: End | undefined
    let timer: NodeJS.Timeout | undefined
    let pid = 0,
      unit: string | undefined
    let started = Promise.resolve()
    const task: Live = {
      log: new ShellLog(),
      started: null,
      last: null,
      done: Promise.resolve(),
      stop(value) {
        if (!reason) {
          reason = value
          controller.abort()
        }
      },
    }
    this.live.set(id, task)
    let sampling: NodeJS.Timeout | undefined
    let settled = false
    const scheduleSample = () => {
      if (settled || reason || !task.watch) return
      sampling = setTimeout(
        async () => {
          if (!task.watch || settled || reason) return
          const end = await task.watch.check(performance.now(), () => sampleShell(pid, unit))
          if (settled || reason) return
          if (end) task.stop(end)
          else scheduleSample()
        },
        Math.ceil(task.watch.delay(performance.now())),
      )
      sampling.unref()
    }
    let checking = false
    const heartbeat = setInterval(async () => {
      if (checking || reason) return
      checking = true
      try {
        const { rows } =
          await sql`UPDATE agent_background_tasks SET heartbeat_at=${Date.now()},last_output_at=${task.last}
          WHERE ${where(who)} AND id=${id} AND ${active} RETURNING id`.execute(this.db)
        if (!rows.length) task.stop('interrupted')
      } catch {
        task.stop('interrupted')
      } finally {
        checking = false
      }
    }, 30_000).unref()
    if (this.closing) task.stop('interrupted')
    task.done = (async () => {
      let exit: number | null = null
      let status: End = 'failed'
      try {
        const result = await shellActivity.run(
          {
            start: (processId, service) => {
              pid = processId ?? 0
              unit = service
              task.started = Date.now()
              task.watch = new ShellWatchdog(performance.now(), seconds)
              scheduleSample()
              timer = setTimeout(() => task.stop('timed_out'), seconds * 1000)
              started =
                sql`UPDATE agent_background_tasks SET status='running',pid=${pid || null},started_at=${task.started}
              WHERE ${where(who)} AND id=${id} AND status='queued'`
                  .execute(this.db)
                  .then(
                    () => {},
                    () => task.stop('interrupted'),
                  )
            },
            output(stream, chunk) {
              if (!chunk.length) return
              task.last = Date.now()
              task.watch?.output(performance.now())
              task.log.append(stream, chunk)
            },
          },
          run,
          controller.signal,
          seconds,
        )
        if (result.kind === 'completed') {
          const value = result.value
          if (value && typeof value === 'object' && !Array.isArray(value)) {
            if ('exit_code' in value && typeof value.exit_code === 'number') exit = value.exit_code
            if ('timed_out' in value && value.timed_out === true) status = 'timed_out'
          }
          if (result.successful) status = 'succeeded'
        }
      } catch {
        status = 'failed'
      } finally {
        settled = true
        clearTimeout(sampling)
        clearInterval(heartbeat)
        clearTimeout(timer)
      }
      await started
      await this.finish(who, id, reason ?? status, exit)
    })()
      .catch(() => {
        /* 未提交的终态由心跳对账恢复，绝不重放命令。 */
      })
      .finally(() => this.live.delete(id))
    return {
      kind: 'completed',
      successful: true,
      executed: true,
      mutated: true,
      value: {
        task_id: id,
        status: task.started ? 'running' : 'queued',
        started_at: iso(task.started),
        description,
        max_runtime_seconds: seconds,
      },
    }
  }
  async query(who: Session, raw: unknown) {
    const input = taskQuery.parse(raw)
    const { rows } =
      await sql<Row>`SELECT id,run_id,tool_call_id,description,status,started_at,last_output_at,finished_at,
      max_runtime_seconds,termination_reason,exit_code,signal,truncated ${input.action === 'logs' ? sql`,log_ref` : sql``}
      FROM agent_background_tasks WHERE ${where(who)} ${input.task_id ? sql`AND id=${input.task_id}` : sql``}
      ORDER BY CASE WHEN ${active} THEN 0 ELSE 1 END,created_at DESC,id DESC LIMIT 51 OFFSET ${input.action === 'list' ? input.offset ?? 0 : 0}`.execute(this.db)
    const items = rows.map((r) => {
      const task = this.live.get(r.id)
      const start = task?.started ?? r.started_at
      return {
        task_id: r.id,
        run_id: r.run_id,
        tool_call_id: r.tool_call_id,
        description: r.description,
        status: r.status,
        exit_code: r.exit_code,
        signal: r.signal,
        termination_reason: r.termination_reason,
        started_at: iso(start),
        last_output_at: iso(task?.last ?? r.last_output_at),
        elapsed_ms: start ? Math.max(0, Number(r.finished_at ?? Date.now()) - Number(start)) : 0,
        truncated: task?.log.truncated ?? !!r.truncated,
        max_runtime_seconds: r.max_runtime_seconds,
        progress: task?.log.progress ?? null,
        sampling_limited: task?.watch?.limited ?? false,
      }
    })
    if (input.action === 'list') return { items: items.slice(0, 50), has_more: items.length > 50 }
    const row = rows[0]
    if (!row) return { error: '后台任务不存在' }
    const task = this.live.get(row.id)
    if (input.action === 'cancel') {
      if (!task || !['queued', 'running'].includes(row.status)) return { error: '任务已结束或当前宿主无法取消' }
      task.stop('cancelled')
      await task.done
      return this.status(who, row.id)
    }
    if (input.action !== 'logs') return items[0]!
    const data = row.log_ref ? Buffer.from(row.log_ref, 'base64') : null
    const snapshot =
      task?.log.snapshot() ??
      (data
        ? this.codec.decryptContinuation<ReturnType<ShellLog['snapshot']>>(
            { ...who, runId: row.run_id },
            row.id,
            data.subarray(0, 12),
            data.subarray(12),
          )
        : null)
    return { ...items[0], ...readLog(snapshot?.rows ?? [], input) }
  }
  private async status(who: Session, id: string): Promise<unknown> {
    return this.query(who, { action: 'status', task_id: id })
  }
}
