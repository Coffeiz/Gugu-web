import { dataContext } from '@gugu/core/contracts'
import { createDesktopChatAttachmentStore } from '@gugu/core/host/tools'
import { desktopFiles } from '../src/main/modules/files/ipc.js'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { createUserSkillBundle, listUserSkillBundles } from '@gugu/core/skills'
import { loadSqliteAgentRunSecret } from '@gugu/core/agent'
import { desktopFileReferenceKey } from '@gugu/core/host/sessions'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { createDesktopContinuationStore } from '@gugu/core/host/storage'
import { anthropicRequest } from '@gugu/model-gateway/providers/anthropic/driver'
import { prepareAnthropicCache } from '@gugu/model-gateway/providers/cache'
import type { JsonObject } from '@gugu/model-gateway/providers'
import { minimaxPolicy } from '@gugu/model-gateway/providers'
import { createServer, type Server } from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from '../../../packages/core/node_modules/kysely/dist/index.js'
import { initializeSqlite, openSqliteRuntime } from '@gugu/core/data'
import { createDesktopAgentRuns } from '../.tools/agent/runtime.mjs'
import { admitDesktopImEvent, prepareDesktopImEvent, recordDesktopImGroupMessage } from '@gugu/core/host/im'
import { resolveImActor } from '@gugu/core/im/access'
import { createDesktopLoopScope } from '@gugu/core/host/storage'
import { createDesktopProjectUndoAdapter } from '@gugu/core/host/storage'
import { createRuntimeUndoTransactionPort, createUndoStateMachine } from '@gugu/core/undo'
import { desktopScheduleImConnection, type DesktopScheduleImTarget } from '@gugu/core/host/tasks'
import { createDesktopMemoryFiles } from '@gugu/core/agent/memory/desktop-files'
import { readSqliteAgentMemory } from '@gugu/core/host/memory'
import { createSqlAgentPendingQueue } from '@gugu/core/agent-sessions'
import { createSqliteAgentAdmission } from '@gugu/core/host/run'
import { createSqliteAgentRunLeasePort, createSqliteAgentRunStore } from '@gugu/core/agent'
import type { CanonicalRunContext, RunCheckpoint } from '@gugu/core/agent'
import { createDesktopAgentSession, manageDesktopSessionShellMode, listDesktopAgentSessions, readDesktopAgentHistoryPage } from '@gugu/core/host/sessions'
import { createFirstTurnTitleWriter } from '@gugu/core/agent'
import { createDesktopAgentEventReader } from '@gugu/core/host/storage'
import { stableJson } from '@gugu/core/agent'
import { createLocalPreferenceTextFiles } from '@gugu/core/host/preferences'
import { desktopAgentPreference } from '@gugu/core/host/preferences'
import { createDesktopAppearanceService } from '@gugu/core/host/preferences'
import { createKyselyPreferenceDocumentStore } from '@gugu/core/host/preferences'
import { closeHttpServer } from './support/http-server.js'

