import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { and, asc, count, desc, eq, inArray, lt, not, sql } from 'drizzle-orm'
import { TraceRunFinishSchema, TraceImPlatformSchema, TraceRunInputSchema, type TokenUsage, type TraceRunInput } from '@loopscope/contracts'
import { artifacts, contextFragments, openDatabase, runs, sessions, spans, usage } from '@loopscope/db'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

// 桌面反思可与对话共用 session key，按 Run 的场景字段识别。
const reflectionRun = sql<boolean>`coalesce(json_extract(${runs.attributesJson}, '$.scenario') = 'reflection', 0)`

function sessionTitle(input: unknown, fallback: string): string {
  let content = record(input).user_message
  if (typeof content === 'string' && content.trimStart().startsWith('[{')) {
    try { content = JSON.parse(content) } catch { content = undefined }
  }
  if (Array.isArray(content)) {
    content = content.map(record).filter(block => block.type === 'text' || block.type === 'input_text')
      .map(block => textContent(block)).join(' ')
  }
  const title = (typeof content === 'string' ? content : fallback)
    .replace(/^【消息时间】[^\n]*\n/u, '').replace(/^【消息正文】\s*/u, '')
    .trim().split(/\r?\n/u)[0]?.trim()
  return title?.slice(0, 48) || fallback
}

function textContent(value: unknown): string {
  if (typeof value === 'string') return value
  const obj = record(value)
  for (const key of ['content', 'included', 'system_prompt', 'text']) {
    if (typeof obj[key] === 'string') return obj[key] as string
  }
  return ''
}