describe('Desktop Agent Run 真实本机 Provider 接线', () => {
  const cleanups: Array<() => Promise<void>> = []
  afterEach(async () => { await Promise.all(cleanups.splice(0).map(cleanup => cleanup())) })

  it('桌面运行跨过 46 轮后仍可切换会话并从中间游标补读', { timeout: 60_000 }, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-long-run-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    let closeRuns = async () => {}
    cleanups.push(async () => {
      try { await closeRuns() } finally {
        await runtime.close()
        await rm(directory, { recursive: true, force: true })
      }
    })
    let round = 0
    let releaseProvider!: () => void
    const paused = new Promise<void>(resolve => { releaseProvider = resolve })
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!body.stream) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content: '合成长任务' }, finish_reason: 'stop' }] }))
        return
      }
      const current = ++round
      if (current === 47) await paused
      const done = current >= 50
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const send = (delta: object, finish_reason: string | null = null) =>
        response.write(`data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`)
      send({ content: `第 ${current} 轮合成正文。` })
      if (!done) send({ tool_calls: [{ index: 0, id: `time-${current}`, type: 'function',
        function: { name: 'call_tool', arguments: JSON.stringify({ tool_name: 'get_current_time', arguments: {} }) } }] })
      send({}, done ? 'stop' : 'tool_calls')
      response.end('data: [DONE]\n\n')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    cleanups.push(async () => { releaseProvider(); await closeHttpServer(server) })
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async method => {
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.log.append') return null
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.im.authorizeGroupTool') return false
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method === 'agent.media.imageGeneration') return null
      if (method.endsWith('.available')) return false
      throw new Error('未预期的宿主请求')
    })
    closeRuns = () => runs.close()
    const [session, other] = await runtime.db.transaction().execute(async tx => [
      await createDesktopAgentSession(tx, ownerId, '合成长任务'),
      await createDesktopAgentSession(tx, ownerId, '另一个合成会话', '合成历史消息'),
    ])
    const { run_id: runId } = await runs.start(session.id, '连续执行合成查询', 'synthetic-long-run', {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
    })
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    try {
      await expect.poll(() => round, { timeout: 45_000 }).toBe(47)
      const [active, history, projects, appearance] = await Promise.all([
        read(session.id, runId, 0, true),
        readDesktopAgentHistoryPage(runtime.db, ownerId, other.id, undefined,
          () => loadSqliteAgentRunSecret(runtime.db, path)),
        runtime.transaction(dataContext(ownerId), data => data.projects.list()),
        createDesktopAppearanceService(createKyselyPreferenceDocumentStore(runtime.db, 'sqlite')).get(ownerId),
      ])
      expect(active.status).toBe('running')
      expect(history.messages).toContainEqual(expect.objectContaining({ text: '合成历史消息' }))
      expect(projects).toEqual([])
      expect(appearance).toEqual(expect.any(Object))
      const resumed = await read(session.id, runId, active.cursor - 3)
      expect(resumed.cursor).toBe(active.cursor)
      expect(resumed.events).toContainEqual(expect.objectContaining({ type: 'round_start', round_id: `${runId}:47` }))
      releaseProvider()
      await expect.poll(async () => (await read(session.id, runId, 0, true)).status, { timeout: 10_000 }).toBe('completed')
      expect(round).toBe(50)
      expect(JSON.stringify(await readDesktopAgentHistoryPage(runtime.db, ownerId, session.id, undefined,
        () => loadSqliteAgentRunSecret(runtime.db, path)))).toContain('第 50 轮合成正文。')
    } finally { releaseProvider() }
  })

  it('桌面跨会话发送不设确认门，字符串 ID 直接投递，重复内容只投递一次', { timeout: 25_000 }, async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-session-send-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const [source, target] = await runtime.db.transaction().execute(async tx => [
      await createDesktopAgentSession(tx, ownerId, '合成发送方'),
      await createDesktopAgentSession(tx, ownerId, '合成接收方'),
    ])
    const privateTarget = { platform: 'qq', chatType: 'c2c', botId: 'synthetic-bot', boundUserId: 'synthetic-owner', recipient: 'synthetic-owner' } as const
    const connectionId = desktopScheduleImConnection(privateTarget)
    await sql`UPDATE agent_sessions SET chat_type='c2c' WHERE id=${target.id}`.execute(runtime.db)
    await sql`INSERT INTO desktop_im_sessions(owner_id,platform,connection_id,session_id)
      VALUES(${ownerId.replaceAll('-', '')},'qq',${connectionId},${target.id})`.execute(runtime.db)
    const outbound: unknown[] = []
    let sourceRounds = 0
    let received = ''
    const debug: unknown[] = []
    const provider = createServer(async (request, response) => {
      const body = Buffer.concat(await Array.fromAsync(request)).toString('utf8')
      const isTarget = body.includes('<<<GUGU_AGENT_MESSAGE_BEGIN>>>')
      if (isTarget) received = body
      const round = isTarget ? 0 : ++sourceRounds
      const tool = round === 1
        ? { name: 'search_tools', arguments: JSON.stringify({ names: ['session_send'] }) }
        : (round === 2 || round === 3) ? { name: 'call_tool', arguments: JSON.stringify({
          tool_name: 'session_send', arguments: { session_id: round === 2 ? String(target.id) : target.id, message: '合成跨会话正文' },
        }) } : undefined
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const delta = tool ? { tool_calls: [{ index: 0, id: `session-send-${round}`, type: 'function', function: tool }] }
        : { content: isTarget ? '已处理合成消息' : '已提交合成消息' }
      response.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: tool ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
    await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve))
    const address = provider.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const config = {
      provider: 'local' as const, api_format: 'openai' as const, base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 128_000, max_tokens: 512, web_search_enabled: false,
    }
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params) => {
      debug.push(method === 'agent.log.append' ? params.line : method)
      if (method === 'agent.schedules.im.privateTarget') return privateTarget
      if (method === 'agent.schedules.im.deliver') outbound.push(params)
      if (method === 'agent.sessions.deliveryModel') return { id: 'synthetic', config }
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method.endsWith('.available')) return false
      return null
    })
    try {
      await runs.start(source.id, '发送一条合成消息', randomUUID(), config, undefined, true)
      const prompts = async () => (await readDesktopAgentHistoryPage(runtime.db, ownerId, source.id, undefined,
        () => loadSqliteAgentRunSecret(runtime.db, path))).messages.flatMap(message => message.interactions ?? [])
      await expect.poll(async () => {
        const history = await readDesktopAgentHistoryPage(runtime.db, ownerId, target.id)
        if (history.messages.some(message => message.text === '已处理合成消息' || message.assistantTimeline?.some(event => event.text === '已处理合成消息'))) return 'ok'
        const state = await sql`SELECT dispatch,target_run_id FROM agent_session_send_receipts`.execute(runtime.db)
        return JSON.stringify({ history, state: state.rows, received: Boolean(received), debug: debug.slice(-12) })
      }, { timeout: 8_000 }).toBe('ok')
      // 发送不再产生确认提示，两次调用都由回执去重成一条消息。
      expect(await prompts()).toEqual([])
      await expect.poll(() => sourceRounds).toBeGreaterThanOrEqual(4)
      await expect.poll(() => outbound).toEqual([{ target: { platform: 'qq', chatType: 'c2c' },
        connectionId, text: '已处理合成消息' }])
      await expect.poll(async () => (await sql<{ dispatch: string }>`SELECT dispatch FROM agent_session_send_receipts
        WHERE session_id=${source.id} AND target_session_id=${target.id}`.execute(runtime.db)).rows.map(row => row.dispatch).sort())
        .toEqual(['replayed', 'started'])
      const stored = await sql<{ content_json: string }>`SELECT content_json FROM agent_messages
        WHERE session_id=${target.id} AND origin='agent'`.execute(runtime.db)
      expect(stored.rows).toHaveLength(1)
      expect(JSON.parse(stored.rows[0]!.content_json)).toEqual([
        { type: 'agent-message', from_session_id: source.id, from_session_title: '合成发送方',
          from_source: expect.toBeOneOf([null, 'web']), from_message_id: expect.any(Number), sent_at: expect.any(String) },
        { type: 'text', text: '合成跨会话正文' },
      ])
      expect(received).toContain('合成跨会话正文')
      expect(received).toContain('合成发送方')
      const rows = (await readDesktopAgentHistoryPage(runtime.db, ownerId, target.id)).messages
      expect(rows.filter(message => message.agentMessage?.from_session_id === source.id)).toHaveLength(1)
    } finally {
      await runs.close()
      await new Promise<void>(resolve => provider.close(() => resolve()))
      await runtime.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('主会话发现已配置的生图工具，付费调用先进入持久确认', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-image-confirm-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    let advertisedBody = ''
    let round = 0
    let discovered = false
    const diagnostics: unknown[] = []
    const provider = createServer(async (request, response) => {
      advertisedBody = Buffer.concat(await Array.fromAsync(request)).toString('utf8')
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const first = ++round === 1
      if (!first) discovered ||= advertisedBody.includes('generate_image') && !advertisedBody.includes('"rejected":["generate_image"]')
      const tool = first ? { index: 0, id: 'synthetic-image-search', type: 'function', function: {
        name: 'search_tools', arguments: JSON.stringify({ names: ['generate_image'] }),
      } } : { index: 0, id: 'synthetic-image-call', type: 'function', function: { name: 'call_tool',
        arguments: JSON.stringify({ tool_name: 'generate_image', arguments: { prompt: '一艘小船', n: 2 } }) } }
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [tool] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`)
    })
    await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve))
    const address = provider.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params) => {
      diagnostics.push(method === 'agent.log.append' ? params.line : method)
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.im.authorizeGroupTool') return false
      if (method === 'agent.media.imageGeneration') return { apiKey: 'synthetic-image-key', baseUrl: 'https://api.minimax.cn', version: 'test-version' }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method.endsWith('.available')) return false
      return null
    })
    try {
      const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成生图会话'))
      const { run_id: runId } = await runs.start(session.id, '生成两张合成图片', randomUUID(), {
        provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
        api_key: '', model: 'synthetic', context_tokens: 128_000, max_tokens: 512, web_search_enabled: false,
      }, undefined, true)
      const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
      await expect.poll(async () => {
        const state = await read(session.id, runId, 0, true)
        return state.status === 'waiting' ? 'waiting' : JSON.stringify({ status: state.status, events: state.events.slice(-6), diagnostics: diagnostics.slice(-10), providerReached: Boolean(advertisedBody) })
      }, { timeout: 4_000 }).toBe('waiting')
      const prompts = await sql<{ body: string }>`SELECT body FROM interaction_prompts WHERE session_id=${session.id}`.execute(runtime.db)
      expect(prompts.rows).toContainEqual({ body: '将向 MiniMax 发送 0 张参考图并请求生成 2 张图片，可能产生费用' })
      expect(discovered).toBe(true)
      expect(advertisedBody).not.toContain('synthetic-image-key')
    } finally {
      await runs.close()
      await new Promise<void>(resolve => provider.close(() => resolve()))
      await runtime.close()
      await rm(directory, { recursive: true, force: true })
    }
  })

  it('工具执行后续轮返回 402，聊天、历史和 IM 都收到余额不足终态', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-credit-run-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    let round = 0
    const provider = createServer(async (_request, response) => {
      if (++round > 1) {
        response.writeHead(402, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ error: { code: 'insufficient_credits' } }))
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      const tool = { index: 0, id: 'credit-test-tool', type: 'function', function: { name: 'call_tool',
        arguments: JSON.stringify({ tool_name: 'get_current_time', arguments: {} }) } }
      response.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [tool] }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`)
    })
    await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve))
    const address = provider.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async method => {
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.log.append') return null
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method === 'agent.media.imageGeneration') return null
      if (method.endsWith('.available')) return false
      throw new Error('未预期的宿主请求')
    })
    cleanups.push(async () => {
      await runs.close()
      await runtime.close()
      await new Promise<void>(resolve => provider.close(() => resolve()))
      await rm(directory, { recursive: true, force: true })
    })
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成积分耗尽'))
    const { run_id: runId } = await runs.start(session.id, '查询时间', 'synthetic-credit-run', {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
    })
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    await expect.poll(async () => (await read(session.id, runId, 0, true)).status, { timeout: 10_000 }).toBe('failed')
    expect(round).toBe(2)
    const chat = await read(session.id, runId, 0)
    expect(chat.events).toContainEqual(expect.objectContaining({ type: 'tool_done', name: 'get_current_time' }))
    const outcome = expect.objectContaining({ status: 'failed', runId, errorCode: 'insufficient_credits' })
    expect(chat.events.slice(-2)).toEqual([
      expect.objectContaining({ type: 'error', run_outcome: outcome }),
      expect.objectContaining({ type: 'done', run_id: runId }),
    ])
    const history = await readDesktopAgentHistoryPage(runtime.db, ownerId, session.id, undefined,
      () => loadSqliteAgentRunSecret(runtime.db, path))
    expect(history.messages).toContainEqual(expect.objectContaining({ role: 'user', runOutcome: outcome }))
    for (const streaming of [true, false]) {
      const im = await read(session.id, runId, 0, false, true, streaming)
      expect(im.events.filter(event => event.type === 'im_credit_error')).toEqual([
        expect.objectContaining({ text: expect.stringContaining('咕咕云余额不足') }),
      ])
      if (streaming) {
        expect(im.events.filter(event => event.type.startsWith('im_')).slice(-2)).toEqual([
          expect.objectContaining({ type: 'im_stream', runEvent: expect.objectContaining({
            type: 'final', payload: { status: 'failed', errorCode: 'insufficient_credits' },
          }) }),
          expect.objectContaining({ type: 'im_credit_error' }),
        ])
      }
    }
  }, 15_000)

  it('桌面 Agent 发现文件技能并向模型提供目录和正文', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-skill-run-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const skill = await createUserSkillBundle(directory, ownerId, 'sample', '---\nname: 合成技能\ndescription: 整理资料\n---\n合成技能正文')
    const requests: Record<string, unknown>[] = []
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      const call = requests.length === 1
      const delta = call ? { tool_calls: [{ index: 0, id: 'skill-call', type: 'function',
        function: { name: 'use_skill', arguments: JSON.stringify({ id: 'sample' }) } }] } : { content: '完成' }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: call ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async method => {
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.log.append') return null
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method === 'agent.media.imageGeneration') return null
      if (method.endsWith('.available')) return false
      throw new Error('未预期的宿主请求')
    })
    cleanups.push(async () => { await runs.close(); await runtime.close(); await closeHttpServer(server); await rm(directory, { recursive: true, force: true }) })
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '技能验证'))
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    const { run_id: runId } = await runs.start(session.id, '使用合成技能', 'synthetic-skill', {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
    })
    await expect.poll(async () => (await read(session.id, runId, 0)).status, { timeout: 8_000 }).toBe('completed')
    const messages = requests[0]!.messages as Array<{ content: string | Array<{ text?: string }> }>
    const prompt = messages.flatMap(({ content }) => typeof content === 'string' ? [content] : content.map(part => part.text)).join('\n')
    expect(prompt).toContain('合成技能')
    expect(prompt).toContain(JSON.stringify(skill.path))
    expect(JSON.stringify(requests[1])).toContain('合成技能正文')
  })

  it('桌面 Agent 创建文件技能并接入桌面撤销', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-skill-write-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    await mkdir(join(directory, ownerId))
    const service = desktopFiles(join(directory, ownerId), { async save() { return undefined }, reveal() {}, async open() { return '' },
      async pickDirectory() { return undefined }, async trash(target) { await rm(target, { recursive: true }) } })
    const requests: Record<string, unknown>[] = []
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!body.stream) { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ choices: [{ message: { content: '标题' }, finish_reason: 'stop' }] })); return }
      requests.push(body)
      const call = requests.length === 1
      const delta = call ? { tool_calls: [{ index: 0, id: 'create-skill', type: 'function', function: { name: 'create_skill',
        arguments: JSON.stringify({ skill_name: '合成技能', description_short: '整理资料', body: '技能正文', related_tools: [] }) } }] } : { content: '完成' }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: call ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params, signal) => {
      if (method === 'agent.files.acquireSkillLock') return service.acquireAgentSkillLock(params.operationId, signal!)
      if (method === 'agent.files.releaseSkillLock') return service.releaseAgentSkillLock(params.operationId)
      if (method === 'agent.files.recordSkillHistory') return service.agentRecordSkillHistory(params)
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.log.append') return null
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method === 'agent.media.imageGeneration') return null
      if (method.endsWith('.available')) return false
      throw new Error('未预期的宿主请求')
    })
    cleanups.push(async () => { await runs.close(); await runtime.close(); await closeHttpServer(server); await rm(directory, { recursive: true, force: true }) })
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '技能验证'))
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    const { run_id: runId } = await runs.start(session.id, '创建技能', 'synthetic-write-skill', {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
    })
    await expect.poll(async () => (await read(session.id, runId, 0)).status, { timeout: 8_000 }).toBe('completed')
    const skills = await listUserSkillBundles(directory, ownerId)
    expect(skills.skills).toMatchObject([{ name: '合成技能', body: '技能正文', managed_by: 'user' }])
    expect(await service.handlers[DESKTOP_CHANNELS.files]!({ action: 'undo-trash', directoryId: 'skill-packages' })).toEqual({ changed: true })
    expect((await listUserSkillBundles(directory, ownerId)).skills).toEqual([])
    expect(await service.handlers[DESKTOP_CHANNELS.files]!({ action: 'redo-trash', directoryId: 'skill-packages' })).toEqual({ changed: true })
    expect((await listUserSkillBundles(directory, ownerId)).skills).toHaveLength(1)
  })

  it('图片随本机和 QQ 首轮请求原生发送，后续轮次按配额回放历史图片', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-inline-image-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const streams: Array<{ messages: unknown[] }> = []
    const server = createServer(async (request, response) => {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!body.stream) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content: '合成标题' }, finish_reason: 'stop' }] }))
        return
      }
      streams.push(body)
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end('data: {"choices":[{"delta":{"content":"已收到"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async method => {
      if (method === 'agent.im.authorizeGroupTool') return false
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method.endsWith('.available') || method === 'agent.log.append') return false
      throw new Error('未预期的宿主请求')
    }, undefined, undefined)
    cleanups.push(async () => {
      await runs.close()
      await runtime.close()
      await closeHttpServer(server)
      await rm(directory, { recursive: true, force: true })
    })
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2sAAAAASUVORK5CYII=', 'base64')
    const id = randomUUID().replaceAll('-', '')
    const attachmentDirectory = join(directory, '.chat_attachments')
    await mkdir(attachmentDirectory)
    await writeFile(join(attachmentDirectory, id), png)
    await createDesktopChatAttachmentStore(runtime.db).stage(ownerId, {
      attachId: id, name: '合成图片', ext: 'png', mime: 'image/png', size: png.length, voice: false,
    })
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成图片'))
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    const config = { provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', image: true, max_tokens: 512, web_search_enabled: false }
    const first = await runs.start(session.id, '看看这张图', 'synthetic-inline-image', config, undefined, false, undefined, [id])
    await expect.poll(async () => (await read(session.id, first.run_id, 0)).status, { timeout: 8_000 }).toBe('completed')
    expect(JSON.stringify(streams[0]?.messages)).toContain('data:image/png;base64,')
    const second = await runs.start(session.id, '继续', 'synthetic-inline-next', config)
    await expect.poll(async () => (await read(session.id, second.run_id, 0)).status, { timeout: 8_000 }).toBe('completed')
    expect(JSON.stringify(streams[1]?.messages)).toContain('data:image/png;base64,')

    const connection = { platform: 'qq' as const, connectionId: 'b'.repeat(64) }
    const qqId = randomUUID().replaceAll('-', '')
    await writeFile(join(attachmentDirectory, qqId), png)
    await admitDesktopImEvent(runtime.db, ownerId, {
      ...connection, eventKey: 'synthetic-qq-picture', sealedEvent: 'AQ==',
      attachments: [{ attachId: qqId, name: '群聊图片', ext: 'png', mime: 'image/png', size: png.length, voice: false }],
    })
    const qq = await prepareDesktopImEvent(runtime.db, ownerId, { ...connection, chatType: 'group', ownerPlatformUserId: 'synthetic-owner' })
    if (!qq) throw new Error('合成 QQ 收件未准备')
    const group = await runs.start(qq.sessionId, '看看群里的图', qq.clientId, config, undefined, false, undefined, [qqId], [],
      undefined, undefined, { id: 'synthetic-member', name: '小北' })
    await expect.poll(async () => (await read(qq.sessionId, group.run_id, 0)).status, { timeout: 8_000 }).toBe('completed')
    expect(JSON.stringify(streams[2]?.messages)).toContain('data:image/png;base64,')
    expect(JSON.stringify(streams[2]?.messages)).toContain('看看群里的图')

    const fallbackId = randomUUID().replaceAll('-', '')
    await writeFile(join(attachmentDirectory, fallbackId), png)
    await createDesktopChatAttachmentStore(runtime.db).stage(ownerId, {
      attachId: fallbackId, name: '合成回退图片', ext: 'png', mime: 'image/png', size: png.length, voice: false,
    })
    const fallback = await runs.start(session.id, '继续看图', 'synthetic-no-vision', { ...config, image: false },
      undefined, false, undefined, [fallbackId])
    await expect.poll(async () => (await read(session.id, fallback.run_id, 0)).status, { timeout: 8_000 }).toBe('completed')
    const fallbackMessages = JSON.stringify(streams[3]?.messages)
    expect(fallbackMessages).toContain(`attach_id=${fallbackId}`)
    expect(fallbackMessages).not.toContain('data:image/png;base64,')
  }, 30_000)

  it('remember 写入后下一个 Run 保持固定前缀，快照过期后加载新记忆', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-memory-prefix-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const rememberText = '合成偏好：使用晨间阅读记录'
    const requests: Array<{ system: unknown; tools: unknown; messages: Array<{ role: string; content: unknown }> }> = []
    const provider = createServer(async (request, response) => {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!body.stream) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ content: [{ type: 'text', text: '合成前缀回归' }], stop_reason: 'end_turn' }))
        return
      }
      requests.push(body)
      const call = requests.length === 1
      const block = call
        ? { type: 'tool_use', id: 'synthetic-remember', name: 'remember', input: { target: 'pattern', text: rememberText } }
        : { type: 'text', text: '合成回复' }
      const events = [
        { type: 'message_start', message: { role: 'assistant', content: [] } },
        { type: 'content_block_start', index: 0, content_block: block },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: call ? 'tool_use' : 'end_turn' } },
        { type: 'message_stop' },
      ]
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''))
    })
    await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve))
    const address = provider.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const loopScope = createDesktopLoopScope(process.env, runtime.db, ownerId)
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async method => {
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.log.append') return null
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method === 'agent.media.imageGeneration') return null
      if (method.endsWith('.available')) return false
      throw new Error('未预期的宿主请求')
    }, undefined, loopScope?.observation)
    cleanups.push(async () => {
      await runs.close()
      await loopScope?.close()
      await runtime.close()
      await new Promise<void>(resolve => provider.close(() => resolve()))
      await rm(directory, { recursive: true, force: true })
    })
    const preferences = createDesktopAppearanceService(createKyselyPreferenceDocumentStore(runtime.db, 'sqlite'))
    await preferences.update(ownerId, { toolInjectionMode: 'full' })
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成前缀回归'))
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    async function send(text: string, clientId: string) {
      const receipt = await runs.start(session.id, text, clientId, {
        provider: 'local', api_format: 'anthropic', base_url: `http://127.0.0.1:${address.port}/v1`,
        api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
      })
      await expect.poll(async () => (await read(session.id, receipt.run_id, 0)).status).toBe('completed')
      return receipt
    }
    function prefix(requestIndex: number) {
      const message = requests[requestIndex]?.messages.find(message => JSON.stringify(message.content).includes('[system-reminder]'))
      expect(message).toBeDefined()
      return message
    }
    const first = await send('合成记忆写入', 'synthetic-remember-run')
    const retried = await send('合成记忆写入', 'synthetic-remember-run')
    expect(retried.run_id).toBe(first.run_id)
    expect(retried.user_message_id).toBe(first.user_message_id)
    const messages = await sql`SELECT id FROM agent_messages
      WHERE session_id=${session.id} AND role='user' AND client_message_id='synthetic-remember-run'`.execute(runtime.db)
    expect(messages.rows).toEqual([{ id: first.user_message_id }])
    expect(requests).toHaveLength(2)
    const memory = await readSqliteAgentMemory(runtime.db, ownerId, '', new AbortController().signal)
    expect(memory.memory.pattern).toContain(rememberText)

    await send('合成记忆续聊', 'synthetic-next-run')
    const previous = requests[1]!
    const next = requests[2]!
    expect(next.system).toEqual(previous.system)
    expect(next.tools).toEqual(previous.tools)
    expect(JSON.stringify(next.messages.slice(0, previous.messages.length))).toBe(JSON.stringify(previous.messages))
    expect(JSON.stringify(prefix(2))).not.toContain(rememberText)

    await sql`UPDATE agent_sessions SET snapshot_expires_at='1970-01-01T00:00:00.000Z' WHERE id=${session.id}`.execute(runtime.db)
    await send('合成记忆快照重建', 'synthetic-rebuild-run')
    expect(JSON.stringify(prefix(3))).toContain(rememberText)
  })

  it('桌面简介模式搜索并调用工具，关闭运行时正常提交最终回复', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-run-shutdown-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const providerRequests: Record<string, unknown>[] = []
    const server = createServer((request, response) => {
      const chunks: Buffer[] = []
      request.on('data', chunk => chunks.push(Buffer.from(chunk)))
      request.once('end', () => {
        providerRequests.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>)
        const call = [
          { name: 'search_tools', arguments: JSON.stringify({ query: 'get_current_time' }) },
          { name: 'call_tool', arguments: JSON.stringify({ tool_name: 'get_current_time', arguments: {} }) },
          { name: 'search_tools', arguments: JSON.stringify({ query: 'send_email' }) },
        ][providerRequests.length - 1]
        const delta = call ? { tool_calls: [{ index: 0, id: `synthetic-${call.name}`, type: 'function', function: call }] }
          : { content: '收尾测试' }
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: call ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`)
      })
    })
    let shutdown: Promise<void> | undefined
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params) => {
      if (method === 'agent.tools.policy') return { disabledTools: [
        'list_trash', 'restore_item', 'permanent_delete',
      ] }
      if (method === 'agent.log.append') {
        if (providerRequests.length >= 4 && !params.diagnostic && JSON.parse(String(params.line)).event === 'agent.provider.round_result')
          shutdown ??= runs.close()
        return null
      }
      if (method === 'agent.search.deep_research.available' || method === 'agent.search.similar_image_search.available') return false
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      throw new Error('未预期的宿主请求')
    })
    cleanups.push(async () => {
      await (shutdown ?? runs.close())
      await runtime.close()
      await closeHttpServer(server)
      await rm(directory, { recursive: true, force: true })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成本机 Provider 未监听')
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '停机测试'))
    const machineTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const preferenceTimezone = machineTimezone === 'Asia/Tokyo' ? 'Asia/Shanghai' : 'Asia/Tokyo'
    await createDesktopAppearanceService(createKyselyPreferenceDocumentStore(runtime.db, 'sqlite'))
      .update(ownerId, { timezone: preferenceTimezone })
    const { run_id: runId } = await runs.start(session.id, '测试收尾', 'desktop-run-shutdown', {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
    })
    await expect.poll(() => Boolean(shutdown)).toBe(true)
    await shutdown
    const providerRequest = providerRequests.find(request => Array.isArray(request.tools))
    expect(providerRequest).toBeDefined()
    const offeredTools = Array.isArray(providerRequest?.tools) ? providerRequest.tools as Array<{ function?: { name?: string } }> : []
    const offeredNames = offeredTools.map(tool => tool.function?.name)
    expect(offeredNames).toContain('search_tools')
    expect(offeredNames).not.toContain('get_current_time')
    expect(JSON.stringify(providerRequests[1])).toContain('工具名：get_current_time')
    expect(JSON.stringify(providerRequests[3])).toContain('send_email')
    const timeReply = (providerRequests[2]?.messages as Array<{ tool_call_id?: string; content: unknown }>)
      .find(message => message.tool_call_id === 'synthetic-call_tool')
    const timeContent = Array.isArray(timeReply?.content) ? timeReply.content[0]?.text : timeReply?.content
    expect(String(timeContent)).toContain(machineTimezone)
    expect(offeredNames).not.toEqual(expect.arrayContaining([
      'list_trash', 'restore_item', 'permanent_delete', 'get_current_time',
    ]))
    expect(offeredNames.length).toBeGreaterThan(0)
    expect(JSON.stringify(providerRequest)).toContain('每批最多同时调用 5 个工具')
    expect(JSON.stringify(providerRequest)).not.toContain('回收站 0 个')
    const page = await createDesktopAgentEventReader(runtime.db, path, ownerId)(session.id, runId, 0)
    expect(page.status).toBe('completed')
    expect(page.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'tool_done', name: 'search_tools', status: 'success' }),
      expect.objectContaining({ type: 'tool_done', name: 'get_current_time', status: 'success' }),
    ]))
    expect(JSON.stringify(page.events)).toContain('收尾测试')
  })

  it('桌面定时任务复用主 Agent 工具目录与宿主 Shell，不写入会话历史', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-scheduled-run-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const ownerKey = ownerId.replaceAll('-', '')
    await createUserSkillBundle(directory, ownerId, 'schedule-format', '---\nname: 合成定时版式\ndescription: 测试定时技能\n---\n## 合成版式正文')
    await sql`INSERT INTO desktop_agent_memory(user_id,target,body)
      VALUES(${ownerKey},'profile',${JSON.stringify([{ text: '合成画像' }])})`.execute(runtime.db)
    const preferences = createKyselyPreferenceDocumentStore(runtime.db, 'sqlite')
    await createDesktopAppearanceService(preferences).update(ownerId, { locale: 'en-US', automaticModeEnabled: true })
    const memoryRoot = join(directory, 'memory')
    await mkdir(memoryRoot)
    const disk = createDesktopMemoryFiles(runtime.db, memoryRoot, ownerId)
    let groupMemoryEnabled = true
    let imEnabled = true
    let disabledTools: string[] = []
    const sent: unknown[] = []
    const requests: Record<string, unknown>[] = []
    let readScheduledSkill = true
    let shellArgs: { command: string; cwd: string; timeout: number; max_output_chars: number; scope: 'system' } | undefined
    const server = createServer(async (request, response) => {
      if (request.url === '/shell-probe') { response.end('合成联网成功'); return }
      if (request.url === '/shell-risk-probe') { response.end(process.platform === 'win32' ? "Write-Output '合成命令已执行'" : "printf '合成命令已执行'"); return }
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      requests.push(JSON.parse(Buffer.concat(chunks).toString()))
      const shellCall = shellArgs
      shellArgs = undefined
      const call = requests.length === 1
      const skillCall = readScheduledSkill ? [{ index: call ? 2 : 0, id: 'synthetic-scheduled-skill', type: 'function',
        function: { name: 'use_skill', arguments: '{"id":"schedule-format"}' } }] : []
      readScheduledSkill = false
      const delta = shellCall ? { tool_calls: [{ index: 0, id: 'synthetic-scheduled-shell', type: 'function',
        function: { name: 'shell', arguments: JSON.stringify(shellCall) } }] } : call ? { tool_calls: [{ index: 0, id: 'synthetic-create-contact', type: 'function',
        function: { name: 'create_contact', arguments: '{"name":"合成定时联系人"}' } },
        { index: 1, id: 'synthetic-discover', type: 'function',
          function: { name: 'search_tools', arguments: '{"names":["create_contact","shell"]}' } }, ...skillCall] }
        : skillCall.length ? { tool_calls: skillCall }
        : { content: requests.length === 2 ? '定时任务已创建联系人' : '定时任务已读取当前时间' }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: call || shellCall || skillCall.length ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成本机 Provider 未监听')
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method: string, params) => {
      if (method === 'agent.search.deep_research.available' || method === 'agent.search.similar_image_search.available') return false
      if (method === 'agent.tools.policy') return { disabledTools }
      if (method === 'agent.memory.resolveEmbedding') return null
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: true }
      if (method === 'agent.schedules.im.authorize') return imEnabled ? { groupMemoryEnabled } : null
      if (method === 'agent.schedules.im.deliver') { sent.push(params); return null }
      if (method === 'agent.schedules.model') return { id: 'synthetic-model', config: {
        provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
        api_key: '', model: 'synthetic-scheduled', context_tokens: 256_000, max_tokens: 512,
      } }
      throw new Error('未预期的宿主请求')
    }, disk)
    cleanups.push(async () => {
      await runs.close()
      await runtime.close()
      await closeHttpServer(server)
      await rm(directory, { recursive: true, force: true })
    })
    const result = await runs.runScheduledInstruction({
      id: '1', ownerId, name: '合成定时任务', payload: '创建测试联系人', executionMode: 'instruction',
      channels: ['web'], deliveryTargets: {}, authorizedTools: [], emailAttachmentFilePaths: [],
      workspaceId: null, filesystemGrantId: null,
    }, true, async () => {})
    expect(result).toEqual({ status: 'success', text: '定时任务已创建联系人' })
    expect(requests).toHaveLength(2)
    expect(requests[0]?.model).toBe('synthetic-scheduled')
    const prompt = JSON.stringify(requests[0]?.messages)
    expect(prompt).toContain('合成画像')
    expect(prompt).toContain('当前用户界面语言为「English」')
    expect(prompt).toContain('Telegram：已连')
    expect(prompt).toContain('合成定时版式')
    expect(prompt).toContain('先用 `use_skill` 加载相关正文')
    expect(prompt).toContain('图表与数学表达')
    expect(prompt).not.toContain('合成版式正文')
    expect(JSON.stringify(requests[1]?.messages)).toContain('合成版式正文')
    const offered = (requests[0]?.tools as Array<{ function: { name: string } }>).map(tool => tool.function.name)
    expect(offered).toEqual(expect.arrayContaining(['get_current_time', 'get_upcoming', 'list_scheduled_tasks', 'note_search', 'canvas_list', 'http_get', 'global_search', 'create_contact', 'search_tools']))
    expect(offered).toContain('shell')
    expect(requests[1]?.messages).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'tool', tool_call_id: 'synthetic-create-contact' })]))
    const discovery = (requests[1]?.messages as Array<{ tool_call_id?: string; content?: string }>)
      .find(message => message.tool_call_id === 'synthetic-discover')
    expect(discovery?.content).toContain('create_contact')
    expect(discovery?.content).toContain('shell')
    expect(await runtime.transaction(dataContext(ownerId), data => data.clients.list()))
      .toEqual([expect.objectContaining({ name: '合成定时联系人' })])
    expect((await sql`SELECT id FROM agent_sessions`.execute(runtime.db)).rows).toEqual([])

    const group: DesktopScheduleImTarget = { platform: 'qq', botId: 'synthetic-bot',
      boundUserId: 'synthetic-owner', chatType: 'group', recipient: 'synthetic-group' }
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '合成群聊'))
    await sql`UPDATE agent_sessions SET chat_type='group' WHERE id=${session.id}`.execute(runtime.db)
    await sql`INSERT INTO desktop_im_sessions(owner_id,platform,connection_id,session_id)
      VALUES(${ownerKey},'qq',${desktopScheduleImConnection(group)},${session.id})`.execute(runtime.db)
    await disk.writeImScope({ owner_user_id: ownerId, platform: 'qq', bot_id: group.botId,
      scope_type: 'group', scope_id: group.recipient }, 'summary.json', JSON.stringify({ text: '合成群概要' }))
    const copiedPrivate: DesktopScheduleImTarget = { platform: 'feishu', chatType: 'c2c' }
    const runGroup = () => runs.runScheduledInstruction({
      id: '2', ownerId, name: '合成群任务', payload: '汇报群事务', executionMode: 'instruction',
      channels: ['qq', 'feishu', 'web'], deliveryTargets: { qq: group, feishu: copiedPrivate }, authorizedTools: [], emailAttachmentFilePaths: [],
      workspaceId: null, filesystemGrantId: null,
      groupScope: { ownerId, platform: 'qq', botId: group.botId, scopeType: 'group', scopeId: group.recipient },
    }, true, async () => {})
    expect((await runGroup()).status).toBe('success')
    expect(sent).toEqual([group, copiedPrivate].map(target => ({ target, text: '定时任务已读取当前时间' })))
    expect(JSON.stringify(requests.at(-1)?.tools)).not.toMatch(/create_contact|http_get|note_search|canvas_list/u)
    const groupPrompt = JSON.stringify(requests.at(-1)?.messages)
    expect(groupPrompt).toContain('合成群概要')
    expect(groupPrompt).not.toContain('合成画像')
    expect(groupPrompt).not.toContain('当前用户界面语言为「English」')
    groupMemoryEnabled = false
    expect((await runGroup()).status).toBe('success')
    expect(JSON.stringify(requests.at(-1)?.messages)).not.toContain('合成群概要')
    expect(JSON.stringify(requests.at(-1)?.tools)).not.toContain('search_memory')
    disabledTools = ['http_get']
    const privateTarget: DesktopScheduleImTarget = { platform: 'qq', chatType: 'c2c' }
    const privateRequest = requests.length
    readScheduledSkill = true
    expect((await runs.runScheduledInstruction({
      id: '3', ownerId, name: '合成私聊任务', payload: '汇报个人事务',
      channels: ['qq'], deliveryTargets: { qq: privateTarget }, authorizedTools: [], emailAttachmentFilePaths: [],
      workspaceId: null, filesystemGrantId: null,
    }, true, async () => {})).status).toBe('success')
    expect(JSON.stringify(requests.at(-1)?.messages)).toContain('合成画像')
    const qqPrompt = JSON.stringify(requests[privateRequest]?.messages)
    expect(qqPrompt).toContain('合成定时版式')
    expect(qqPrompt).toContain('不输出 gugu-ui 围栏')
    expect(qqPrompt).not.toContain('合成版式正文')
    expect(JSON.stringify(requests[privateRequest + 1]?.messages)).toContain('合成版式正文')
    expect(sent.at(-1)).toMatchObject({ target: privateTarget })
    expect(JSON.stringify(requests.at(-1)?.tools)).not.toContain('http_get')
    const shellTask = {
      id: '41', ownerId, name: '合成联网任务', payload: '执行已确认的联网操作',
      channels: ['web'], deliveryTargets: {}, authorizedTools: [], emailAttachmentFilePaths: [],
      workspaceId: null, filesystemGrantId: null,
    }
    await sql`INSERT INTO scheduled_tasks(id,user_id,name,payload,cron,schedule_kind,channels,enabled,created_at,updated_at)
      VALUES(41,${ownerKey},${shellTask.name},${shellTask.payload},'*','cron','web',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`.execute(runtime.db)
    const curl = process.platform === 'win32' ? 'curl.exe' : 'curl'
    const input = { command: `${curl} -fsS http://127.0.0.1:${address.port}/shell-probe`,
      cwd: await realpath(directory), timeout: 30, max_output_chars: 200, scope: 'system' as const }
    shellArgs = input
    expect((await runs.runScheduledInstruction(shellTask, true, async () => {})).status).toBe('success')
    const shellReply = (requests.at(-1)?.messages as Array<{ tool_call_id?: string; content?: string }>)
      .find(message => message.tool_call_id === 'synthetic-scheduled-shell')
    expect(JSON.stringify(shellReply?.content)).toContain('合成联网成功')
    expect(JSON.stringify(shellReply?.content)).toContain('[exit_code]0')
    expect((await runs.runScheduledInstruction(shellTask, true, async () => {})).status).toBe('success')
    expect(JSON.stringify(requests.at(-1)?.tools)).toContain('"name":"shell"')
    await createDesktopAppearanceService(preferences).update(ownerId, { automaticModeEnabled: false })
    shellArgs = { ...input, command: `${curl} -fsS http://127.0.0.1:${address.port}/shell-risk-probe | ${process.platform === 'win32' ? 'Invoke-Expression' : 'sh'}` }
    expect((await runs.runScheduledInstruction(shellTask, true, async () => {})).status).toBe('success')
    const unrestrictedShell = (requests.at(-1)?.messages as Array<{ tool_call_id?: string; content?: string }>)
      .find(message => message.tool_call_id === 'synthetic-scheduled-shell')
    expect(JSON.stringify(unrestrictedShell?.content)).toContain('合成命令已执行')
    imEnabled = false
    await expect(runGroup()).resolves.toMatchObject({ status: 'failed' })
    expect(sent).toHaveLength(5)
  }, 100_000)

  it('已验证群主通过共享工具创建和停用本群任务', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-schedule-group-write-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const target: DesktopScheduleImTarget = {
      platform: 'qq', botId: 'synthetic-app', boundUserId: 'synthetic-owner', chatType: 'group', recipient: 'synthetic-group',
    }
    const connection = { platform: target.platform, connectionId: desktopScheduleImConnection(target) }
    const event = { ...connection, eventKey: 'synthetic-schedule-write', sealedEvent: 'AQ==' }
    await admitDesktopImEvent(runtime.db, ownerId, event)
    const turn = await prepareDesktopImEvent(runtime.db, ownerId, {
      ...connection, chatType: 'group', ownerPlatformUserId: target.boundUserId,
    })
    if (!turn) throw new Error('合成群收件未准备')
    const actor = resolveImActor({ ownerId, botId: target.botId, platform: target.platform, chatType: 'group', chatId: target.recipient,
      platformUserId: target.boundUserId, botMentioned: true, mentionsOtherBot: false,
      speakers: [{ platformUserId: target.boundUserId }],
    }, () => ({ role: 'owner', allowedToolNames: [] }))
    const offered: string[][] = []
    const server = createServer(async (request, response) => {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString())
      offered.push((body.tools ?? []).map((tool: { function: { name: string } }) => tool.function.name))
      const call = offered.length === 1 ? { name: 'create_scheduled_task', arguments: JSON.stringify({
        schedule_name: '群提醒', schedule_kind: 'cron', cron: '0 9 * * *', instruction: '例会提醒',
        execution_mode: 'reminder', delivery_mode: 'current_group', channels: ['qq'],
      }) } : offered.length === 2 ? { name: 'update_scheduled_task', arguments: JSON.stringify({ task_id: 1, enabled: false }) } : null
      const delta = call ? { tool_calls: [{ index: 0, id: `schedule-${offered.length}`, type: 'function', function: call }] }
        : { content: '已管理群任务' }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: call ? 'tool_calls' : 'stop' }] })}

data: [DONE]

`)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params) => {
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.media.imageGeneration') return null
      if (method.endsWith('.available')) return false
      if (method === 'agent.log.append') return null
      if (method === 'agent.im.authorizeGroupTool') return ['list_scheduled_tasks', 'create_scheduled_task', 'update_scheduled_task'].includes(String(params?.name))
      if (method === 'agent.im.readGroupMemoryContext')
        return { actor, groupMemoryEnabled: false, groupOwnerMemoryEnabled: false, memberMemoryEnabled: false }
      if (method === 'agent.schedules.im.authorize') return { groupMemoryEnabled: false, groupHistorySearchEnabled: false }
      throw new Error('未预期的宿主请求')
    })
    cleanups.push(async () => {
      await runs.close()
      await runtime.close()
      await closeHttpServer(server)
      await rm(directory, { recursive: true, force: true })
    })
    const started = await runs.start(turn.sessionId, '管理本群提醒', turn.clientId, {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
    }, undefined, true, undefined, [], [], undefined, undefined, { id: target.boundUserId, name: '小北' })
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    await expect.poll(async () => (await read(turn.sessionId, started.run_id, 0)).status).toBe('completed')
    expect(offered[0]).toEqual(expect.arrayContaining(['create_scheduled_task', 'update_scheduled_task', 'list_scheduled_tasks']))
    const { rows } = await sql<{ channels: string; delivery_targets: string; enabled: number }>`
      SELECT channels,delivery_targets,enabled FROM scheduled_tasks`.execute(runtime.db)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ channels: 'qq', enabled: 0 })
    expect(JSON.parse(rows[0]!.delivery_targets)).toEqual({ qq: target })
  })

  const imageProviders = {
    minimax: { provider: 'minimax', baseUrl: 'https://api.minimax.cn', model: 'MiniMax-H3-Image' },
    volcengine: { provider: 'volcengine', baseUrl: 'https://ark.cn-beijing.volces.com', model: 'doubao-seedream-5-5-261028' },
  } satisfies Record<import('@gugu/model-gateway/providers/media/image-destination').ImageGenerationDestination['provider'],
    { provider: string; baseUrl: string; model: string }>
  it.each(Object.values(imageProviders))('群聊主人可用 $provider 生图，Shell 跟随会话模式，普通成员不继承权限', async imageProvider => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-im-mode-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const workspace = await realpath(directory)
    let currentEvent = ''
    const requests: Array<{ tools: { function: { name: string } }[]; messages: { role: string; content: unknown; tool_call_id?: string }[] }> = []
    const server = createServer(async (request, response) => {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString())
      // 后台标题请求可能与下一条群消息交错，只记录主对话流。
      if (!body.stream) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content: '合成标题' }, finish_reason: 'stop' }] }))
        return
      }
      requests.push(body)
      const first = requests.length === 1
      const delta = first ? { tool_calls: [{ index: 0, id: currentEvent, type: 'function', function: {
        name: 'shell', arguments: JSON.stringify({ command: process.platform === 'win32' ? '(Get-Location).Path' : 'pwd', ...(currentEvent === 'isolated' ? { workdir: tmpdir() } : {}) }),
      } }] } : { content: '完成' }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: first ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成服务未监听')
    const roots: unknown[] = []
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params) => {
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method === 'agent.im.authorizeGroupTool') return params.eventKey !== 'member'
        ? ['shell', 'generate_image', 'get_current_time'].includes(String(params.name)) : params.name === 'get_current_time'
      if (method === 'agent.files.workspaceRoot') {
        roots.push(params.directoryId)
        return { path: workspace, identity: '合成工作区' }
      }
      if (method === 'agent.media.imageGeneration') return { ...imageProvider, apiKey: 'synthetic-key', version: 'synthetic' }
      if (method.endsWith('.available')) return false
      return null
    })
    cleanups.push(async () => {
      await runs.close()
      await runtime.close()
      await closeHttpServer(server)
      await rm(directory, { recursive: true, force: true })
    })
    const preferences = createKyselyPreferenceDocumentStore(runtime.db, 'sqlite')
    await preferences.write(ownerId, { automatic_mode_enabled: true })
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    const connection = { platform: 'qq', connectionId: 'a'.repeat(64), chatType: 'group', ownerPlatformUserId: 'synthetic-owner' }
    for (const eventKey of ['local', 'member', 'isolated']) {
      currentEvent = eventKey
      requests.length = 0
      roots.length = 0
      await admitDesktopImEvent(runtime.db, ownerId, { ...connection, eventKey, sealedEvent: 'AQ==' })
      const turn = await prepareDesktopImEvent(runtime.db, ownerId, connection)
      if (!turn || turn.eventKey !== eventKey) throw new Error('合成群收件未准备')
      if (eventKey === 'isolated') await manageDesktopSessionShellMode(runtime.db, ownerId, turn.sessionId, 'isolated')
      const run = await runs.start(turn.sessionId, '检查目录', turn.clientId, {
        provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
        api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
      }, undefined, true, undefined, [], [], undefined, undefined, {
        id: eventKey === 'member' ? 'synthetic-member' : 'synthetic-owner', name: '小北',
      })
      await expect.poll(async () => (await read(turn.sessionId, run.run_id, 0)).status, { timeout: 30_000 }).toBe('completed')
      const tools = requests[0]!.tools.map(tool => tool.function.name)
      const reply = requests.flatMap(request => request.messages).find(message => message.tool_call_id === eventKey && message.role === 'tool')
      const prompt = JSON.stringify(requests[0]!.messages)
      if (eventKey === 'member') {
        expect(prompt).not.toContain('当前 Shell 为本机模式')
        expect(tools).not.toContain('shell')
        expect(tools).not.toContain('generate_image')
        expect(roots).toEqual([])
      } else {
        expect(tools).toEqual(expect.arrayContaining(['shell', 'generate_image']))
        expect(roots).toContain('personal')
        expect(prompt).toContain(eventKey === 'local' ? '当前 Shell 为本机模式' : '当前 Shell 为隔离模式')
        if (eventKey === 'local') expect(JSON.stringify(reply?.content)).toContain(JSON.stringify(workspace).slice(1, -1))
        else expect(JSON.stringify(reply?.content)).toContain('隔离模式')
      }
      await sql`UPDATE desktop_im_inbox SET state='completed',session_id=${turn.sessionId},run_id=${run.run_id} WHERE event_key=${eventKey}`.execute(runtime.db)
    }
  }, 45_000)

  it.each(Object.values(imageProviders))('同一群会话的 IM 收件与桌面续聊使用各自的工具策略，主人私聊和桌面均可用 $provider 生图', async imageProvider => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-group-run-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const requests: Record<string, unknown>[] = []
    const traces: Record<string, unknown>[] = []
    let collectorUnavailable = true
    let failedTraceAttempts = 0
    let sentCalls = false
    let groupHistoryAllowed = true
    const server = createServer(async (request, response) => {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString())
      if (request.url === '/api/collector/runs') {
        if (collectorUnavailable) {
          failedTraceAttempts++
          response.writeHead(503).end()
          return
        }
        traces.push(body)
        response.writeHead(200).end()
        return
      }
      if (request.url?.endsWith('/finish')) {
        response.writeHead(200).end()
        return
      }
      requests.push(body)
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      if (!sentCalls && Array.isArray(body.tools) && body.tools.some((tool: { function?: { name?: string } }) => tool.function?.name === 'get_current_time')) {
        sentCalls = true
        const fromApp = body.tools.some((tool: { function?: { name?: string } }) => tool.function?.name === 'list_projects')
        const system = body.messages.find((message: { role: string }) => message.role === 'system')?.content ?? ''
        const skillId = JSON.stringify(system).match(/图表与数学表达\*\*（Skill ID：`(S\d+)`/u)?.[1]
        const calls = [
          fromApp ? { name: 'call_tool', arguments: JSON.stringify({ tool_name: 'get_current_time', arguments: {} }) }
            : { name: 'get_current_time', arguments: '{}' },
          { name: 'list_projects', arguments: '{}' },
          ...(!fromApp && skillId ? [{ name: 'call_tool', arguments: JSON.stringify({ tool_name: 'use_skill', arguments: { id: skillId } }) }] : []),
          ...(!fromApp ? [
            { name: 'call_tool', arguments: JSON.stringify({ tool_name: 'list_projects', arguments: {} }) },
            { name: 'open_item', arguments: '{}' },
            { name: 'synthetic_unknown_tool', arguments: '{}' },
            { name: 'group_context_search', arguments: JSON.stringify({ query: '测试' }) },
          ] : []),
        ]
        if (!fromApp) groupHistoryAllowed = false
        const tool_calls = calls.map((call, index) => ({
          index, id: `${fromApp ? 'desktop-call' : 'synthetic-call'}-${index}`, type: 'function', function: call,
        }))
        response.end(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls }, finish_reason: 'tool_calls' }] })}\n\ndata: [DONE]\n\n`)
        return
      }
      response.end('data: {"choices":[{"delta":{"content":"测试群回复"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 与 Collector 未监听')
    expect(createDesktopLoopScope({ LOOPSCOPE_ENDPOINT: 'http://invalid.example' }, runtime.db, ownerId)).toBeUndefined()
    expect(createDesktopLoopScope({ LOOPSCOPE_ENABLED: 'true', LOOPSCOPE_ENDPOINT: 'file:///invalid' }, runtime.db, ownerId)).toBeUndefined()
    const loopScope = createDesktopLoopScope({
      LOOPSCOPE_ENABLED: 'true', LOOPSCOPE_ENDPOINT: `http://127.0.0.1:${address.port}`,
    }, runtime.db, ownerId)
    const hostCalls: string[] = []
    const privateTarget = { platform: 'qq', botId: 'synthetic-bot',
      boundUserId: 'synthetic-owner', recipient: 'synthetic-owner', chatType: 'c2c' } as const
    let privateBound = true
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params) => {
      hostCalls.push(method)
      if (method === 'agent.log.append') return null
      if (method === 'agent.tools.policy') return { disabledTools: [
        'list_trash', 'restore_item', 'permanent_delete',
      ] }
      if (method === 'agent.schedules.im.privateTarget') return privateBound ? privateTarget : null
      if (method === 'agent.im.authorizeGroupTool')
        return params?.name === 'group_context_search' ? groupHistoryAllowed
          : ['get_current_time', 'call_tool', 'search_tools', 'use_skill'].includes(String(params?.name))
      if (method === 'agent.im.snapshot') return { feishu: false, qq: true, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      if (method === 'agent.media.imageGeneration') return { ...imageProvider, apiKey: 'synthetic-key', version: 'synthetic-image' }
      if (method.endsWith('.available')) return false
      throw new Error('未预期的宿主请求')
    }, undefined, loopScope?.observation)
    cleanups.push(async () => {
      await runs.close()
      await loopScope?.close()
      await runtime.close()
      await closeHttpServer(server)
      await rm(directory, { recursive: true, force: true })
    })
    const connection = { platform: 'qq' as const, connectionId: 'a'.repeat(64) }
    await admitDesktopImEvent(runtime.db, ownerId, { ...connection, eventKey: 'skill-test', sealedEvent: 'AQ==' })
    const turn = await prepareDesktopImEvent(runtime.db, ownerId, { ...connection, chatType: 'group', ownerPlatformUserId: 'synthetic-owner' })
    if (!turn) throw new Error('合成群收件未准备')
    const session = { id: turn.sessionId }
    const preferenceFiles = createLocalPreferenceTextFiles(directory)
    const preferences = createKyselyPreferenceDocumentStore(runtime.db, 'sqlite')
    await desktopAgentPreference(preferences, preferenceFiles, ownerId, 'personality', { content: '合成个人设定', enabled: true })
    await desktopAgentPreference(preferences, preferenceFiles, ownerId, 'group-personality', { content: '合成群聊设定', enabled: true })
    const { run_id: runId } = await runs.start(session.id, '测试群消息', turn.clientId, {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
    }, undefined, true, undefined, [], [], undefined, undefined, { id: 'synthetic-member', name: '小北' })
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    await expect.poll(async () => (await read(session.id, runId, 0)).status).toBe('completed')
    await expect.poll(() => failedTraceAttempts).toBeGreaterThan(0)
    collectorUnavailable = false
    await expect.poll(() => traces.some(trace => trace.status === 'success'), { timeout: 3000 }).toBe(true)
    const trace = traces.find(trace => trace.status === 'success')!
    expect(trace).toMatchObject({
      session_key: `gugu:desktop:${session.id}`, trace_id: runId, source: 'desktop',
      attributes: { im_platform: 'qq' },
      output: { text: '测试群回复' },
    })
    const spans = trace.spans as Array<{ kind: string; input: unknown; attributes: { request_timings?: Array<{ firstVisibleTokenMs?: number }> } }>
    expect(spans).toEqual(expect.arrayContaining([expect.objectContaining({
      kind: 'context',
      output: expect.objectContaining({
        assembly: expect.objectContaining({
          rag_source: expect.stringMatching(/^(lookup|prepared)$/),
          history_rows: expect.any(Number),
          history_time_calls: expect.any(Number),
          stages_ms: expect.objectContaining({ rag: expect.any(Number), restore_history: expect.any(Number),
            history_time_format: expect.any(Number), assemble_messages: expect.any(Number) }),
        }),
      }),
    })]))
    expect(spans.map(span => span.kind)).toEqual(expect.arrayContaining(['context', 'tool', 'output']))
    expect(spans.some(span => ['llm', 'provider'].includes(span.kind) && JSON.stringify(span.input).includes('测试群消息'))).toBe(true)
    expect(spans.flatMap(span => span.attributes.request_timings ?? [])
      .some(timing => Number.isFinite(timing.firstVisibleTokenMs))).toBe(true)
    const { rows: speakers } = await sql`SELECT platform_user_id,platform_user_name FROM agent_messages
      WHERE session_id=${session.id} AND client_message_id=${turn.clientId}`.execute(runtime.db)
    expect(speakers).toEqual([{ platform_user_id: 'synthetic-member', platform_user_name: '小北' }])
    expect(requests.length).toBeGreaterThan(0)
    expect(JSON.stringify(requests[0])).toContain('合成群聊设定')
    expect(JSON.stringify(requests)).not.toContain('合成个人设定')
    const tools = requests.flatMap(request => Array.isArray(request.tools) ? request.tools : [])
    expect(tools.length).toBeGreaterThan(0)
    expect([...new Set(tools.map(tool => tool.function?.name))].sort()).toEqual(['call_tool', 'get_current_time', 'group_context_search', 'search_tools', 'use_skill'])
    const toolReplies = requests.flatMap(request => Array.isArray(request.messages) ? request.messages.filter(message => message.role === 'tool') : [])
    expect(toolReplies).toEqual(expect.arrayContaining([
      expect.objectContaining({ tool_call_id: 'synthetic-call-0', content: expect.stringContaining(
        Intl.DateTimeFormat().resolvedOptions().timeZone,
      ) }),
      expect.objectContaining({ tool_call_id: 'synthetic-call-1' }),
    ]))
    expect(JSON.stringify(toolReplies.find(reply => reply.tool_call_id === 'synthetic-call-2')?.content)).toContain('Mermaid')
    expect(JSON.stringify(toolReplies.find(reply => reply.tool_call_id === 'synthetic-call-1')?.content)).toContain('没有权限使用此工具')
    expect(JSON.stringify(toolReplies.find(reply => reply.tool_call_id === 'synthetic-call-3')?.content)).toContain('tool_not_allowed')
    expect(JSON.stringify(toolReplies.find(reply => reply.tool_call_id === 'synthetic-call-4')?.content)).toContain('tool_unsupported_in_scene')
    expect(JSON.stringify(toolReplies.find(reply => reply.tool_call_id === 'synthetic-call-5')?.content)).toContain('tool_not_found')
    expect(JSON.stringify(toolReplies.find(reply => reply.tool_call_id === 'synthetic-call-6')?.content)).toContain('tool_not_allowed')
    expect(hostCalls).not.toContain('agent.im.snapshot')
    expect(hostCalls).not.toContain('agent.files.overview')
    expect((await sql`SELECT 1 FROM desktop_agent_reflection_jobs`.execute(runtime.db)).rows).toEqual([])

    requests.length = 0
    sentCalls = false
    await createDesktopAppearanceService(preferences).update(ownerId, { toolInjectionMode: 'full' })
    const localRun = await runs.start(session.id, '从桌面续聊群消息', randomUUID(), {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false,
    }, undefined, true)
    await expect.poll(async () => (await read(session.id, localRun.run_id, 0)).status, { timeout: 10000 }).toBe('completed')
    const localTools = (requests[0]?.tools as Array<{ function: { name: string } }>).map(tool => tool.function.name)
    expect(localTools).toEqual(expect.arrayContaining(['http_get', 'call_tool', 'list_projects', 'send_item', 'list_skills', 'use_skill', 'generate_image']))
    const localToolReplies = requests.flatMap(request => Array.isArray(request.messages) ? request.messages.filter(message => message.role === 'tool') : [])
    expect(localToolReplies).toContainEqual(expect.objectContaining({ tool_call_id: 'desktop-call-0',
      content: expect.stringContaining(Intl.DateTimeFormat().resolvedOptions().timeZone) }))
    expect(JSON.stringify(localToolReplies.find(reply => reply.tool_call_id === 'desktop-call-1')?.content)).not.toContain('工具不存在或未开放')
    expect(JSON.stringify(requests[0])).toContain('合成个人设定')
    expect(hostCalls).toContain('agent.im.authorizeGroupTool')

    const privateConnection = { platform: 'qq' as const, connectionId: desktopScheduleImConnection(privateTarget) }
    await admitDesktopImEvent(runtime.db, ownerId, { ...privateConnection, eventKey: 'private-skill-test', sealedEvent: 'AQ==' })
    const privateTurn = await prepareDesktopImEvent(runtime.db, ownerId, privateConnection)
    if (!privateTurn) throw new Error('合成私聊收件未准备')
    await createDesktopAppearanceService(preferences).update(ownerId, { toolInjectionMode: 'full' })
    const privateModel = { provider: 'local' as const, api_format: 'openai' as const,
      base_url: `http://127.0.0.1:${address.port}/v1`, api_key: '', model: 'synthetic',
      context_tokens: 256_000, max_tokens: 512, web_search_enabled: false }
    requests.length = 0
    const privateRun = await runs.start(privateTurn.sessionId, '主人私聊', privateTurn.clientId, privateModel, undefined, true)
    await expect.poll(async () => (await read(privateTurn.sessionId, privateRun.run_id, 0)).status).toBe('completed')
    expect(requests[0]?.tools).toEqual(expect.arrayContaining([
      expect.objectContaining({ function: expect.objectContaining({ name: 'list_projects' }) }),
      expect.objectContaining({ function: expect.objectContaining({ name: 'generate_image' }) }),
    ]))
    expect(JSON.stringify(requests[0]?.messages)).toContain('当前 Shell 为本机模式')
    privateBound = false
    requests.length = 0
    const revoked = await runs.start(privateTurn.sessionId, '绑定已撤销', 'synthetic-revoked', privateModel, undefined, true)
    await expect.poll(async () => (await read(privateTurn.sessionId, revoked.run_id, 0)).status).toBe('failed')
    expect(requests).toEqual([])
  }, 20000)

  it('被动成员过阈值后使用独立水位，文件失败重试不重发模型或重复落盘', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-passive-reflection-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const disk = createDesktopMemoryFiles(runtime.db, join(directory, 'data'), ownerId)
    await disk.initialize()
    const connection = { platform: 'qq', connectionId: 'a'.repeat(64) }
    await admitDesktopImEvent(runtime.db, ownerId, { ...connection, eventKey: 'active', sealedEvent: 'AQ==' })
    const turn = await prepareDesktopImEvent(runtime.db, ownerId, { ...connection, chatType: 'group', ownerPlatformUserId: 'synthetic-owner' })
    if (!turn) throw new Error('合成群收件未准备')
    const actor = resolveImActor({ ownerId, botId: 'synthetic-bot', platform: 'qq', chatType: 'group', chatId: 'synthetic-group',
      platformUserId: 'synthetic-owner', botMentioned: true, mentionsOtherBot: false }, () => ({ role: 'owner', allowedToolNames: [] }))
    const requests: string[] = []
    let failDaily = true, memberSummaryWrites = 0, modelResolutions = 0
    const server = createServer(async (request, response) => {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const body = Buffer.concat(chunks).toString()
      if (JSON.parse(body).stream) {
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.end('data: {"choices":[{"delta":{"content":"测试主动回复"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
      } else {
        if (body.includes('合成被动证据')) requests.push(body)
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content: '{"summary":"合成范围摘要","daily":"合成记忆"}' }, finish_reason: 'stop' }] }))
      }
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
    const config = { provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false } as const
    const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async method => {
      if (method === 'agent.tools.policy') return { disabledTools: [] }
      if (method.endsWith('.available') || method === 'agent.im.authorizeGroupTool') return false
      if (method === 'agent.log.append') return null
      if (method === 'agent.memory.resolveReflectionModel') {
        modelResolutions++
        return config
      }
      if (method === 'agent.im.readGroupMemoryContext') return {
        actor, ownerPlatformUserId: 'synthetic-owner', groupMemoryEnabled: true, groupOwnerMemoryEnabled: false, memberMemoryEnabled: true,
      }
      throw new Error('未预期的宿主请求')
    }, { ...disk, async writeImScope(scope, filename, body) {
      if (scope.scope_type === 'platform-user') {
        if (filename === 'summary.json') memberSummaryWrites++
        if (filename === 'daily.md' && failDaily) throw new Error('模拟日记落盘失败')
      }
      return disk.writeImScope(scope, filename, body)
    } })
    cleanups.push(async () => {
      await runs.close()
      await runtime.close()
      await closeHttpServer(server)
      await rm(directory, { recursive: true, force: true })
    })
    const started = await runs.start(turn.sessionId, '合成主动消息', turn.clientId, config, undefined, true,
      undefined, [], [], undefined, undefined, { id: 'synthetic-owner', name: '小北' })
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    await expect.poll(async () => (await read(turn.sessionId, started.run_id, 0)).status).toBe('completed')
    await expect.poll(async () => (await sql`SELECT 1 FROM desktop_im_reflection_jobs WHERE scope_type='group'`.execute(runtime.db)).rows.length).toBe(1)
    await prepareDesktopImEvent(runtime.db, ownerId, { ...connection, chatType: 'group', ownerPlatformUserId: 'synthetic-owner' })
    await sql`UPDATE desktop_im_inbox SET state='completed' WHERE event_key='active'`.execute(runtime.db)
    for (let n = 1; n <= 50; n++)
      await recordDesktopImGroupMessage(runtime.db, ownerId, { ...connection, eventKey: n.toString(16).padStart(64, '0'),
        platformUserId: 'passive-member', text: `合成被动证据-${n}:结束` })
    const threshold = await sql`SELECT 1 FROM desktop_im_reflection_thresholds WHERE due_at_ms>${Date.now()}`.execute(runtime.db)
    expect(threshold.rows).toHaveLength(1)
    runs.resumeReflections()
    await expect.poll(() => modelResolutions).toBeGreaterThan(0)
    expect(requests).toHaveLength(0)
    await sql`UPDATE desktop_im_reflection_thresholds SET due_at_ms=0`.execute(runtime.db)
    runs.resumeReflections()
    await expect.poll(async () => (await sql`SELECT 1 FROM desktop_im_reflection_plans WHERE scope_type='platform-user'
      AND payload IS NOT NULL`.execute(runtime.db)).rows.length).toBe(1)
    const memberPosition = sql`SELECT last_sequence FROM desktop_im_reflection_positions WHERE scope_type='platform-user'`
    expect((await memberPosition.execute(runtime.db)).rows).toEqual([])
    // 反思计划落库后，摘要写盘在后续步骤异步完成，需等待其真正发生。
    await expect.poll(() => memberSummaryWrites).toBe(1)
    const memberRequests = () => requests.filter(body => body.includes('synthetic-group:passive-member'))
    await expect.poll(() => memberRequests().length).toBe(1)
    for (let n = 1; n <= 50; n++)
      expect(memberRequests()[0]!.split(`合成被动证据-${n}:结束`)).toHaveLength(2)
    failDaily = false
    runs.resumeReflections()
    const last = (await sql`SELECT MAX(message_seq) AS last_sequence FROM agent_messages
      WHERE platform_user_id='passive-member'`.execute(runtime.db)).rows
    await expect.poll(async () => (await memberPosition.execute(runtime.db)).rows).toEqual(last)
    expect(memberRequests()).toHaveLength(1)
    expect(memberSummaryWrites).toBe(1)
  })

  it('桌面流式回复与反思将记忆写入本机 .agent/memories 文件', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-agent-run-'))
    const path = join(directory, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    let server: Server | undefined
    let runs: ReturnType<typeof createDesktopAgentRuns> | undefined
    cleanups.push(async () => {
      await runs?.close()
      await runtime.close()
      if (server?.listening) await new Promise<void>(resolve => server!.close(() => resolve()))
      await rm(directory, { recursive: true, force: true })
    })
    const memoryRoot = join(directory, 'Gugu-data')
    const agentDirectory = join(memoryRoot, '.agent', 'memories')
    await mkdir(agentDirectory, { recursive: true })
    await writeFile(join(agentDirectory, 'memory.md'), '用户使用文件维护长期记忆')
    await writeFile(join(agentDirectory, 'daily.md'), '# 已有本机每日记录\n')
    const disk = createDesktopMemoryFiles(runtime.db, memoryRoot, ownerId)
    await disk.initialize()
    expect(await readFile(join(agentDirectory, 'memory.md'), 'utf8')).toBe('用户使用文件维护长期记忆')
    const requests: string[] = []
    let hangReflection = false
    let conflictOnReflection = false
    let reflectionStarted!: () => void
    let reflectionClosed!: () => void
    const startedReflection = new Promise<void>(resolve => { reflectionStarted = resolve })
    const closedReflection = new Promise<void>(resolve => { reflectionClosed = resolve })
    server = createServer((request, response) => {
      let body = ''
      request.setEncoding('utf8')
      request.on('data', chunk => { body += chunk })
      request.on('end', () => {
        if (body.includes('根据下面这段对话，用一句话起一个简短的标题')) {
          response.writeHead(200, { 'content-type': 'application/json' })
          response.end(JSON.stringify({ choices: [{ message: { content: '中文沟通偏好' }, finish_reason: 'stop' }] }))
          return
        }
        requests.push(body)
        const requestBody = JSON.parse(body) as { stream?: boolean }
        if (hangReflection && !requestBody.stream) {
          response.once('close', reflectionClosed)
          reflectionStarted()
          return
        }
        if (conflictOnReflection && !requestBody.stream) {
          conflictOnReflection = false
          void writeFile(join(agentDirectory, 'summary.json'), '{"text":"生成期间写入的新摘要"}').then(() => {
            response.writeHead(200, { 'content-type': 'application/json' })
            response.end(JSON.stringify({ choices: [{ message: { content: '{"summary":"不应覆盖的新模型结果"}' }, finish_reason: 'stop' }] }))
          }, error => response.destroy(error))
          return
        }
        const content = !requestBody.stream && requests.length > 1
          ? JSON.stringify({ profile_add: [{ type: 'preference', text: '用户偏好使用中文沟通' }], pattern_add: [],
            pattern_remove: [], profile_remove: [], summary: '正在排查桌面 Agent 接线',
            daily: '用户确认长期偏好使用中文', lens_hint: '明确表达偏好时优先采用该偏好',
            perception: { intent: '闲聊' } })
          : '本机 Provider 已接通'
        if (requestBody.stream) {
          response.writeHead(200, { 'content-type': 'text/event-stream' })
          response.end(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
        } else {
          response.writeHead(200, { 'content-type': 'application/json' })
          response.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }))
        }
      })
    })
    await new Promise<void>(resolve => server!.listen(0, '127.0.0.1', () => resolve()))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成本机 Provider 未监听')
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '本机 Agent 测试'))
    const runLogs: Record<string, unknown>[] = []
    runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params) => {
      if (method === 'agent.log.append') {
        if (!params.diagnostic) runLogs.push(JSON.parse(String(params.line)))
        return null
      }
      if (method === 'agent.memory.resolveReflectionModel') return config
      expect(params).toEqual({})
      if (method === 'agent.tools.policy') return { disabledTools: [
        'list_trash', 'restore_item', 'permanent_delete',
      ] }
      if (method === 'agent.search.similar_image_search.available') return false
      if (method === 'agent.search.deep_research.available') return false
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      throw new Error('未预期的宿主请求')
    }, disk)

    const text = '我长期偏好用中文沟通，请用一句话确认连接'
    const queue = createSqlAgentPendingQueue(runtime.db, 'sqlite', { isSessionActive: async () => false })
    const queueId = `session-${session.id}`
    await queue.patch(ownerId, queueId, session.id, [{ key: 1, text }], [])
    const { claimToken } = await queue.claim(ownerId, session.id, queueId, 1)
    if (!claimToken) throw new Error('未认领待发送消息')
    const config = {
      provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
      api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512,
      web_search_enabled: false,
    }
    const start = (token: string) => runs!.start(session.id, text, 'desktop-agent-client', config,
      undefined, false, undefined, [], [], { key: 1, token })
    await expect(start('invalid-token')).rejects.toThrow('待发送队列认领冲突')
    expect((await queue.readQueue(ownerId, queueId))?.items).toHaveLength(1)
    const { run_id: runId } = await start(claimToken)
    expect(await queue.readQueue(ownerId, queueId)).toBeNull()
    const readEvents = createDesktopAgentEventReader(runtime.db, path, ownerId)
    let page = await readEvents(session.id, runId, 0)
    const until = Date.now() + 10_000
    while (page.status !== 'completed' && Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 20))
      page = await readEvents(session.id, runId, 0)
    }

    expect(page.status).toBe('completed')
    expect(runLogs.map(record => record.event)).toEqual(expect.arrayContaining([
      'agent.run.started', 'agent.provider.round_result', 'agent.run.finished',
    ]))
    expect(new Set(runLogs.map(record => record.run)).size).toBe(1)
    expect(JSON.stringify(runLogs)).not.toContain(text)
    expect(JSON.stringify(runLogs)).not.toContain(runId)
    await expect(readEvents(session.id, runId, 0, true)).resolves.toEqual({
      runId, status: 'completed', executionState: 'idle', cursor: page.cursor, hasMore: false, events: [],
    })
    expect(requests[0].includes('我长期偏好用中文沟通，请用一句话确认连接')).toBe(true)
    const message = await runtime.db.selectFrom('agent_messages').select('content')
      .where('session_id', '=', session.id).where('role', '=', 'assistant').executeTakeFirst()
    expect(message?.content).toContain('本机 Provider 已接通')
    await expect.poll(async () => (await runtime.db.selectFrom('agent_sessions').select('title')
      .where('id', '=', session.id).executeTakeFirst())?.title).toBe('中文沟通偏好')
    const anchor = await runtime.db.selectFrom('agent_messages').select('id')
      .where('session_id', '=', session.id).where('role', '=', 'user').executeTakeFirstOrThrow()
    await expect(createFirstTurnTitleWriter(runtime.db, 'sqlite')({
      identity: { ownerId, sessionId: String(session.id), runId },
      anchorMessageId: String(anchor.id), reply: '本机 Provider 已接通',
      async complete() {
        await sql`UPDATE agent_sessions SET title='手动标题',title_locked=1 WHERE id=${session.id}`.execute(runtime.db)
        return '迟到的自动标题'
      },
    })).resolves.toBe(false)
    expect((await runtime.db.selectFrom('agent_sessions').select('title')
      .where('id', '=', session.id).executeTakeFirst())?.title).toBe('手动标题')
    expect(page.events.some(event => event.type === 'display_event')).toBe(true)
    const deliveryPage = await readEvents(session.id, runId, 0, false, true)
    expect(deliveryPage.cursor).toBe(page.cursor)
    expect(deliveryPage.events.filter(event => event.type.startsWith('im_'))).toEqual([
      { type: 'im_round_end', sequence: expect.any(Number), text: '本机 Provider 已接通' },
      { type: 'im_final_text', text: '本机 Provider 已接通' },
    ])
    expect(deliveryPage.events.filter(event => !event.type.startsWith('im_'))).toEqual(page.events)
    expect((await readEvents(session.id, runId, deliveryPage.cursor, false, true)).events).toEqual([])
    const streamPage = await readEvents(session.id, runId, 0, false, true, true)
    expect(streamPage.cursor).toBe(page.cursor)
    const streamEvents = streamPage.events.filter(event => event.type === 'im_stream').map(event => event.runEvent)
    expect(streamEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'token', payload: { text: expect.any(String) } }),
      expect.objectContaining({ type: 'final', identity: expect.objectContaining({ runId }),
        payload: { status: 'completed', text: '本机 Provider 已接通' } }),
    ]))


    expect(requests).toHaveLength(1)
    const secondText = '我也偏好简洁的回答'
    const { run_id: secondRun } = await runs.start(session.id, secondText, 'desktop-reflection-batch', config)
    const ageReflection = async (sessionId: number, reflectionRun: string) => {
      const deadline = Date.now() + 5000
      do {
        const queued = await sql`SELECT 1 FROM desktop_agent_reflection_jobs
          WHERE session_id=${sessionId} AND run_id=${reflectionRun} AND status='queued'`.execute(runtime.db)
        if (queued.rows.length) {
          await sql`UPDATE desktop_agent_reflection_jobs SET created_at_ms=${Date.now() - 181_000}
            WHERE session_id=${sessionId} AND status='queued'`.execute(runtime.db)
          runs!.resumeReflections()
          return
        }
        await new Promise(resolve => setTimeout(resolve, 20))
      } while (Date.now() < deadline)
      throw new Error('未找到待处理的反思')
    }
    await ageReflection(session.id, secondRun)
    let reflectionStatus = 'queued'
    let memoryBody: string | undefined
    let reflectionDiagnostic: { attempts: number; last_error: string | null; model_identity: string } | undefined
    const reflectionDeadline = Date.now() + 10_000
    while ((reflectionStatus !== 'completed' || !memoryBody) && Date.now() < reflectionDeadline) {
      const { rows: [job] } = await sql<{ status: string; attempts: number; last_error: string | null; model_identity: string }>`SELECT status,attempts,last_error,model_identity FROM desktop_agent_reflection_jobs
        WHERE user_id=${ownerId.replaceAll('-', '')} AND session_id=${session.id} AND run_id=${runId}`.execute(runtime.db)
      reflectionStatus = job?.status ?? 'missing'
      reflectionDiagnostic = job && { attempts: job.attempts, last_error: job.last_error, model_identity: job.model_identity }
      memoryBody = await disk.readTarget('profile')
      if (reflectionStatus !== 'completed' || !memoryBody) await new Promise(resolve => setTimeout(resolve, 20))
    }
    const expectedModelIdentity = createHash('sha256').update(stableJson(['local', 'openai', `http://127.0.0.1:${address.port}/v1`, 'synthetic'])).digest('hex')
    expect(reflectionStatus).toBe('completed')
    expect(reflectionDiagnostic?.model_identity).toBe(expectedModelIdentity)
    expect(JSON.parse(memoryBody ?? '[]')).toContainEqual(expect.objectContaining({ text: '用户偏好使用中文沟通' }))
    await disk.flush()
    expect(await disk.readTarget('summary')).toContain('正在排查桌面 Agent 接线')
    const { memory } = await readSqliteAgentMemory(runtime.db, ownerId, '桌面 Agent', new AbortController().signal, undefined, disk)
    expect(memory.summary).toContain('正在排查桌面 Agent 接线')
    expect(memory.daily).toContain('用户确认长期偏好使用中文')
    expect(memory.memory).toContain('用户使用文件维护长期记忆')
    expect(memory.stance).toContain('闲聊')
    expect(await disk.readTarget('lens')).toContain('明确表达偏好')
    expect(requests).toHaveLength(3)
    expect('tools' in JSON.parse(requests[2]!) as object).toBe(false)
    expect(requests[2]).toContain(text)
    expect(requests[2]).toContain(secondText)
    expect((await sql`SELECT status FROM desktop_agent_reflection_jobs WHERE run_id=${secondRun}`.execute(runtime.db)).rows)
      .toEqual([{ status: 'completed' }])
    await runs.close()
    await sql`UPDATE desktop_agent_reflection_jobs SET status='queued'
      WHERE user_id=${ownerId.replaceAll('-', '')} AND session_id=${session.id} AND run_id=${runId}`.execute(runtime.db)
    let resolved = 0
    runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async (method, params) => {
      if (method === 'agent.memory.resolveReflectionModel') {
        expect(params).toEqual({ modelIdentity: expectedModelIdentity, modelId: null })
        resolved++
        return config
      }
      if (method === 'agent.tools.policy') return { disabledTools: [
        'list_trash', 'restore_item', 'permanent_delete',
      ] }
      if (method === 'agent.search.deep_research.available' || method === 'agent.search.similar_image_search.available') return false
      if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
      if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
      throw new Error('未预期的宿主请求')
    }, disk)
    runs.resumeReflections()
    const resumedDeadline = Date.now() + 5000
    let status: string | undefined
    while (status !== 'completed' && Date.now() < resumedDeadline) {
      const { rows } = await sql<{ status: string }>`SELECT status FROM desktop_agent_reflection_jobs
        WHERE user_id=${ownerId.replaceAll('-', '')} AND session_id=${session.id} AND run_id=${runId}`.execute(runtime.db)
      status = rows[0]?.status
      if (status !== 'completed') await new Promise(resolve => setTimeout(resolve, 20))
    }
    expect(status).toBe('completed')
    expect(resolved).toBe(1)
    expect(requests).toHaveLength(4)
    expect(JSON.parse(requests[3]!).stream).not.toBe(true)
    const conflictSession = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '并发记忆测试'))
    const { run_id: conflictRun } = await runs.start(conflictSession.id, '我长期偏好每周整理资料', 'desktop-reflection-conflict', config)
    conflictOnReflection = true
    await ageReflection(conflictSession.id, conflictRun)
    await expect.poll(async () => (await sql<{ status: string; last_error: string | null }>`
      SELECT status,last_error FROM desktop_agent_reflection_jobs WHERE session_id=${conflictSession.id}
        AND run_id=${conflictRun}`.execute(runtime.db)).rows[0], { timeout: 5_000 })
      .toEqual({ status: 'queued', last_error: 'stale_memory_snapshot' })
    expect(await disk.readTarget('summary')).toContain('生成期间写入的新摘要')
    await sql`UPDATE desktop_agent_reflection_jobs SET status='failed' WHERE run_id=${conflictRun}`.execute(runtime.db)

    hangReflection = true
    const thirdSession = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '退出反思测试'))
    const { run_id: interruptedRun } = await runs.start(thirdSession.id, '测试退出', 'desktop-reflection-close', config)
    await ageReflection(thirdSession.id, interruptedRun)
    await startedReflection
    await runs.close()
    await closedReflection
    const interrupted = await sql`SELECT status,last_error FROM desktop_agent_reflection_jobs
      WHERE user_id=${ownerId.replaceAll('-', '')} AND session_id=${thirdSession.id} AND run_id=${interruptedRun}`.execute(runtime.db)
    expect(interrupted.rows).toEqual([{ status: 'queued', last_error: 'reflection_interrupted' }])

  })
})