function numeric(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function normalizeUsage(value: unknown): TokenUsage {
  const u = record(value)
  const input = numeric(u.input)
  const output = numeric(u.output)
  const cacheRead = numeric(u.cache_read)
  const cacheWrite = numeric(u.cache_write)
  const freshInput = numeric(u.fresh_input) ?? (input !== undefined ? Math.max(input - (cacheRead ?? 0), 0) : undefined)
  const total = numeric(u.total) ?? ((input !== undefined || output !== undefined) ? (input ?? 0) + (output ?? 0) : undefined)
  const cacheRatio = numeric(u.cache_ratio) ?? (input ? (cacheRead ?? 0) / input : undefined)
  return { input, output, cache_read: cacheRead, cache_write: cacheWrite, fresh_input: freshInput, total, cache_ratio: cacheRatio }
}

function usageValues(id: string, runId: string, spanId: string | null, scope: string, value: unknown) {
  const u = normalizeUsage(value)
  if (![u.input, u.output, u.cache_read, u.cache_write, u.total].some(v => v !== undefined)) return null
  return {
    id, runId, spanId, scope,
    inputTokens: u.input == null ? null : Math.round(u.input),
    outputTokens: u.output == null ? null : Math.round(u.output),
    cacheRead: u.cache_read == null ? null : Math.round(u.cache_read),
    cacheWrite: u.cache_write == null ? null : Math.round(u.cache_write),
    freshInput: u.fresh_input == null ? null : Math.round(u.fresh_input),
    totalTokens: u.total == null ? null : Math.round(u.total),
    cacheRatio: u.cache_ratio ?? null,
    cost: null,
    currency: 'USD',
  }
}

const CONTEXT_KINDS = new Set(['context', 'file', 'memory', 'database', 'history', 'cache', 'rag'])

export class TraceStore {
  readonly connection

  constructor(databasePath: string) {
    this.connection = openDatabase(databasePath)
  }

  close() { this.connection.sqlite.close() }

  ingestRun(raw: unknown) {
    const payload = TraceRunInputSchema.parse(raw)
    const { db } = this.connection
    const desktopTitle = payload.source === 'desktop' ? payload.title?.trim() : undefined
    const title = desktopTitle || sessionTitle(payload.input, payload.title || `Session ${payload.external_session_id || payload.session_key}`)
    const ended = payload.ended_at ?? null

    db.transaction(tx => {
      // 续跑可能由另一个进程上报，同一 Run 的新快照只覆盖同 ID 的 span。
      const previous = tx.select({ raw: runs.rawJson }).from(runs)
        .where(and(eq(runs.id, payload.id), eq(runs.sessionKey, payload.session_key))).get()
      const prior = previous ? TraceRunInputSchema.safeParse(previous.raw) : undefined
      if (prior?.success && !payload.attributes.trace_capture_unavailable) {
        const combined = new Map(prior.data.spans.map(span => [span.id, span]))
        payload.started_at = Math.min(payload.started_at, prior.data.started_at)
        for (const span of payload.spans) {
          const before = combined.get(span.id)
          if (before && (span.kind === 'run' || span.kind === 'tool' && span.duration_ms == null)) {
            span.started_at = Math.min(span.started_at, before.started_at)
            if (span.kind === 'tool' && !Object.keys(record(span.input)).length) span.input = before.input
            if (span.ended_at != null && (span.kind === 'run' || before.status === 'running' || before.duration_ms != null))
              span.duration_ms = Math.max(0, (span.ended_at - span.started_at) * 1000)
          }
          combined.set(span.id, span)
        }
        payload.spans = [...combined.values()].sort((a, b) => a.started_at - b.started_at)
        if (ended != null) payload.duration_ms = Math.max(0, (ended - payload.started_at) * 1000)
      }

      tx.insert(sessions).values({
        sessionKey: payload.session_key,
        externalSessionId: payload.external_session_id,
        source: payload.source,
        title,
        createdAt: payload.started_at,
        updatedAt: ended ?? payload.started_at,
      }).onConflictDoUpdate({
        target: sessions.sessionKey,
        set: {
          externalSessionId: payload.external_session_id,
          source: payload.source,
          updatedAt: sql`max(${sessions.updatedAt}, excluded.updated_at)`,
          title: desktopTitle || sql`CASE WHEN ${sessions.title} LIKE 'Session %' OR ${sessions.title} = 'Untitled session' THEN excluded.title ELSE ${sessions.title} END`,
        },
      }).run()

      tx.insert(runs).values({
        id: payload.id,
        sessionKey: payload.session_key,
        traceId: payload.trace_id,
        status: payload.status,
        startedAt: payload.started_at,
        endedAt: ended,
        durationMs: payload.duration_ms ?? null,
        inputJson: payload.input,
        outputJson: payload.output,
        attributesJson: payload.attributes,
        usageJson: payload.usage,
        rawJson: payload,
      }).onConflictDoUpdate({
        target: runs.id,
        set: {
          sessionKey: payload.session_key,
          startedAt: payload.started_at,
          traceId: payload.trace_id,
          // 允许迟到的运行中快照更新正文，但不能把已经提交的终态改回 running。
          status: sql`CASE WHEN ${runs.endedAt} IS NOT NULL AND excluded.ended_at IS NULL THEN ${runs.status} ELSE excluded.status END`,
          endedAt: sql`CASE WHEN ${runs.endedAt} IS NOT NULL AND excluded.ended_at IS NULL THEN ${runs.endedAt} ELSE excluded.ended_at END`,
          durationMs: sql`CASE WHEN ${runs.endedAt} IS NOT NULL AND excluded.ended_at IS NULL THEN ${runs.durationMs} ELSE excluded.duration_ms END`,
          inputJson: payload.input,
          outputJson: payload.output,
          attributesJson: payload.attributes,
          usageJson: payload.usage,
          rawJson: payload,
        },
      }).run()

      if (!prior?.success) {
        tx.delete(contextFragments).where(eq(contextFragments.runId, payload.id)).run()
        tx.delete(artifacts).where(eq(artifacts.runId, payload.id)).run()
        tx.delete(usage).where(eq(usage.runId, payload.id)).run()
        tx.delete(spans).where(eq(spans.runId, payload.id)).run()
      } else {
        // 顺序参与上下文和附件标识。先删除受影响的行，再写入新顺序。
        const current = new Map(payload.spans.map((span, ordinal) => [span.id, { span, ordinal }]))
        const removedOrChanged = prior.data.spans.flatMap((span, ordinal) => {
          const next = current.get(span.id)
          return next?.ordinal === ordinal && isDeepStrictEqual(span, next.span) ? [] : [span.id]
        })
        for (let offset = 0; offset < removedOrChanged.length; offset += 500) {
          tx.delete(spans).where(and(eq(spans.runId, payload.id),
            inArray(spans.id, removedOrChanged.slice(offset, offset + 500)))).run()
        }
      }

      payload.spans.forEach((span, ordinal) => {
        if (prior?.success && isDeepStrictEqual(prior.data.spans[ordinal], span)) return
        const code = record(span.code)
        tx.insert(spans).values({
          id: span.id,
          runId: payload.id,
          parentSpanId: span.parent_span_id ?? null,
          kind: span.kind,
          name: span.name,
          status: span.status,
          startedAt: span.started_at,
          endedAt: span.ended_at ?? null,
          durationMs: span.duration_ms ?? null,
          inputJson: span.input,
          outputJson: span.output,
          attributesJson: span.attributes,
          codeJson: code,
          usageJson: record(span.usage),
          tokenImpactJson: record(span.token_impact),
          codeFile: typeof code.file === 'string' ? code.file : null,
          codeModule: typeof code.module === 'string' ? code.module : null,
          codeFunction: typeof code.function === 'string' ? code.function : null,
          codeQualname: typeof code.qualname === 'string' ? code.qualname : null,
          codeLine: numeric(code.line) == null ? null : Math.round(numeric(code.line)!),
          ordinal,
        }).run()

        const spanUsage = usageValues(`${payload.id}:span:${span.id}`, payload.id, span.id, 'span', span.usage)
        if (spanUsage) tx.insert(usage).values(spanUsage).run()

        if (CONTEXT_KINDS.has(span.kind)) {
          const content = textContent(span.output)
          const attrs = record(span.attributes)
          tx.insert(contextFragments).values({
            id: `${payload.id}:context:${ordinal}`,
            runId: payload.id,
            spanId: span.id,
            kind: span.kind,
            title: span.name,
            contentMarkdown: content,
            rawJson: span.output,
            sourceJson: { code, attributes: attrs },
            ordinal,
          }).run()

          if (span.kind === 'file' && content) {
            const sourcePath = typeof attrs.path === 'string' ? attrs.path : null
            const hash = createHash('sha256').update(content).digest('hex')
            tx.insert(artifacts).values({
              id: `${payload.id}:artifact:${ordinal}`,
              runId: payload.id,
              spanId: span.id,
              type: 'prompt_file',
              name: span.name,
              content,
              contentHash: hash,
              sourcePath,
              createdAt: span.ended_at ?? span.started_at,
            }).run()
          }
        }
      })

      if (prior?.success) tx.delete(usage).where(and(eq(usage.runId, payload.id), eq(usage.id, `${payload.id}:run`))).run()
      const runUsage = usageValues(`${payload.id}:run`, payload.id, null, 'run', payload.usage)
      if (runUsage) tx.insert(usage).values(runUsage).run()
    }, { behavior: 'immediate' })

    return { ok: true, run_id: payload.id, spans: payload.spans.length }
  }

  finishRun(raw: unknown) {
    const payload = TraceRunFinishSchema.parse(raw)
    const { db } = this.connection
    const durationMs = payload.duration_ms

    db.transaction(tx => {
      tx.insert(sessions).values({
        sessionKey: payload.session_key,
        externalSessionId: payload.external_session_id,
        source: payload.source,
        title: `Session ${payload.external_session_id || payload.session_key}`,
        createdAt: payload.started_at,
        updatedAt: payload.ended_at,
      }).onConflictDoUpdate({
        target: sessions.sessionKey,
        set: {
          externalSessionId: payload.external_session_id,
          source: payload.source,
          updatedAt: sql`max(${sessions.updatedAt}, excluded.updated_at)`,
        },
      }).run()

      // 正常情况下首个运行快照已经建好 run。这个轻量占位行也覆盖“首个大快照
      // 尚未写完就结束”的竞态，之后完整快照会补齐正文与 spans。
      tx.insert(runs).values({
        id: payload.id,
        sessionKey: payload.session_key,
        traceId: null,
        status: payload.status,
        startedAt: payload.started_at,
        endedAt: payload.ended_at,
        durationMs,
        inputJson: {},
        outputJson: {},
        attributesJson: {},
        usageJson: {},
        rawJson: payload,
      }).onConflictDoUpdate({
        target: runs.id,
        set: {
          sessionKey: payload.session_key,
          status: sql`CASE WHEN ${runs.endedAt} IS NULL THEN excluded.status ELSE ${runs.status} END`,
          endedAt: sql`coalesce(${runs.endedAt}, excluded.ended_at)`,
          durationMs: sql`coalesce(${runs.durationMs}, excluded.duration_ms)`,
        },
      }).run()
    }, { behavior: 'immediate' })

    return { ok: true, run_id: payload.id }
  }

  listSessions() {
    const rows = this.connection.db
      .select({
        sessionKey: sessions.sessionKey,
        externalSessionId: sessions.externalSessionId,
        source: sessions.source,
        title: sessions.title,
        createdAt: sessions.createdAt,
        updatedAt: sessions.updatedAt,
        runCount: count(runs.id),
        errorCount: sql<number>`coalesce(sum(case when ${runs.status} = 'error' then 1 else 0 end), 0)`,
      })
      .from(sessions)
      .innerJoin(runs, and(eq(runs.sessionKey, sessions.sessionKey), not(reflectionRun)))
      .where(sql`${sessions.source} <> 'reflection'`)
      .groupBy(sessions.sessionKey)
      .orderBy(sql`${sessions.updatedAt} desc`)
      .all()
    return rows.map(row => {
      const latest = this.connection.db.select({ attributes: runs.attributesJson }).from(runs)
        .where(and(eq(runs.sessionKey, row.sessionKey), not(reflectionRun))).orderBy(desc(runs.startedAt)).get()
      const attributes = record(latest?.attributes)
      const subagent = record(attributes.subagent_trace)
      const platform = TraceImPlatformSchema.safeParse(attributes.im_platform)
      return ({
      session_key: row.sessionKey,
      external_session_id: row.externalSessionId ?? '',
      source: row.source,
      ...(platform.success ? { im_platform: platform.data } : {}),
      title: row.title.startsWith('[{')
        ? sessionTitle(this.connection.db.select({ input: runs.inputJson }).from(runs)
          .where(and(eq(runs.sessionKey, row.sessionKey), not(reflectionRun))).orderBy(desc(runs.startedAt)).get()?.input,
          `Session ${row.externalSessionId ?? row.sessionKey}`)
        : row.title,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      run_count: Number(row.runCount ?? 0),
      error_count: Number(row.errorCount ?? 0),
      ...(typeof subagent.parent_session_id === 'string' ? {
        parent_session_id: subagent.parent_session_id,
        parent_run_id: typeof subagent.parent_run_id === 'string' ? subagent.parent_run_id : '',
        child_id: typeof subagent.child_id === 'string' ? subagent.child_id : '',
        ...(typeof subagent.agent_id === 'string' ? { agent_id: subagent.agent_id } : {}),
      } : {}),
    })})
  }

  listRuns(sessionKey: string, options: { limit?: number; before?: number } = {}) {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 20), 1), 100)
    const condition = and(eq(runs.sessionKey, sessionKey), not(reflectionRun),
      options.before == null ? undefined : lt(runs.startedAt, options.before))
    // 原始载荷可能远大于摘要字段；列表响应不会返回 raw_json，因此查询时也不要读取它。
    const rows = this.connection.db.select({
      id: runs.id,
      sessionKey: runs.sessionKey,
      traceId: runs.traceId,
      status: runs.status,
      startedAt: runs.startedAt,
      endedAt: runs.endedAt,
      durationMs: runs.durationMs,
      inputJson: runs.inputJson,
      outputJson: runs.outputJson,
      attributesJson: runs.attributesJson,
      usageJson: runs.usageJson,
    }).from(runs).where(condition)
      .orderBy(desc(runs.startedAt)).limit(limit).all()
    // Run 列表统一按最新到最旧返回，前端默认展示最新 Run，向上滚动再加载历史。
    return rows.map(row => this.runApi(row))
  }

  listReflectionRuns(options: { limit?: number; before?: number } = {}) {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 50), 1), 100)
    const conditions = [sql`(${sessions.source} = 'reflection' OR ${reflectionRun})`]
    if (options.before != null) conditions.push(lt(runs.startedAt, options.before))
    const rows = this.connection.db.select({
      run: {
        id: runs.id,
        sessionKey: runs.sessionKey,
        traceId: runs.traceId,
        status: runs.status,
        startedAt: runs.startedAt,
        endedAt: runs.endedAt,
        durationMs: runs.durationMs,
        inputJson: runs.inputJson,
        outputJson: runs.outputJson,
        attributesJson: runs.attributesJson,
        usageJson: runs.usageJson,
      },
    })
      .from(runs)
      .innerJoin(sessions, eq(runs.sessionKey, sessions.sessionKey))
      .where(and(...conditions))
      .orderBy(desc(runs.startedAt))
      .limit(limit)
      .all()
    const ids = rows.map(row => row.run.id)
    const reflectionInputs = ids.length
      ? this.connection.db.select({ runId: spans.runId, input: spans.inputJson })
        .from(spans).where(inArray(spans.runId, ids)).all()
      : []
    const sampleByRun = new Map<string, Record<string, unknown>>()
    for (const item of reflectionInputs) {
      const sample = record(item.input).reflection_cache_probe
      if (sample && typeof sample === 'object' && !Array.isArray(sample)) {
        sampleByRun.set(item.runId, sample as Record<string, unknown>)
      }
    }
    return rows.map(row => {
      const api = this.runApi(row.run)
      const attributes = record(api.attributes)
      if (!attributes.reflection_cache_probe && sampleByRun.has(row.run.id)) {
        return { ...api, attributes: { ...attributes, reflection_cache_probe: sampleByRun.get(row.run.id) } }
      }
      return api
    })
  }

  getRun(runId: string, includeSpans = true) {
    const run = this.connection.db.select().from(runs).where(eq(runs.id, runId)).get()
    if (!run) return null
    if (!includeSpans) return this.runApi(run)
    const spanRows = this.connection.db.select().from(spans).where(eq(spans.runId, runId)).orderBy(asc(spans.ordinal)).all()
    return { ...this.runApi(run), spans: spanRows.map(row => this.spanApi(row)) }
  }

  listSpans(runId: string, options: { limit?: number; offset?: number } = {}) {
    const exists = this.connection.db.select({ id: runs.id }).from(runs).where(eq(runs.id, runId)).get()
    if (!exists) return null
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 100), 1), 200)
    const offset = Math.max(Math.trunc(options.offset ?? 0), 0)
    const rows = this.connection.db.select().from(spans).where(eq(spans.runId, runId))
      .orderBy(asc(spans.ordinal)).limit(limit + 1).offset(offset).all()
    return {
      items: rows.slice(0, limit).map(row => this.spanApi(row)),
      offset,
      limit,
      hasMore: rows.length > limit,
    }
  }

  listContext(runId: string) {
    return this.connection.db.select().from(contextFragments).where(eq(contextFragments.runId, runId)).orderBy(asc(contextFragments.ordinal)).all().map(row => ({
      id: row.id, run_id: row.runId, span_id: row.spanId, kind: row.kind, title: row.title,
      content_markdown: row.contentMarkdown, raw: row.rawJson, token_count: row.tokenCount,
      source: row.sourceJson, ordinal: row.ordinal,
    }))
  }

  listUsage(runId: string) {
    return this.connection.db.select().from(usage).where(eq(usage.runId, runId)).all().map(row => ({
      id: row.id, run_id: row.runId, span_id: row.spanId, scope: row.scope,
      input: row.inputTokens, output: row.outputTokens, cache_read: row.cacheRead,
      cache_write: row.cacheWrite, fresh_input: row.freshInput, total: row.totalTokens,
      cache_ratio: row.cacheRatio, cost: row.cost, currency: row.currency,
    }))
  }

  private runApi(row: Pick<typeof runs.$inferSelect,
    'id' | 'sessionKey' | 'traceId' | 'status' | 'startedAt' | 'endedAt' | 'durationMs'
    | 'inputJson' | 'outputJson' | 'attributesJson' | 'usageJson'>) {
    return {
      id: row.id,
      session_key: row.sessionKey,
      trace_id: row.traceId ?? '',
      status: row.status,
      started_at: row.startedAt,
      ended_at: row.endedAt,
      duration_ms: row.durationMs,
      input: row.inputJson,
      output: row.outputJson,
      attributes: row.attributesJson,
      usage: row.usageJson,
    }
  }

  private spanApi(row: typeof spans.$inferSelect) {
    const storedCode = record(row.codeJson)
    const code = {
      ...storedCode,
      ...(row.codeFile ? { file: row.codeFile } : {}),
      ...(row.codeModule ? { module: row.codeModule } : {}),
      ...(row.codeFunction ? { function: row.codeFunction } : {}),
      ...(row.codeQualname ? { qualname: row.codeQualname } : {}),
      ...(row.codeLine != null ? { line: row.codeLine } : {}),
    }
    return {
      id: row.id,
      run_id: row.runId,
      parent_span_id: row.parentSpanId,
      kind: row.kind,
      name: row.name,
      status: row.status,
      started_at: row.startedAt,
      ended_at: row.endedAt,
      duration_ms: row.durationMs,
      input: row.inputJson,
      output: row.outputJson,
      attributes: row.attributesJson,
      code,
      usage: row.usageJson,
      token_impact: row.tokenImpactJson,
      ordinal: row.ordinal,
    }
  }
}