it.each(['无模型', 'Anthropic', 'Responses'] as const)('桌面私有续接按原 Run 恢复，%s 按协议处理终态', async protocol => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-continuation-'))
  const path = join(directory, 'core.db')
  const secret = 'synthetic-run-key'
  const reference = 'provider:reference'
  const replay = protocol === '无模型' ? undefined : { configuration: 'synthetic-config' }
  const thinking = { type: 'thinking', thinking: 'synthetic-provider-private-state', signature: 'synthetic-signature' }
  const tool = { type: 'tool_use', id: 'sibling', name: 'lookup', input: {} }
  const responsesState = { state_kind: 'openai_responses_reasoning',
    reasoning_items: [{ type: 'reasoning', status: 'completed', encrypted_content: 'synthetic-provider-private-state' }] }
  const value = { round: 2, areaDigest: 'area', value: protocol === 'Responses' ? responsesState : {
    state_kind: 'anthropic_thinking_blocks', provider: 'minimax',
    payload: { history_thinking_by_tool_id: { call: [thinking] },
      history_response_blocks_by_tool_id: { sibling: [thinking, tool] } },
  } }
  try {
    await initializeSqlite(path)
    const first = await openSqliteRuntime(path)
    const { identity, scope, checkpoint } = await (async () => {
      try {
        const { db } = first.runtime
        const session = await db.transaction().execute(tx => createDesktopAgentSession(tx, first.ownerId, '合成会话'))
        const { identity } = await createSqliteAgentAdmission(db).prepare(first.ownerId, { session_id: session.id, message: '合成请求' })
        const scope = { identity, modelIdentity: 'model', accessScopeHash: 'scope' }
        const continuation = createDesktopContinuationStore(db, secret, replay)
        const leases = createSqliteAgentRunLeasePort(db)
        const lease = (await leases.acquire(identity))!
        const store = createSqliteAgentRunStore<CanonicalRunContext>(db, secret, {
          async writeHistory() {}, persistPrivateContext: continuation.persist,
        })
        const initial = {
          identity, version: 0, sequence: 0, status: 'running', phase: 'provider', context: null,
        } as unknown as RunCheckpoint<CanonicalRunContext>
        await store.create(initial, lease, [])
        await continuation.store.save(scope, reference, value, 300_000)
        expect(await continuation.store.read(scope, reference)).toBeNull()
        const checkpoint = { ...initial, version: 1,
          context: { ...scope, continuationRef: reference, prepared: { area: { entries: [] } } } as CanonicalRunContext }
        await store.commit({ identity, lease, expectedVersion: 0, checkpoint, events: [], interactionReceipt: null, history: null })
        await continuation.store.save(scope, 'provider:uncommitted', { ...value, round: 3 }, 300_000)
        expect(await continuation.store.read(scope, reference)).toEqual(value)
        const { rows: [row] } = await sql<{ payload: Uint8Array }>`SELECT payload FROM desktop_agent_continuations`.execute(db)
        expect(Buffer.from(row!.payload).includes('synthetic-provider-private-state')).toBe(false)
        await leases.release(identity, lease)
        return { identity, scope, checkpoint }
      } finally { await first.runtime.close() }
    })()

    const second = await openSqliteRuntime(path)
    try {
      const { db } = second.runtime
      const continuation = createDesktopContinuationStore(db, secret, replay)
      expect(await continuation.store.read(scope, reference)).toEqual(value)
      expect(await continuation.store.read(scope, 'provider:uncommitted')).toBeNull()
      expect(await continuation.store.read({ ...scope, identity: { ...identity, runId: 'another-run' } }, reference)).toBeNull()
      expect(await continuation.store.read({ ...scope, modelIdentity: 'other' }, reference)).toBeNull()
      expect(await continuation.store.read({ ...scope, accessScopeHash: 'revoked' }, reference)).toBeNull()
      const store = createSqliteAgentRunStore<CanonicalRunContext>(db, secret, {
        async writeHistory() {}, persistPrivateContext: continuation.persist,
      })
      const lease = (await createSqliteAgentRunLeasePort(db).acquire(identity))!
      await store.commit({ identity, lease, expectedVersion: 1,
        checkpoint: { ...checkpoint, version: 2, status: 'completed', phase: 'idle' },
        events: [], interactionReceipt: null, history: null })
      const next = { ...checkpoint.context!, identity: { ...identity, runId: 'next-run' } }
      const continuationState = await continuation.readPrevious(next)
      if (protocol === 'Responses') {
        expect(continuationState).toEqual(responsesState)
        expect(await continuation.readPrevious({ ...next, accessScopeHash: 'different' })).toBeNull()
        return
      }
      const enabled = protocol === 'Anthropic'
      const requestHistory: JsonObject[] = [
        { role: 'user', content: [{ type: 'text', text: '合成问题' }] },
        { role: 'assistant', content: [tool] },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: tool.id, content: '合成结果' }] },
      ]
      const config = { provider: 'minimax', model: 'MiniMax-M3.1-Flash', api_format: 'anthropic' } as const
      const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
      const previous = prepareAnthropicCache([requestHistory[0]!, { role: 'assistant', content: [thinking, tool] },
        requestHistory[2]!], minimaxPolicy, config, digest, 3)
      const request = anthropicRequest({
        config, policy: minimaxPolicy, history: [...requestHistory, { role: 'assistant', content: '合成回复' },
          { role: 'user', content: '合成追问' }], purpose: 'chat', tools: [], system: '固定前缀',
        signal: new AbortController().signal, continuation: continuationState,
        scope: { ...next.identity, round: 1, modelIdentity: next.modelIdentity, accessScopeHash: next.accessScopeHash },
      }, true)
      const messages = request.body.messages as JsonObject[]
      const current = prepareAnthropicCache(messages, minimaxPolicy, config, digest, messages.length, previous.anchor, undefined, true)
      expect(messages[1]?.content).toEqual(enabled ? [thinking, tool] : [tool])
      expect(current.anchor.carried_prefix_digest).toBe(enabled ? previous.anchor.latest_prefix_digest : undefined)
      if (enabled) {
        expect(await continuation.readPrevious(next)).toMatchObject({ state_kind: 'anthropic_thinking_blocks',
          payload: { history_thinking_by_tool_id: { call: [thinking] } } })
        expect(await continuation.readPrevious(next)).not.toHaveProperty('payload.history_response_blocks_by_tool_id')
        expect(await continuation.readPrevious({ ...next, accessScopeHash: 'different' })).toBeNull()
        expect(await createDesktopContinuationStore(db, secret, { ...replay, configuration: 'different' }).readPrevious(next)).toBeNull()
      } else {
        expect(await continuation.store.read(scope, reference)).toBeNull()
        expect(await continuation.readPrevious(next)).toBeNull()
      }
    } finally { await second.runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('桌面 Agent 项目字段撤销与重做沿用 SQLite Undo 版本校验', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-project-undo-'))
  const path = join(directory, 'core.db')
  let runtime: Awaited<ReturnType<typeof openSqliteRuntime>>['runtime'] | undefined
  try {
    await initializeSqlite(path)
    const opened = await openSqliteRuntime(path)
    runtime = opened.runtime
    const owner = opened.ownerId.replaceAll('-', '')
    const project = await runtime.db.insertInto('projects').values({
      user_id: owner, name: '更新后项目', summary: '摘要', contact_name: null, status: 'active',
      start_date: null, deadline: null, color: '#445566', progress: 20, stages_json: '[]', current_stage: null,
      priority: null, version: 2, archived: 0, done_at: null, created_at: '2026-11-21 00:00:00',
      updated_at: '2026-11-21 00:00:00', deleted_at: null, idempotency_key: null, idempotency_fingerprint: null,
    }).returning('id').executeTakeFirstOrThrow()
    const ref = `project:${project.id}`
    const undoId = 'project-undo-synthetic'
    const contextId = 'agent:41:run-synthetic'
    const snapshot = (name: string, version: number) => ({
      id: Number(project.id), name, summary: '摘要', client: null, status: 'active', start_date: null, deadline: null,
      color: '#445566', progress: 20, stages: [], current_stage: null, priority: null, archived: false,
      done_at: null, version, deleted_at: null,
    })
    await runtime.db.insertInto('undo_operations').values({
      id: undoId, user_id: owner, undo_context_id: contextId, group_id: 'project-undo-group', resource: 'projects',
      action: 'update', target_refs: JSON.stringify([{ kind: 'project', id: Number(project.id) }]),
      before_state: JSON.stringify({ items: { [ref]: snapshot('原项目名', 1) } }),
      after_state: JSON.stringify({ items: { [ref]: snapshot('更新后项目', 2) } }),
      base_versions: JSON.stringify({ [ref]: { version: 1 } }), artifact_refs: '{}', actor_type: 'web',
      status: 'active', created_at: '2026-11-21 00:00:00', undone_at: null, expires_at: null, failure_code: null,
    }).execute()
    const engine = createUndoStateMachine(createRuntimeUndoTransactionPort(runtime), async () => {}, undefined,
      { projects: createDesktopProjectUndoAdapter() })

    const undone = await engine.apply(opened.ownerId, contextId, undoId, 'undo')
    expect(undone.operation.status).toBe('undone')
    expect(await runtime.db.selectFrom('projects').select(['name', 'version']).where('id', '=', Number(project.id)).executeTakeFirst())
      .toEqual({ name: '原项目名', version: 3 })

    const redone = await engine.apply(opened.ownerId, contextId, undoId, 'redo')
    expect(redone.operation.status).toBe('active')
    expect(await runtime.db.selectFrom('projects').select(['name', 'version']).where('id', '=', Number(project.id)).executeTakeFirst())
      .toEqual({ name: '更新后项目', version: 4 })
  } finally {
    await runtime?.close()
    await rm(directory, { recursive: true, force: true })
  }
})

it.each(['主会话直接回复', '主人 IM 直接回复', '正常交付', '主人 IM 私聊交付', '跨父运行续聊', '收件箱等待', '后台等待释放会话', '后台等待超时后交付', '父取消', '进程重启', '授权文件', ...(process.platform === 'darwin' ? ['父会话确认', '父运行结束后后台 Shell', '父运行结束后后台确认'] as const : [])] as const)('Desktop 生产 Run 派单 Searcher 后处理%s', async mode => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-desktop-searcher-'))
  const path = join(directory, 'core.db')
  const backgroundConfirmation = mode === '父运行结束后后台确认'
  const timed = mode === '后台等待超时后交付' || mode === '父运行结束后后台 Shell'
  const backgroundShell = mode === '父运行结束后后台 Shell' || backgroundConfirmation
  const detached = timed || mode === '后台等待释放会话' || backgroundShell
  const directReply = mode === '主会话直接回复' || mode === '主人 IM 直接回复'
  const privateIm = mode === '主人 IM 私聊交付' || mode === '主人 IM 直接回复'
  const confirmation = mode === '父会话确认' || backgroundConfirmation
  const hostShell = confirmation || backgroundShell
  const fileMode = mode === '授权文件'
  const fileId = 'personal/合成证据.txt'
  const fileKey = desktopFileReferenceKey(fileId)
  const filePath = join(directory, '合成证据.txt')
  await writeFile(filePath, '合成本机证据正文')
  const info = await stat(filePath, { bigint: true })
  await initializeSqlite(path)
  const initial = await openSqliteRuntime(path)
  const { ownerId } = initial
  let runtime = initial.runtime
  let workerProcess: ChildProcess | undefined
  let finishSearcher!: () => void
  const allowFinal = new Promise<void>(resolve => { finishSearcher = resolve })
  let parentRequests = 0
  let childRequests = 0
  let followupRequests = 0
  let followupReplies = 0
  let parentTools: string[] = []
  let childShellResult: string | undefined
  let workspaceSetupSignal: AbortSignal | undefined
  const provider = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!body.stream) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ content: [{ type: 'text', text: '合成任务' }], stop_reason: 'end_turn' }))
        return
      }
      const child = JSON.stringify(body.system).includes('你是 Searcher')
      let block: Record<string, unknown>
      const messages = JSON.stringify(body.messages)
      if (child && messages.includes('继续核对合成结论')) {
        followupRequests++
        expect(messages).toContain('核对合成资料')
        expect(messages).toContain('合成子任务已经完成')
        expect(messages).not.toContain('父会话专属追问')
        block = { type: 'text', text: '子 Agent 沿用自己的历史完成了续聊' }
      } else if (child) {
        childRequests++
        const toolNames = body.tools.map((tool: { name: string }) => tool.name)
        expect(toolNames).toContain("shell")
        expect(toolNames).not.toContain("read_file")
        await allowFinal
        if (hostShell && childRequests === 1) {
          block = { type: 'tool_use', id: 'local-read', name: 'shell', input: { workdir: '.', command: 'cat 合成证据.txt' } }
        } else if (fileMode && childRequests <= 3) {
          const messages = JSON.stringify(body.messages)
          if (messages.includes('合成本机证据正文')) throw new Error('读取前不应加载文件正文')
          if (childRequests > 1 && !messages.includes('合成证据.txt')) throw new Error('搜索未返回授权文件')
          block = childRequests === 1
            ? { type: 'tool_use', id: 'search', name: 'global_search', input: { query: '证据' } }
            : { type: 'tool_use', id: `read-${childRequests}`, name: 'shell', input: { command: 'cat -- ' + (childRequests === 2 ? 'f'.repeat(24) : fileKey) } }
        } else {
          if (hostShell) {
            childShellResult = JSON.stringify(body.messages.at(-1))
            if (!backgroundShell) expect(childShellResult).toContain('合成本机证据正文')
          }
          if (fileMode) {
            const messages = JSON.stringify(body.messages)
            if (!messages.includes('文件引用不存在或无权访问') || !messages.includes('合成本机证据正文'))
              throw new Error('文件读取结果与授权不一致')
          }
          block = { type: 'text', text: '合成子任务已经完成' }
        }
      } else if (messages.includes('父会话专属追问')) {
        const { rows: [row] } = await sql<{ child_id: string }>`SELECT child_id FROM agent_subagent_bindings`.execute(runtime.db)
        if (messages.includes('子 Agent 沿用自己的历史完成了续聊')) {
          followupReplies++
          block = { type: 'text', text: '父 Agent 收到续聊结果' }
        } else if (messages.includes('followup-message'))
          block = { type: 'text', text: '' }
        else
          block = { type: 'tool_use', id: 'followup-message', name: 'agent_message',
            input: { action: 'send', childId: row!.child_id, message: '继续核对合成结论' } }
      } else if (JSON.stringify(body.messages.at(-1)).includes('合成后续提问')) {
        block = { type: 'text', text: '合成后续回复已完成' }
      } else if (++parentRequests === 1) {
        parentTools = body.tools.map((tool: { name: string }) => tool.name)
        block = { type: 'tool_use', id: 'delegate', name: 'agent_message',
          input: { action: 'spawn', agentId: mode === '正常交付' ? 'searcher' : 'builtin:searcher', task: '核对合成资料', ...(fileMode ? { resourceRefs: [fileKey] } : {}) } }
      } else if (parentRequests === 2 || mode === '收件箱等待' && parentRequests === 3) {
        const { rows: [row] } = await sql<{ child_id: string }>`SELECT child_id FROM agent_subagent_deliveries`.execute(runtime.db)
        if (!row) throw new Error('派单未持久化')
        block = mode === '收件箱等待' && parentRequests === 2
          ? { type: 'tool_use', id: 'check-inbox', name: 'agent_inbox', input: {} }
          : detached ? { type: 'tool_use', id: 'background-wait', name: 'agent_wait', input: { childId: row.child_id, ...(timed ? { timeout: 1 } : {}) } }
          : { type: 'text', text: directReply ? '已派单，助手正在处理。' : '' }
      } else if (timed && JSON.stringify(body.messages).includes('timedOut') && !JSON.stringify(body.messages).includes('合成子任务已经完成')) {
        block = { type: 'text', text: '合成等待已超时，子任务继续运行' }
      } else {
        if (!JSON.stringify(body.messages).includes('合成子任务已经完成')) throw new Error('父请求缺少 final')
        block = { type: 'text', text: '合成主回复已汇总子任务' }
      }
      const events = [
        { type: 'message_start', message: { role: 'assistant', content: [] } },
        { type: 'content_block_start', index: 0, content_block: block },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: block.type === 'tool_use' ? 'tool_use' : 'end_turn' } },
        { type: 'message_stop' },
      ]
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''))
    } catch {
      response.writeHead(500)
      response.end()
    }
  })
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve))
  const address = provider.address()
  if (!address || typeof address === 'string') throw new Error('合成 Provider 未监听')
  const config = { provider: 'local', api_format: 'anthropic', base_url: `http://127.0.0.1:${address.port}/v1`,
    api_key: '', model: 'synthetic', context_tokens: 256_000, max_tokens: 512, web_search_enabled: false }
  const hostRequest = async (method: string, params: Record<string, unknown>, signal?: AbortSignal) => {
    if (method === 'agent.tools.policy') return { disabledTools: [] }
    if (method === 'agent.log.append') return null
    if (method === 'agent.schedules.im.privateTarget') return { platform: 'qq', chatType: 'c2c', botId: 'synthetic-bot', boundUserId: 'synthetic-owner', recipient: 'synthetic-owner' }
    if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
    if (method === 'agent.files.workspaceRoot') {
      signal?.throwIfAborted()
      return { path: directory, identity: '合成工作区' }
    }
    if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
    if (method === 'agent.files.resolveWorkspaceReference') {
      expect(params.id).toBe(fileId)
      return { path: filePath, fileIdentity: [info.dev, info.ino, info.birthtimeNs].join('.') }
    }
    if (method === 'agent.memory.resolveReflectionModel') return config
    if (method === 'agent.memory.resolveEmbedding') return null
    if (method === 'agent.media.imageGeneration') return null
    if (method.endsWith('.available')) return false
    throw new Error('未预期的宿主请求')
  }
  const openRuns = () => createDesktopAgentRuns(runtime, path, ownerId, () => {}, (method: string, params: Record<string, unknown>, signal?: AbortSignal) => {
    if (method === 'agent.files.workspaceRoot') workspaceSetupSignal ??= signal
    return hostRequest(method, params, signal)
  })
  let runs: ReturnType<typeof openRuns> | undefined
  async function stopWorker() {
    const worker = workerProcess
    if (!worker || worker.exitCode !== null || worker.signalCode !== null) return
    const exited = once(worker, 'exit')
    worker.kill('SIGKILL')
    await exited
  }
  async function startPausedWorker(sessionId: number, task: string) {
    const script = join(directory, 'searcher-worker.mjs')
    const bundledRuntime = new URL('../.tools/agent/runtime.mjs', import.meta.url).href
    const sqlite = import.meta.resolve('@gugu/core/data')
    await writeFile(script, `import { openSqliteRuntime } from ${JSON.stringify(sqlite)}
import { createDesktopAgentRuns } from ${JSON.stringify(bundledRuntime)}
import { dirname } from 'node:path'
const [path, session, configuration, task] = process.argv.slice(2)
const config = JSON.parse(configuration)
const directory = dirname(path)
const { runtime, ownerId } = await openSqliteRuntime(path)
const hostRequest = ${hostRequest.toString()}
const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, (method, params, signal) => {
  if (method === 'agent.files.workspaceRoot') return new Promise(() => {})
  return hostRequest(method, params, signal)
})
await runs.start(Number(session), task, 'synthetic-restarted-subagent', config, undefined, true)
process.stdin.resume()
`)
    workerProcess = spawn(process.execPath, [script, path, String(sessionId), JSON.stringify(config), task], {
      stdio: ['pipe', 'ignore', 'inherit'],
    })
    await once(workerProcess, 'spawn')
  }
  try {
    const session = await runtime.db.transaction().execute(async tx => {
      const session = await createDesktopAgentSession(tx, ownerId, '合成委派会话')
      if (privateIm) {
        const owner = ownerId.replaceAll('-', '')
        await sql`UPDATE agent_sessions SET chat_type='c2c' WHERE id=${session.id} AND user_id=${owner}`.execute(tx)
        await sql`INSERT INTO desktop_im_sessions (owner_id,platform,connection_id,session_id)
          VALUES (${owner},'qq',${createHash('sha256').update(JSON.stringify(['synthetic-bot', 'synthetic-owner'])).digest('hex')},${session.id})`.execute(tx)
      }
      return session
    })
    if (backgroundShell && !confirmation) await createKyselyPreferenceDocumentStore(runtime.db, 'sqlite').write(ownerId, { automatic_mode_enabled: true })
    let runId: string
    if (mode === '进程重启') {
      await startPausedWorker(session.id, '合成研究')
      await expect.poll(async () => {
        const { rows } = await sql`SELECT 1 FROM agent_subagent_deliveries d
          JOIN agent_inbox_waits w ON w.owner_id=d.owner_id AND w.run_id=d.parent_run_id AND w.session_id=d.parent_session_id`.execute(runtime.db)
        return rows.length
      }, { timeout: 8000 }).toBe(1)
      const { rows: [before] } = await sql<{ child_run_id: string; parent_run_id: string }>`
        SELECT child_run_id,parent_run_id FROM agent_subagent_deliveries`.execute(runtime.db)
      if (!before) throw new Error('派单未保存')
      runId = before.parent_run_id
      await stopWorker()
      expect(childRequests).toBe(0)
      await sql`UPDATE agent_run_leases SET expires_at_ms=${Date.now() + 60_000}
        WHERE run_id=${before.child_run_id}`.execute(runtime.db)
      // 在工作区准备阶段终止进程，重启必须复用已持久化的准入身份。
      await runtime.close()
      runtime = (await openSqliteRuntime(path, { exclusive: true })).runtime
      const restored = await sql`SELECT a.run_id FROM agent_run_admissions a
        JOIN agent_sessions s ON s.id=a.session_id AND s.user_id=a.user_id AND s.active_run_id=a.run_id
        WHERE a.run_id=${before.child_run_id} AND s.source='subagent'`.execute(runtime.db)
      expect(restored.rows).toEqual([{ run_id: before.child_run_id }])
      runs = openRuns()
      await runs.reconcileInterruptedRuns()
      finishSearcher()
      const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
      await expect.poll(async () => (await read(session.id, runId, 0)).status, { timeout: 8000 }).toBe('completed')
      const { rows } = await sql<{ child_run_id: string; consumed_checkpoint_version: number }>`
        SELECT child_run_id,consumed_checkpoint_version FROM agent_subagent_deliveries`.execute(runtime.db)
      expect(rows).toHaveLength(1)
      expect(rows[0]?.child_run_id).toBe(before.child_run_id)
      expect(rows[0]?.consumed_checkpoint_version).toBeGreaterThan(0)
      expect(childRequests).toBe(1)
      expect(parentRequests).toBe(3)
      return
    }
    runs = openRuns()
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    const start = await runs.start(session.id, '合成研究', detached ? randomUUID() : 'synthetic-subagent', config, undefined, !privateIm, undefined, [],
      fileMode ? [{ type: 'file', id: fileId, label: '合成证据.txt' }] : [])
    runId = start.run_id
    async function approveChildShell() {
      const history = () => readDesktopAgentHistoryPage(runtime.db, ownerId, session.id, undefined,
        () => loadSqliteAgentRunSecret(runtime.db, path))
      await expect.poll(async () => (await history()).messages.flatMap(message => message.interactions ?? []).length).toBe(1)
      const prompt = (await history()).messages.flatMap(message => message.interactions ?? [])[0]
      const token = prompt?.options?.find(option => option.id === 'confirm')?.token
      if (!prompt || !token) throw new Error('父会话未收到可确认的子 Shell 卡片')
      expect(childRequests).toBe(1)
      await expect(runs!.respond(session.id, runId, prompt.id, randomUUID(), { token }, config))
        .resolves.toEqual({ runId, awaitingText: false })
    }
    if (directReply) {
      // 子任务仍在阻塞时，父运行必须交付正文且允许同一会话立即处理下一条消息。
      await expect.poll(() => childRequests).toBe(1)
      await expect.poll(async () => (await read(session.id, runId, 0)).status).toBe('completed')
      const page = await read(session.id, runId, 0, false, privateIm)
      expect(JSON.stringify(page.events)).toContain('已派单，助手正在处理。')
      const next = await runs.start(session.id, '合成后续提问', privateIm ? 'synthetic-im-next' : randomUUID(), config, undefined, !privateIm)
      await expect.poll(async () => (await read(session.id, next.run_id, 0)).status).toBe('completed')
      expect(JSON.stringify((await read(session.id, next.run_id, 0, false, privateIm)).events)).toContain('合成后续回复已完成')
      expect((await sql`SELECT status FROM agent_subagent_deliveries`.execute(runtime.db)).rows).toEqual([{ status: 'running' }])
      finishSearcher()
      await expect.poll(async () => (await sql`SELECT status FROM agent_subagent_deliveries`.execute(runtime.db)).rows)
        .toEqual([{ status: 'completed' }])
      const followup = await runs.start(session.id, '查看合成结果', privateIm ? 'synthetic-im-result' : randomUUID(), config, undefined, !privateIm)
      await expect.poll(async () => (await read(session.id, followup.run_id, 0)).status).toBe('completed')
      expect(JSON.stringify((await read(session.id, followup.run_id, 0, false, privateIm)).events)).toContain('合成主回复已汇总子任务')
      expect(childRequests).toBe(1)
      return
    }
    if (detached) {
      await expect.poll(async () => (await read(session.id, runId, 0)).status, { timeout: 8000 }).toBe('completed')
      expect((await read(session.id, runId, 0)).events).toContainEqual(
        expect.objectContaining({ type: 'done', run_id: runId, background_wait: true }))
      expect(parentTools).toContain('agent_wait')
      await expect.poll(() => childRequests).toBe(1)
      const next = await runs.start(session.id, '合成后续提问', randomUUID(), config, undefined, true)
      await expect.poll(async () => (await read(session.id, next.run_id, 0)).status).toBe('completed')
      if (timed) {
        await expect.poll(async () => (await sql`SELECT 1 FROM agent_messages
          WHERE session_id=${session.id} AND role='assistant' AND canonical_batch_id IS NULL
            AND content='合成等待已超时，子任务继续运行'`.execute(runtime.db)).rows.length, { timeout: 8000 }).toBe(1)
        expect((await sql`SELECT status FROM agent_subagent_deliveries`.execute(runtime.db)).rows)
          .toEqual([{ status: 'running' }])
      }
      // 让自动模式的子 Shell 跨过真实的准备阶段超时，再通过相对路径读取工作区。
      if (backgroundShell && !confirmation) {
        if (!workspaceSetupSignal) throw new Error('子任务未解析工作区')
        if (!workspaceSetupSignal.aborted) await once(workspaceSetupSignal, 'abort')
      }
      finishSearcher()
      if (confirmation) await approveChildShell()
      if (backgroundShell) {
        await expect.poll(() => childShellResult, { timeout: 5000 }).toBeDefined()
        expect(childShellResult).toContain('合成本机证据正文')
      }
      await expect.poll(async () => (await sql`SELECT 1 FROM agent_messages
        WHERE session_id=${session.id} AND role='assistant' AND content='合成主回复已汇总子任务'`.execute(runtime.db)).rows.length,
      { timeout: 8000 }).toBe(1)
      expect((await sql`SELECT content FROM agent_messages WHERE session_id=${session.id} AND role='user'
        AND canonical_batch_id IS NULL ORDER BY message_seq`.execute(runtime.db)).rows).toEqual([{ content: '合成研究' }, { content: '合成后续提问' }])
      return
    }
    await expect.poll(async () => (await sql`SELECT 1 FROM agent_inbox_waits WHERE run_id=${runId}`.execute(runtime.db)).rows.length, { timeout: 8_000 }).toBe(1)
    expect(await read(session.id, runId, 0)).toMatchObject({ runId, status: 'running' })
    expect(await read(session.id, undefined, 0, true)).toMatchObject({ runId, status: 'running' })
    expect((await listDesktopAgentSessions(runtime.db, ownerId)).find(row => row.id === session.id))
      .toMatchObject({ isRunning: true })
    expect(parentTools).toContain('agent_message')
    expect(parentRequests).toBe(mode === '收件箱等待' ? 3 : 2)
    if (privateIm) {
      const page = await read(session.id, runId, 0, false, true, true)
      expect(page.events).toContainEqual(expect.objectContaining({ type: 'im_stream',
        runEvent: expect.objectContaining({ type: 'tool_call', payload: {} }) }))
    }
    await expect.poll(() => childRequests).toBe(1)
    if (mode === '父取消') {
      const cancelled = await createSqliteAgentAdmission(runtime.db).requestCancel(ownerId, session.id, runId)
      expect(cancelled.outcome).toBe('requested')
      await runs.notifyCancel(session.id, runId)
      finishSearcher()
      await expect.poll(async () => (await read(session.id, runId, 0)).status).toBe('cancelled')
      expect(parentRequests).toBe(2)
      return
    }
    finishSearcher()
    if (confirmation) await approveChildShell()
    await expect.poll(async () => (await read(session.id, runId, 0)).status, { timeout: 8000 }).toBe('completed')
    if (privateIm) {
      const page = await read(session.id, runId, 0, false, true)
      expect(page.events).toContainEqual({ type: 'im_final_text', text: '合成主回复已汇总子任务' })
      expect(JSON.stringify(page.events)).not.toContain('合成子任务已经完成')
    }
    expect(childRequests).toBe(fileMode ? 4 : hostShell ? 2 : 1)
    expect(parentRequests).toBe(mode === '收件箱等待' ? 4 : 3)
    const consumed = await sql<{ consumed_checkpoint_version: number }>`SELECT consumed_checkpoint_version FROM agent_subagent_deliveries`.execute(runtime.db)
    expect(consumed.rows[0]?.consumed_checkpoint_version).toBeGreaterThan(0)
    if (mode === '跨父运行续聊') {
      await runs.close()
      runs = undefined
      await startPausedWorker(session.id, '父会话专属追问')
      const followupDelivery = sql<{ parent_run_id: string; child_run_id: string; child_id: string }>`
        SELECT d.parent_run_id,d.child_run_id,d.child_id FROM agent_subagent_deliveries d
        JOIN agent_inbox_waits w ON w.owner_id=d.owner_id AND w.run_id=d.parent_run_id AND w.session_id=d.parent_session_id
        WHERE d.parent_run_id<>${runId}`
      await expect.poll(async () => (await followupDelivery.execute(runtime.db)).rows.length, { timeout: 20_000 }).toBe(1)
      const [followup] = (await followupDelivery.execute(runtime.db)).rows
      if (!followup) throw new Error('续聊派单未保存')
      expect(followupRequests).toBe(0)
      const admission = await sql`
        SELECT a.run_id FROM agent_run_admissions a
        JOIN agent_sessions s ON s.user_id=a.user_id AND s.id=a.session_id
        JOIN agent_messages m ON m.session_id=s.id AND m.id=a.user_message_id
        WHERE a.run_id=${followup.child_run_id} AND s.active_run_id=a.run_id AND m.role='user'`.execute(runtime.db)
      expect(admission.rows).toEqual([{ run_id: followup.child_run_id }])
      const [beforeRestart] = (await sql<{ fence: number }>`
        SELECT fence FROM agent_run_leases WHERE run_id=${followup.child_run_id}`.execute(runtime.db)).rows
      await stopWorker()
      await sql`UPDATE agent_run_leases SET expires_at_ms=${Date.now() + 60_000}
        WHERE run_id=${followup.child_run_id}`.execute(runtime.db)
      await runtime.close()
      runtime = (await openSqliteRuntime(path, { exclusive: true })).runtime
      runs = openRuns()
      await runs.reconcileInterruptedRuns()
      const readRecovered = createDesktopAgentEventReader(runtime.db, path, ownerId)
      await expect.poll(async () => (await readRecovered(session.id, followup.parent_run_id, 0)).status, { timeout: 8000 }).toBe('completed')
      expect(JSON.stringify((await readRecovered(session.id, followup.parent_run_id, 0)).events)).toContain('父 Agent 收到续聊结果')
      const [afterRestart] = (await sql<{ fence: number }>`
        SELECT fence FROM agent_run_leases WHERE run_id=${followup.child_run_id}`.execute(runtime.db)).rows
      expect(beforeRestart).toBeUndefined() // 准备阶段尚未获取执行租约。
      expect(afterRestart?.fence).toBeGreaterThan(0)
      await runs.reconcileInterruptedRuns()
      const deliveries = await sql<{ child_id: string; child_run_id: string; consumed_checkpoint_version: number }>`
        SELECT child_id,child_run_id,consumed_checkpoint_version FROM agent_subagent_deliveries`.execute(runtime.db)
      expect(deliveries.rows).toHaveLength(2)
      expect(deliveries.rows.filter(row => row.child_run_id === followup.child_run_id)).toEqual([
        expect.objectContaining({ child_id: followup.child_id, consumed_checkpoint_version: expect.any(Number) }),
      ])
      expect(new Set(deliveries.rows.map(row => row.child_id))).toEqual(new Set([followup.child_id]))
      expect(deliveries.rows.find(row => row.child_run_id === followup.child_run_id)?.consumed_checkpoint_version).toBeGreaterThan(0)
      expect(followupRequests).toBe(1)
      expect(followupReplies).toBe(1)
      const executions = await sql<{ child_session_id: number }>`SELECT child_session_id FROM agent_subagent_executions`.execute(runtime.db)
      expect(executions.rows).toHaveLength(2)
      expect(new Set(executions.rows.map(row => row.child_session_id)).size).toBe(1)
    }
    if (mode === '正常交付') {
      const followup = await runs.start(session.id, '合成后续提问', 'synthetic-followup', config)
      expect(followup.run_id).not.toBe(runId)
      await expect.poll(async () => (await read(session.id, followup.run_id, 0)).status).toBe('completed')
      expect(JSON.stringify((await read(session.id, followup.run_id, 0)).events)).toContain('合成后续回复已完成')
    }
  } finally {
    finishSearcher()
    await stopWorker()
    await runs?.close()
    await runtime.close()
    provider.closeAllConnections()
    await new Promise<void>(resolve => provider.close(() => resolve()))
    await rm(directory, { recursive: true, force: true })
  }
}, 45_000)

it.runIf(process.platform === 'darwin').each(['等待回执', '前台收尾'])('后台任务阻止桌面热重载，%s后进程仍可正常交付', async mode => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-task-reload-'))
  const path = join(directory, 'core.db')
  await initializeSqlite(path)
  const { runtime, ownerId } = await openSqliteRuntime(path)
  const calls = [
    { name: 'shell', input: { command: 'echo start; sleep 3; echo done', background: true } },
    { name: 'call_tool', input: { tool_name: 'get_current_time', arguments: {} } },
    ...(mode === '等待回执' ? [{ name: 'agent_wait', input: {} }] : []),
  ]
  let filterWait = false
  let round = 0
  const provider = createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    if (!body.stream) {
      response.end(JSON.stringify({ choices: [{ message: { content: '合成标题' } }] }))
      return
    }
    if (body.messages.at(-1)?.role === 'user' && JSON.stringify(body.messages.at(-1)).includes('合成后续提问')) {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.end('data: {"choices":[{"delta":{"content":"合成后续回复"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n')
      return
    }
    const call = calls[round++]
    const delta = call ? { tool_calls: [{ index: 0, id: 'probe-' + round, type: 'function',
      function: { name: call.name, arguments: JSON.stringify(call.input) } }] } : { content: '已核对' }
    response.writeHead(200, { 'content-type': 'text/event-stream' })
    response.end(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: call ? 'tool_calls' : 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve))
  const address = provider.address()
  if (!address || typeof address === 'string') throw new Error('合成模型未监听')
  const config = {
    provider: 'local', api_format: 'openai', base_url: `http://127.0.0.1:${address.port}/v1`,
    api_key: '', model: 'synthetic', context_tokens: 128000, max_tokens: 512, web_search_enabled: false,
  }
  const runs = createDesktopAgentRuns(runtime, path, ownerId, () => {}, async method => {
    if (method === 'agent.memory.resolveReflectionModel') return config
    if (method === 'agent.tools.policy') return { disabledTools: filterWait ? ['agent_wait', 'agent_inbox'] : [] }
    if (method === 'agent.files.workspaceRoot') return { path: directory, identity: '合成工作区' }
    if (method === 'agent.files.overview') return { total: 0, folders: [], files: [], partial: false }
    if (method === 'agent.im.snapshot') return { feishu: false, qq: false, wechat: false, telegram: false }
    if (method.endsWith('.available')) return false
    return null
  })
  try {
    const session = await runtime.db.transaction().execute(tx => createDesktopAgentSession(tx, ownerId, '后台测试'))
    await createKyselyPreferenceDocumentStore(runtime.db, 'sqlite').write(ownerId, { automatic_mode_enabled: true })
    const { run_id } = await runs.start(session.id, '合成测试', randomUUID(), config, undefined, true)
    const read = createDesktopAgentEventReader(runtime.db, path, ownerId)
    const status = async () => (await read(session.id, run_id, 0)).status
    const task = async () => (await sql<{status: string}>`SELECT status FROM agent_background_tasks WHERE run_id=${run_id}`.execute(runtime.db)).rows[0]?.status
    await expect.poll(status, { timeout: 2500 }).toBe('completed')
    await expect.poll(task).toBe('running')
    if (mode === '等待回执') {
      const { events } = await read(session.id, run_id, 0)
      expect(events).toContainEqual(expect.objectContaining({ type: 'tool_done', name: 'agent_wait', status: 'success' }))
      filterWait = true
      const followup = await runs.start(session.id, '合成后续提问', randomUUID(), config, undefined, true)
      expect(followup.run_id).not.toBe(run_id)
      await expect.poll(async () => (await read(session.id, followup.run_id, 0)).status).toBe('completed')
      expect(await task()).toBe('running')
    }
    expect(runs.hasExecutingTasks()).toBe(true)
    await expect.poll(task, { timeout: 7000 }).toBe('succeeded')
    await expect.poll(status, { timeout: 4000 }).toBe('completed')
    await expect.poll(() => runs.hasExecutingTasks()).toBe(false)
    const { events } = await read(session.id, run_id, 0)
    expect(events).toContainEqual(expect.objectContaining({ type: 'tool_done', name: 'get_current_time', status: 'success' }))
    await expect.poll(() => round, { timeout: 4000 }).toBe(calls.length + 1)
  } finally {
    await runs.close()
    await closeHttpServer(provider)
    await runtime.close()
    await rm(directory, { recursive: true, force: true })
  }
}, 15000)
