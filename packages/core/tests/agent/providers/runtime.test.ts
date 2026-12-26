import { historyCompactionMessages } from '../../../src/agent/run/history-compaction.js'
import { formatToolResult, formatToolResults } from '../../../src/agent/providers/tool-result-format.js'
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { buildFixedRequestPrefix } from '../../../src/agent/context/assemble.js'
import { formatSqliteAgentOverview } from '../../../src/agent/context/sqlite-overview.js'
import type { ContextSourcePorts, CanonicalContextPorts, AgentRunnerPorts } from '../../../src/agent/ports.js'
import type { CanonicalRunContext, CanonicalMessage, Json, ProviderEvent } from '../../../src/agent/models.js'
import { agentContextSnapshotPrefix, createWebAgentContextBuilder, contextAccessScopeHash, createCanonicalContextPort, createCanonicalRunner, createCanonicalSourceLoader, createCompactionSummarizer, isEarlyExit, MessageArea, stableJson } from '../../../src/agent/index.js'
import { connectProviderHarness } from '../../../src/agent/providers/runtime.js'
import { ProviderError, classifyProviderError, providerErrorMessage } from '@gugu/model-gateway/providers/errors'
import { openaiPolicy } from '@gugu/model-gateway/providers/openai/driver'
import { streamWithRetry } from '@gugu/model-gateway/providers/retry'
import { InProcessPrefixCoordinator, providerCacheSupported } from '@gugu/model-gateway/providers/cache'
import type { PrefixCoordinator } from '@gugu/model-gateway/providers/cache'
import { ProviderClientPool, providerConfigKey } from '@gugu/model-gateway/providers/client-pool'
import { ProviderStreamSanitizer, stripThinking } from '@gugu/model-gateway/providers/sanitize'
import { runContextBranch } from '../../../src/agent/memory/reflection.js'
import type { JsonObject, ProviderHttpRequest, ProviderTransport } from '@gugu/model-gateway/providers/contracts'
import type { ProviderConfig, ProviderWire } from '@gugu/model-gateway/providers/contracts'
import type { ProviderProbeSink, ProviderRequestProbe } from '@gugu/model-gateway/providers/cache-probe'
import type { AgentObservation, AgentObservationPort } from '../../../src/agent/observation.js'
import { RequestProbe } from '@gugu/model-gateway/providers/cache-probe'
import { requestJson } from '@gugu/model-gateway/providers/http'
import { listProviderModels, normalizedApiKey, providerDiagnosticRequest } from '@gugu/model-gateway/providers/diagnostics'
import { providerSelection } from '@gugu/model-gateway/providers/registry'
import { invocation } from './openai-fixtures.js'
import { fixture, identity, collect, deferred } from '../run/fixtures.js'

const digest = (value: unknown) => createHash('sha256').update(stableJson(value)).digest('hex')
const encode = (text: string) => new TextEncoder().encode(text)
async function* collectSource<T>(values: readonly T[]) { yield* values }
async function all(source: AsyncIterable<ProviderEvent>) { const result: ProviderEvent[] = []; for await (const event of source) result.push(event); return result }
type ProviderScript = string | { status: number; body: JsonObject }
  | ((signal: AbortSignal) => Promise<string>)

function setup(scripts: readonly ProviderScript[], options: { config?: ProviderConfig; history?: CanonicalMessage[]; requestPrefix?: CanonicalMessage[]; systemPrompt?: string; probeSink?: ProviderProbeSink; observation?: AgentObservationPort; extraReminder?: string; initialImage?: boolean; now?: () => number; coordinator?: PrefixCoordinator; diagnose?: (code: string, error: unknown) => void; sourceLoad?: CanonicalContextPorts['load']; scopeHash?: string; log?: AgentRunnerPorts<CanonicalRunContext>['log'] } = {}) {
  let id = 0, index = 0
  const sent: ProviderHttpRequest[] = []
  const currentContent: Json = options.initialImage ? [{ type: 'text', text: '读取合成信息' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aW5pdGlhbA==' } }] : '读取合成信息'
  const media = new Map<string, Json>()
  function mediaCodec(value: Json, hydrate: boolean): Json {
    if (Array.isArray(value)) return value.map(item => mediaCodec(item, hydrate))
    if (!value || typeof value !== 'object') return value
    if (value.type === 'tool_result' && typeof value.content === 'string' && /^[\s]*[\[{]/.test(value.content)) {
      try { return { ...value, content: JSON.stringify(mediaCodec(JSON.parse(value.content) as Json, hydrate)) } }
      catch { return value }
    }
    if (!hydrate && value.type === 'image') {
      const id = digest(value); media.set(id, structuredClone(value)); return { type: 'attachment_ref', attach_id: id, kind: 'image' }
    }
    if (hydrate && value.type === 'attachment_ref' && typeof value.attach_id === 'string' && media.has(value.attach_id)) return structuredClone(media.get(value.attach_id)!)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mediaCodec(item, hydrate)]))
  }
  const transport: ProviderTransport = { request: vi.fn(async (request, signal) => {
    const { onTiming: _onTiming, ...wire } = request
    sent.push(structuredClone(wire))
    const script = scripts[index++]
    const text = typeof script === 'function' ? await script(signal) : script
    if (text === undefined) throw new Error('协议请求超出合成脚本范围')
    return { status: typeof text === 'string' ? 200 : text.status, headers: {}, body: collectSource([encode(typeof text === 'string' ? text : JSON.stringify(text.body))]), cancel: vi.fn() }
  }) }
  const context: CanonicalContextPorts = {
    digest, nextId: () => `entry-${++id}`,
    load: async () => ({ modelIdentity: 'model-a', contextWindow: 10000, accessScopeHash: digest(identity), capabilities: { toolNames: ['lookup'], tools: [{ name: 'lookup', schema: { type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } } }] },
      input: { ...identity, fixedPrefix: options.requestPrefix ?? [], history: (options.history ?? []).map((message, index) => ({ ...identity, id: `history-${index}`, messageSeq: index + 1, ...message, ...(Array.isArray(message.content) ? { contentJson: message.content, content: '' } : {}) })), preparedRag: { tail: [] }, extraReminder: options.extraReminder, currentUser: { persistedMessageId: 'current', message: { role: 'user', content: currentContent } } } }),
    preparation: { buildRag: async () => ({ tail: [] }) },
    prepareRequest: async () => ({ prefix: options.requestPrefix ?? [], dynamicTail: options.extraReminder ? [{ role: 'user', content: `[system-reminder]\n${options.extraReminder}\n[/system-reminder]` }] : [] }),
    references: { dehydrate: async entry => mediaCodec(entry.message, false) as import('../../../src/agent/models.js').CanonicalMessage, hydrate: async entry => mediaCodec(entry.message, true) as import('../../../src/agent/models.js').CanonicalMessage },
    compaction: { summarize: vi.fn(async () => { throw new Error('不应触发压缩') }) },
    finalization: { complete: vi.fn(async () => undefined) },
    currentRequest: () => { throw new Error('Provider接线应替换该端口') },
    stageContinuation: async () => { throw new Error('Provider接线应替换该端口') }, releaseContinuations: async () => undefined,
    diagnoseCompactionFailure: vi.fn(),
  }
  if (options.sourceLoad) context.load = options.sourceLoad
  const connected = connectProviderHarness(context, { transport, resolve: async () => ({ modelIdentity: 'model-a', accessScopeHash: options.scopeHash ?? digest(identity), config: options.config ?? { provider: 'openai', model: 'synthetic-model' }, systemPrompt: options.systemPrompt ?? '固定人格' }), probeSink: options.probeSink, observation: options.observation, diagnose: options.diagnose, coordinator: options.coordinator, clock: { now: options.now ?? (() => 0), sleep: async () => undefined } })
  const fake = fixture([])
  fake.ports.presentError = vi.fn(fake.ports.presentError)
  const runtime = fake.ports as unknown as AgentRunnerPorts<CanonicalRunContext>
  const harness = createCanonicalRunner({ context: connected.context, executor: { authorize: async () => { throw new Error('lookup不执行原生进程') }, executor: { execute: async () => { throw new Error('lookup不执行原生进程') } } }, runtime: { ...runtime, observation: options.observation, log: options.log, provider: connected.provider } })
  return { ...connected, harness, sent, context, fake }
}
it.each([
  [{ status: 400, body: { error: { type: 'invalid_request_error', code: '2013', message: 'SYNTHETIC_PRIVATE_BODY' } } }, 400, 'http', '2013'],
  ['event: error\ndata: {"type":"error","error":{"type":"invalid_request_error","code":"SYNTHETIC_PRIVATE_BODY"}}\n\n', 200, 'stream', undefined],
] as const)('保留安全的模型失败字段，用户文案继续由宿主决定 (%s)', async (response, httpStatus, providerStage, upstreamCode) => {
  const observed: Parameters<AgentObservationPort['record']>[0][] = []
  const write = vi.fn()
  const value = setup([response], { config: { provider: 'anthropic', model: 'synthetic-model' },
    observation: { record: event => { observed.push(event) } }, log: { write } })
  vi.mocked(value.fake.ports.presentError).mockReturnValue({ code: 'im_run_failed', text: '本次处理未完成，请稍后重试。' })
  const result = await collect(value.harness.start(identity))
  expect(result.state.status).toBe('failed')
  expect(result.events.at(-1)?.payload).toMatchObject({ errorCode: 'im_run_failed', text: '本次处理未完成，请稍后重试。' })
  const failure = observed.find(event => event.kind === 'provider' && event.name === 'complete' && event.status === 'error')
  expect(failure?.attributes).toMatchObject({ httpStatus, providerStage, upstreamType: 'invalid_request_error', retryAttempt: 0 })
  expect(failure?.attributes?.upstreamCode).toBe(upstreamCode)
  expect(JSON.stringify(failure)).not.toContain('SYNTHETIC_PRIVATE_BODY')
  const logged = write.mock.calls.map(([record]) => record).find(record => record.event === 'agent.provider.error')
  expect(logged?.attributes).toMatchObject({ httpStatus, providerStage, upstreamType: 'invalid_request_error', retryAttempt: 0 })
  expect(JSON.stringify(logged)).not.toContain('SYNTHETIC_PRIVATE_BODY')
})

it('HTTP 200 流已输出后遇到非法 SSE JSON，按 Run 记录安全的解析原因', async () => {
  const write = vi.fn()
  const frame = (event: JsonObject) => `data: ${JSON.stringify(event)}\n\n`
  const response = frame({ type: 'message_start', message: { content: [] } })
    + frame({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '合成片段' } })
    + 'data: {SYNTHETIC_PRIVATE_BODY\n\n'
  const value = setup([response], { config: { provider: 'anthropic', model: 'synthetic-model' }, log: { write } })
  const result = await collect(value.harness.start(identity))
  expect(result.state.status).toBe('failed')
  const logged = write.mock.calls.map(([entry]) => entry).find(entry => entry.event === 'agent.provider.error')
  expect(logged).toMatchObject({ round: 1, attributes: {
    providerProtocol: 'anthropic', providerErrorCode: 'protocol', providerStage: 'stream',
    protocolDetail: 'sse_invalid_json', httpStatus: 200, outputStarted: true, retryAttempt: 0,
  } })
  expect(JSON.stringify(logged)).not.toContain('SYNTHETIC_PRIVATE_BODY')
})

it.each([
  ['正文前缀匹配', false, '匹配', 'completed', 2],
  ['正文前缀不匹配', false, '不匹配', 'failed', 2],
  ['流已开始输出工具调用', true, '匹配', 'failed', 1],
] as const)('Anthropic 流输出正文后返回 api_error：%s', async (_case, withTool, recovery, status, requests) => {
  const write = vi.fn()
  const partial = '已收到的合成正文。'
  const response = [
    { type: 'message_start', message: { content: [] } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: partial } },
    ...(withTool ? [{ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'synthetic-call', name: 'lookup', input: {} } }] : []),
    { type: 'error', error: { type: 'api_error', message: 'SYNTHETIC_PRIVATE_BODY' } },
  ].map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')
  const remainder = '补全的尾部。'
  const recoveredText = recovery === '匹配' ? partial + remainder : '另一份回答。'
  const value = setup([response, { status: 200, body: {
    content: [{ type: 'text', text: recoveredText }], stop_reason: 'end_turn',
  } }], { config: { provider: 'anthropic', model: 'synthetic-model' }, log: { write } })

  const result = await collect(value.harness.start(identity))

  expect(result.state.status).toBe(status)
  expect(result.events.filter(event => event.type === 'token').map(event => event.payload.text).join(''))
    .toBe(status === 'completed' ? partial + remainder : partial)
  expect(value.sent).toHaveLength(requests)
  expect(value.sent.map(request => (request.body as Record<string, unknown> | undefined)?.stream === true)).toEqual(requests === 2 ? [true, false] : [true])
  expect(result.events.some(event => event.type === 'tool_call')).toBe(false)
  const retry = write.mock.calls.map(([entry]) => entry).find(entry => entry.event === 'agent.provider.retry')
  if (withTool) expect(retry).toBeUndefined()
  else expect(retry?.attributes).toMatchObject({ errorCode: 'stream_recovery', hasText: true, hasToolDraft: false, recoveryAttempted: true })
  const logged = write.mock.calls.map(([entry]) => entry).find(entry => entry.event === 'agent.provider.error')
  if (status === 'failed') {
    expect(logged?.attributes).toMatchObject({ hasText: true, hasToolDraft: withTool, recoveryAttempted: !withTool })
    expect(logged?.attributes).toMatchObject(withTool
      ? { upstreamType: 'api_error', providerErrorCode: 'upstream', outputStarted: true, retryable: false }
      : { protocolDetail: 'recovery_content_mismatch', outputStarted: true, retryable: false })
  }
  expect(JSON.stringify({ events: result.events, logged })).not.toContain('SYNTHETIC_PRIVATE_BODY')
})

function chat(data: JsonObject) { return `data: ${JSON.stringify(data)}\n\ndata: [DONE]\n\n` }
const tool = (raw: string) => chat({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call-a', function: { name: 'lookup', arguments: raw } }] }, finish_reason: 'tool_calls' }] })
const final = chat({ choices: [{ delta: { content: '已整理合成结果。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3 } })

it('两次压缩后主模型请求按原工具回执填入合成表单，摘要和探针不含字段值', async () => {
  const fields = { phone: '00087654321', documentNumber: '00000019000202000X' }
  const observations: AgentObservation[] = []
  const probes: ProviderRequestProbe[] = []
  const value = setup([final], { observation: { record: event => observations.push(event) }, probeSink: probe => probes.push(probe) })
  const summarize = vi.fn(async () => '保留填表任务进度')
  const context = createCanonicalContextPort({ ...value.context, currentRequest: value.provider.currentRequest, compaction: { summarize } })
  const signal = new AbortController().signal
  const initial = await context.prepare(identity, signal)
  if (isEarlyExit(initial)) throw new Error('合成任务应准备成功')
  const oldCall = { id: 'ask-old', name: 'ask_user', input: { title: '初次填写' } }
  const oldAnswer = '待替换的合成表单字段'
  let state = await context.afterRound(initial, { text: '', calls: [oldCall] }, 1)
  state = await context.resumeInteraction(state, { id: 'old', kind: 'question', toolCall: oldCall }, {
    interactionId: 'old', receiptId: 'receipt-old', status: 'answered', value: oldAnswer,
  })
  const call = { id: 'ask-form', name: 'ask_user', input: { title: '填写表单' } }
  state = await context.afterRound(state, { text: '', calls: [call] }, 2)
  state = await context.resumeInteraction(state, { id: 'form', kind: 'question', toolCall: call }, {
    interactionId: 'form', receiptId: 'receipt-form', status: 'answered', value: {
      kind: 'question', status: 'answered', prompt_id: 1, option_id: null, value: null, text: '已提交全部答案',
      answers: Object.entries(fields).map(([question_id, text]) => ({ question_id, text })),
    },
  })
  for (const round of [3, 4, 5, 6]) {
    const inspect = { id: `inspect-${round}`, name: 'lookup', input: { index: round } }
    state = await context.afterRound(state, { text: '', calls: [inspect] }, round)
    state = await context.afterTool(state, inspect, { kind: 'completed', value: '已读取表格结构', successful: true, mutated: false }, round)
    if (round % 2 === 0) {
      const compacted = await context.afterUsage(state, { input: 9100, output: 1, cacheRead: 0, cacheWrite: 0, contextInput: 9100 }, signal)
      expect(compacted.applied).toBe(true)
      state = structuredClone(compacted.context)
    }
  }
  const events = await all(value.provider.stream({ identity, context: state, round: 7, replyChoice: 'reply', signal }))
  expect(events.some(event => event.type === 'complete')).toBe(true)
  const body = value.sent[0]?.body as { messages: { role: string; tool_call_id?: string; content: string }[] }
  const receipt = body.messages.find(message => message.role === 'tool' && message.tool_call_id === call.id)
  for (const [key, text] of Object.entries(fields))
    expect(receipt!.content).toContain('[question_id]' + key + '\n      [text]' + text)
  expect(body.messages.some(message => message.tool_call_id === oldCall.id)).toBe(false)
  expect(JSON.stringify(body.messages)).not.toMatch(/session_read|session_search/)
  expect(summarize).toHaveBeenCalledTimes(2)
  expect(probes).toEqual([])
  for (const field of [oldAnswer, ...Object.values(fields)]) {
    expect(JSON.stringify(summarize.mock.calls)).not.toContain(field)
    expect(JSON.stringify(observations)).not.toContain(field)
  }
  const area = MessageArea.restore({ digest, nextId: () => 'unused' }, state.prepared.area)
  expect(JSON.stringify(area.persistenceDelta('success'))).not.toContain(fields.phone)
})

function protocolFixture(protocol: string) {
  const config: ProviderConfig = { provider: protocol === 'ollama' ? 'ollama' : protocol === 'anthropic' ? 'anthropic' : 'openai', api_format: protocol, model: 'synthetic-model', reasoning_persistence: 'continuation' }
  const sse = (...events: JsonObject[]) => events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('')
  const completed = (text: string, truncated = false): JsonObject => protocol === 'openai'
    ? { choices: [{ message: { content: text }, finish_reason: truncated ? 'length' : 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3 } }
    : protocol === 'responses' ? { status: truncated ? 'incomplete' : 'completed', ...(truncated ? { incomplete_details: { reason: 'max_output_tokens' } } : {}), output: [{ type: 'message', content: [{ type: 'output_text', text }] }], usage: { input_tokens: 7, output_tokens: 3 } }
      : protocol === 'ollama' ? { message: { role: 'assistant', content: text }, done: true, done_reason: truncated ? 'length' : 'stop', prompt_eval_count: 7, eval_count: 3 }
        : { content: [{ type: 'text', text }], stop_reason: truncated ? 'max_tokens' : 'end_turn', usage: { input_tokens: 7, output_tokens: 3 } }
  const response = completed('主回复')
  const streamFinal = protocol === 'openai' ? final : protocol === 'responses' ? sse({ type: 'response.completed', response })
    : protocol === 'ollama' ? `${JSON.stringify(response)}\n`
      : sse({ type: 'message_start', message: { content: [] } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '主回复' } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } }, { type: 'message_stop' })
  const call = { type: 'function_call', id: 'fc-a', call_id: 'call-a', name: 'lookup', arguments: '{ "query": "原参数" }' }
  const streamTool = protocol === 'openai' ? tool('{ "query": "原参数" }')
    : protocol === 'responses' ? sse({ type: 'response.completed', response: { status: 'completed', output: [{ type: 'reasoning', id: 'rs-a', summary: [], encrypted_content: 'synthetic-private' }, call] } })
      : protocol === 'ollama' ? `${JSON.stringify({ message: { role: 'assistant', thinking: 'synthetic-native-thinking', content: '', tool_calls: [{ function: { name: 'lookup', arguments: { query: '原参数' } } }] }, done: true })}\n`
        : sse({ type: 'message_start', message: { content: [] } }, { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 'synthetic-native-thinking', signature: 'synthetic-signature' } }, { type: 'content_block_stop', index: 0 }, { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'call-a', name: 'lookup', input: { query: '原参数' } } }, { type: 'content_block_stop', index: 1 }, { type: 'message_delta', delta: { stop_reason: 'tool_use' } }, { type: 'message_stop' })
  return { config, streamFinal, streamTool, completed }
}

describe('真实Provider到Canonical Harness组合', () => {
  const thinkingFrames = (...frames: JsonObject[]) => frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join('')
  const chatDelta = (delta: JsonObject) => ({ choices: [{ delta }] })

  it.each([
    ['openai', thinkingFrames(chatDelta({ reasoning_content: '合成私有片段' }), chatDelta({ content: '<think>另一私有片段' }),
      chatDelta({ content: '</think>' })) + final],
    ['openai', thinkingFrames(chatDelta({ reasoning: '合成私有片段' })) + final],
    ['openai', thinkingFrames(chatDelta({ reasoning_details: [{ type: 'reasoning.summary', summary: '合成私有片段' }] })) + final],
    ['openai', thinkingFrames(chatDelta({ content: '<th' }), chatDelta({ content: 'ink>合成私有片段' }),
      chatDelta({ content: '</think>' })) + final],
    ['responses', thinkingFrames({ type: 'response.output_item.added', item: { type: 'reasoning', id: 'rs-a' } },
      { type: 'response.reasoning_summary_text.delta', delta: '合成私有片段' }) + protocolFixture('responses').streamFinal],
    ['responses', thinkingFrames({ type: 'response.reasoning_text.delta', delta: '合成私有片段' }) + protocolFixture('responses').streamFinal],
    ['ollama', `${JSON.stringify({ message: { thinking: '合成私有片段' } })}\n${JSON.stringify({ message: { thinking: '续写' } })}\n${protocolFixture('ollama').streamFinal}`],
    ['anthropic', thinkingFrames(
      { type: 'message_start', message: { content: [] } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '合成私有片段' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '主回复' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
      { type: 'message_stop' },
    )],
  ])('%s 的思考流在正文前只发布一次无正文的状态事件', async (protocol, script) => {
    const value = setup([script], { config: protocolFixture(protocol).config })
    const { events, state } = await collect(value.harness.start(identity))
    expect(state.status).toBe('completed')
    const thinking = events.filter(event => event.type === 'provider_thinking')
    expect(thinking).toHaveLength(1)
    expect(thinking[0]?.payload).toEqual({})
    expect(thinking[0]!.sequence).toBeLessThan(events.find(event => event.type === 'token')!.sequence)
    expect(JSON.stringify(events)).not.toContain('私有片段')
  })

  it.each(['openai', 'responses', 'ollama', 'anthropic'])('%s 未报告思考时直接显示正文', async protocol => {
    const { config, streamFinal } = protocolFixture(protocol)
    const value = setup([streamFinal], { config })
    const { events, state } = await collect(value.harness.start(identity))
    expect(state.status).toBe('completed')
    expect(events.some(event => event.type === 'token')).toBe(true)
    expect(events.some(event => event.type === 'provider_thinking')).toBe(false)
  })

  it('正文开始后遇到思考标签也不会重新显示思考状态', async () => {
    const value = setup([thinkingFrames(chatDelta({ content: '开头' }), chatDelta({ content: '<think>合成私有片段' }),
      chatDelta({ content: '</think>' })) + final])
    const { events, state } = await collect(value.harness.start(identity))
    expect(state.status).toBe('completed')
    expect(events.some(event => event.type === 'provider_thinking')).toBe(false)
    expect(JSON.stringify(events)).not.toContain('合成私有片段')
  })

  it('从 Core 真实执行路径发出 Provider body、轮次、用量与终态观测', async () => {
    const observations: AgentObservation[] = []
    const toolRequest = protocolFixture('openai').streamTool
    const value = setup([toolRequest, final], { observation: { record: event => observations.push(event) } })
    const result = await collect(value.harness.start(identity))
    expect(result.state.status).toBe('completed')
    expect(observations.map(event => `${event.kind}:${event.name}`)).toEqual(expect.arrayContaining([
      'run:started', 'round:started', 'context:Provider client and schemas prepared', 'provider:request', 'provider:usage', 'tool:lookup', 'round:completed', 'run:finished',
    ]))
    const preparation = observations.find(event => event.kind === 'context' && event.name === 'Provider client and schemas prepared')
    expect(preparation).toMatchObject({ status: 'success', startedAt: 0, endedAt: 0, durationMs: 0, attributes: { toolCount: 1 } })
    expect(observations.filter(event => event.kind === 'tool').map(event => event.status)).toEqual(['running', 'success'])
    const requests = observations.filter(event => event.kind === 'provider' && event.name === 'request')
    const request = requests[0]!
    const timings = observations.filter(event => event.kind === 'provider' && event.name === 'timing')
    expect(timings).toHaveLength(2)
    expect(timings[0]?.attributes).toMatchObject({ attempt: 1, outcome: 'completed', firstStreamEventMs: expect.any(Number), streamEndMs: expect.any(Number) })
    expect(timings[0]?.attributes).not.toHaveProperty('firstVisibleTokenMs')
    expect(timings[1]?.attributes).toMatchObject({ firstVisibleTokenMs: expect.any(Number), responseHeadersMs: expect.any(Number) })
    expect(requests).toHaveLength(2)
    expect(request.input).toMatchObject({ model: 'synthetic-model', messages: expect.any(Array), tools: expect.any(Array) })
    expect(observations.filter(event => event.kind === 'provider' && event.name === 'usage').at(-1)?.usage).toEqual(result.state.totalUsage)
    expect(observations.find(event => event.kind === 'tool' && event.status === 'running')?.input).toMatchObject({ query: '原参数' })
    expect(observations.find(event => event.kind === 'tool' && event.status === 'success')?.output).toBe('合成结果')
    expect(observations.find(event => event.kind === 'run' && event.name === 'finished')?.status).toBe('completed')
    await value.provider.close()
  })
  it('简介模式保留固定工具入口，后续工具轮不移动首轮工具简介', async () => {
    const names = ['lookup', 'call_tool', 'search_tools']
    const reminder = '合成业务目录：lookup'
    const { config, streamTool, streamFinal } = protocolFixture('anthropic')
    const value = setup([streamTool, streamFinal], { config, sourceLoad: async () => ({
      modelIdentity: 'model-a', contextWindow: 10000, accessScopeHash: digest(identity),
      capabilities: { toolNames: names, providerToolNames: ['call_tool', 'search_tools'], toolReminder: reminder,
        tools: names.map(name => ({ name, schema: { type: 'function', function: { name, parameters: { type: 'object' } } } })) },
      input: { ...identity, fixedPrefix: [], history: [], toolReminder: reminder,
        currentUser: { persistedMessageId: 'current', message: { role: 'user', content: '合成问题' } } },
    }) })
    expect((await collect(value.harness.start(identity))).state.status).toBe('completed')
    const body = value.sent[0]!.body as JsonObject
    const schemas = body.tools as { name: string }[]
    expect(schemas.map(tool => tool.name)).toEqual(['call_tool', 'search_tools'])
    const rows = (request: JsonObject) => JSON.parse(JSON.stringify(request.messages), (key, value) =>
      key === 'cache_control' ? undefined : value) as JsonObject[]
    const next = value.sent[1]!.body as JsonObject
    expect(rows(next).slice(0, rows(body).length)).toEqual(rows(body))
    expect(stableJson(body).split(reminder)).toHaveLength(2)
    expect(stableJson(next).split(reminder)).toHaveLength(2)
    await value.provider.close()
  })
  it('标准来源与 Provider 使用同一可信 scope 后可完成真实协议请求', async () => {
    const selection = { modelIdentity: 'model-a', contextWindow: 10000, locale: 'zh-CN', groupChat: false, workspaceBinding: null,
      contextScopeKey: 'opaque-version', contextPolicy: { loadOwnerContext: true, memoryEnabled: true } }
    const source = createCanonicalSourceLoader({ digest, nextId: () => 'entry-source', now: () => 0,
      readSnapshot: async () => ({ ...identity, contextEpoch: 0, context: null, snapshotHash: null, sessionInfoHash: null, snapshotExpiresAt: null, baselineMessageSeq: 0 }),
      currentRevision: async () => 0, select: async () => selection,
      historyReader: { read: async () => ({ baselineSeq: 0, rows: [] }) },
      currentTurn: async () => ({ currentUser: { persistedMessageId: 'current', message: { role: 'user', content: '合成问题' } } }),
      data: { loadTimezone: async () => 'UTC', loadProjects: async () => [], loadEvents: async () => [], loadNotes: async () => [], loadFilesOverview: async () => ({}), loadStylePreferences: async () => ({}), loadImChannels: async () => ({}), loadMemory: async () => ({}), loadImMemory: async () => ({}), loadKnowledge: async () => [] },
      builder: { buildSnapshot: () => ({ systemPrompt: '系统', snapshotContext: '合成快照', sessionInfo: {}, userTimezone: 'UTC' }), buildRequest: () => ({ systemPrompt: '系统', systemInMessages: false, fixedPrefix: [] }) },
    })
    const value = setup([final], { scopeHash: contextAccessScopeHash(identity, selection, digest), sourceLoad: async (scope, signal) => ({ ...await source.load(scope, signal), capabilities: { toolNames: [], tools: [] } }) })
    const result = await collect(value.harness.start(identity))
    expect(result.state.status).toBe('completed')
    expect(value.sent).toHaveLength(1)
    await value.provider.close()
  })
  it.each([
    ['web', 'openai'], ['web', 'anthropic'], ['desktop', 'openai'], ['desktop', 'anthropic'],
  ] as const)('%s 默认组装的 %s 首轮与工具轮支持复用持久快照', async (host, protocol) => {
    const selection = { modelIdentity: 'model-a', contextWindow: 10000, locale: 'zh-CN', groupChat: false, workspaceBinding: null,
      contextPolicy: { loadOwnerContext: true, memoryEnabled: true } }
    const accessScopeHash = contextAccessScopeHash(identity, selection, digest)
    const signal = new AbortController().signal
    const defaultBuilder: ContextSourcePorts['builder'] = host === 'web'
      ? createWebAgentContextBuilder({
        now: () => 0, staticPrompt: () => ({
          base: '固定人格', persona: '', skills: '', policy: '', skillIndex: '', locale: 'zh-CN', timezone: 'UTC', now: new Date(0),
        }),
        sessionInfo: () => ({ stylePreferences: {} }), systemInMessages: () => true,
      })
      : {
        buildSnapshot: data => ({
          systemPrompt: '固定人格', sessionInfo: { stylePreferences: data.stylePreferences }, userTimezone: data.userTimezone,
          snapshotContext: formatSqliteAgentOverview({ projects: [], events: [], notes: [] }, '桌面合成记忆'),
        }),
        buildRequest: snapshot => ({ systemPrompt: '固定人格', systemInMessages: false,
          fixedPrefix: snapshot.snapshotContext ? agentContextSnapshotPrefix(snapshot.snapshotContext) : [] }),
      }
    const ports: ContextSourcePorts = {
      digest, nextId: () => 'entry-source', now: () => 0, currentRevision: async () => 0,
      readSnapshot: async () => ({ ...identity, contextEpoch: 0, context: null, snapshotHash: null, sessionInfoHash: null, snapshotExpiresAt: null, baselineMessageSeq: 0 }),
      select: async () => selection,
      historyReader: { read: async () => ({ baselineSeq: 0, rows: [
        { ...identity, id: '1', messageSeq: 1, role: 'user', content: '上一轮合成问题' },
        { ...identity, id: '2', messageSeq: 2, role: 'assistant', content: '上一轮合成回答' },
      ] }) },
      currentTurn: async () => ({ currentUser: { persistedMessageId: '3', message: { role: 'user', content: '当前合成问题' } } }),
      data: { loadTimezone: async () => 'UTC', loadProjects: async () => [], loadEvents: async () => [], loadNotes: async () => [],
        loadFilesOverview: async () => ({}), loadStylePreferences: async () => ({}), loadImChannels: async () => ({}),
        loadMemory: async () => ({}), loadImMemory: async () => ({}), loadKnowledge: async () => [] },
      builder: defaultBuilder,
    }
    const { config, streamTool, streamFinal } = protocolFixture(protocol)
    async function capture(builder: ContextSourcePorts['builder'], run = identity) {
      const loaded = await createCanonicalSourceLoader({ ...ports, builder }).load(run, signal)
      const requestPrefix = buildFixedRequestPrefix(loaded.input)
      const value = setup([streamTool, streamFinal], { config, scopeHash: accessScopeHash, requestPrefix,
        sourceLoad: async () => ({ ...loaded, capabilities: { toolNames: ['lookup'],
          tools: [{ name: 'lookup', schema: { type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } } }] } }),
      })
      try {
        expect((await collect(value.harness.start(run))).state.status).toBe('completed')
        expect(value.sent).toHaveLength(2)
        const first = stableJson(value.sent[0]!.body)
        expect(first).toContain('固定人格')
        expect(first).toContain('上一轮合成问题')
        expect(first).toContain('lookup')
        expect(stableJson(value.sent[1]!.body)).toContain('原参数')
        return loaded.sourceEffects
      } finally { await value.provider.close() }
    }
    const cold = await capture(defaultBuilder)
    // 下一 Run 复用第一次执行持久化的快照。
    ports.readSnapshot = async () => structuredClone(cold.sessionSnapshot.state)
    const nextRun = { ...identity, runId: 'run-next' }
    const warm = await capture(defaultBuilder, nextRun)
    expect(warm.sessionSnapshot.phase).toBe('hit')
  })
  it('实际OpenAI请求先清孤儿历史再放缓存断点，诊断报告真实删除位置且Canonical原文不变', async () => {
    const probes: ProviderRequestProbe[] = []
    const value = setup([final], { systemPrompt: '', requestPrefix: [{ role: 'system', content: '稳定系统提示' }], history: [{ role: 'user', content: '上一轮用户消息' }, { role: 'tool', tool_call_id: 'stale', content: '合成孤儿结果' }], probeSink: probe => probes.push(probe) })
    const result = await collect(value.harness.start(identity))
    expect(result.state.status).toBe('completed')
    expect((value.sent[0]!.body as JsonObject).messages).toMatchObject([{ role: 'system' }, { role: 'user' }, { role: 'user' }])
    expect(probes.at(-1)!.historySanitization).toEqual({ applied: true, changed: true, removed_messages: 1, modified_messages: 0, first_changed_index: 2 })
    expect(probes.at(-1)!.cacheDiagnostics).toMatchObject({ agent_messages: 3, cache_anchor_indices: [1, 2] })
    expect(probes.at(-1)!.cacheDiagnostics.stable_prefix_digest).toBeTruthy()
    expect(stableJson(result.state.context!.prepared.area.entries)).toContain('合成孤儿结果')
    const completion = vi.mocked(value.context.finalization.complete).mock.calls[0]![0]
    expect((completion.projection as import('@gugu/model-gateway/providers/contracts').ProviderProjection).wire.protectedPrefixRowCount).toBe(1)
    await value.provider.close()
  })
  it.each(['openai', 'responses', 'anthropic', 'ollama'])('%s从实际Harness快照经生产转换器执行三次摘要HTTP，清参裁旧不丢原生wire或固定前缀', async protocol => {
    const f = protocolFixture(protocol), overflow = { status: 400, body: { error: { code: 'context_length_exceeded', message: 'maximum context length exceeded' } } }
    const history: CanonicalMessage[] = [{ role: 'user', content: '最早合成问题' }, { role: 'assistant', content: '最早合成回答' }, { role: 'user', content: '后续合成问题' }, { role: 'assistant', content: '后续合成回答' }]
    const value = setup([f.streamTool, f.streamFinal, overflow, overflow, JSON.stringify(f.completed('已归纳合成历史。'))], { config: f.config, history, requestPrefix: [{ role: 'user', content: '冻结合成前缀' }] })
    const result = await collect(value.harness.start(identity))
    expect(result.state.status, stableJson(result.state)).toBe('completed')
    expect(value.fake.ports.tools.dispatch).toHaveBeenCalledTimes(1)
    const completion = vi.mocked(value.context.finalization.complete).mock.calls[0]![0]
    const projection = completion.projection as import('@gugu/model-gateway/providers/contracts').ProviderProjection, original = structuredClone(projection)
    const transforms = await value.provider.summaryProjection(identity, 'model-a')
    const diagnostic = vi.fn()
    const summary = createCompactionSummarizer<ProviderWire>({ ...identity, stableSystem: completion.requestSystemPrompt, tools: completion.requestTools, contextTokens: 10000, maxOutputTokens: 500, instruction: '归纳合成历史' }, { digest, nextId: () => 'summary', ...transforms, provider: value.provider.branchProvider('model-a'), pauseBeforeRetry: async () => undefined, diagnostic })
    expect(await summary.summarize({ history, compressible: history, previousSummary: null, preserveLatestUser: true, projection })).toBe('已归纳合成历史。')
    expect(value.sent).toHaveLength(5)
    const bodies = value.sent.slice(2).map(request => request.body as JsonObject)
    const rows = (body: JsonObject) => (body.messages ?? body.input) as JsonObject[]
    const first = rows(bodies[0]!).slice(0, -1), stripped = rows(bodies[1]!).slice(0, -1), trimmed = rows(bodies[2]!).slice(0, -1)
    expect(first).toEqual(projection.wire.messages)
    expect(stableJson(first)).toContain('原参数'); expect(stableJson(stripped)).not.toContain('原参数')
    expect(stripped).toHaveLength(first.length); expect(trimmed.length).toBeLessThan(stripped.length)
    expect(stableJson(trimmed)).not.toContain('最早合成问题'); expect(stableJson(trimmed)).toContain('冻结合成前缀')
    expect(trimmed).toEqual(stripped.filter(row => trimmed.some(item => stableJson(item) === stableJson(row))))
    for (const body of bodies) {
      expect(body.system ?? body.instructions).toEqual(bodies[0]!.system ?? bodies[0]!.instructions)
      expect(body.tools).toEqual(bodies[0]!.tools)
      if (protocol === 'responses') expect(stableJson(body)).toContain('synthetic-private')
      if (protocol === 'anthropic') expect(stableJson(body)).toContain('synthetic-signature')
    }
    expect(projection).toEqual(original)
    expect(() => transforms.transformProjection({ ...projection, wire: { ...projection.wire, protectedPrefixRowCount: undefined } }, 'trim-oldest-units')).toThrow(ProviderError)
    expect(() => transforms.transformProjection({ ...projection, wire: { ...projection.wire, identity: { ownerId: 'foreign', sessionId: identity.sessionId } } }, 'strip-tool-inputs')).toThrow(ProviderError)
    await value.provider.close()
  })
  it.each(['openai', 'responses', 'anthropic', 'ollama'])('%s实际摘要终态截断时拒收正文，不能因usage尚未达到预算而接受残缺摘要', async protocol => {
    const f = protocolFixture(protocol), value = setup([f.streamFinal, JSON.stringify(f.completed('不完整摘要', true))], { config: f.config })
    expect((await collect(value.harness.start(identity))).state.status).toBe('completed')
    const completion = vi.mocked(value.context.finalization.complete).mock.calls[0]![0]
    const summary = createCompactionSummarizer<ProviderWire>({ ...identity, stableSystem: completion.requestSystemPrompt, tools: completion.requestTools, contextTokens: 10000, maxOutputTokens: 500, instruction: '归纳合成历史' }, { digest, nextId: () => 'summary', ...await value.provider.summaryProjection(identity, 'model-a'), provider: value.provider.branchProvider('model-a'), pauseBeforeRetry: async () => undefined, diagnostic: vi.fn() })
    expect(await summary.summarize({ history: [], compressible: [], previousSummary: null, preserveLatestUser: true, projection: completion.projection as import('@gugu/model-gateway/providers/contracts').ProviderProjection })).toBe('')
    expect(value.sent).toHaveLength(2)
    await value.provider.close()
  })
  it('实际出站缓存诊断只含数量位置大小和digest，内联图片截断稳定前缀且不推算token或泄漏Schema正文', async () => {
    const probes: ProviderRequestProbe[] = []
    const value = setup([final], { systemPrompt: '', history: [{ role: 'user', content: '稳定合成正文' }], initialImage: true, config: { provider: 'openai', model: 'synthetic', image: true }, probeSink: value => probes.push(value) })
    expect((await collect(value.harness.start(identity))).state.status).toBe('completed')
    const diagnostics = probes.at(-1)!.cacheDiagnostics
    expect(diagnostics).toMatchObject({ cache_supported: true, agent_messages: 2, cache_anchor_indices: [0, 1], cache_anchor_last_index: 1, volatile_image_present: true, volatile_image_first_index: 1, stable_message_count: 1, tool_count: 1, turn_batch_count: 0 })
    expect(diagnostics.tool_schema_bytes).toBeGreaterThan(0); expect(diagnostics.tool_schema_digest).toMatch(/^[a-f0-9]{16}$/)
    expect(diagnostics.cache_prefix_digest).toMatch(/^[a-f0-9]{64}$/); expect(diagnostics.stable_prefix_digest).toMatch(/^[a-f0-9]{64}$/)
    const metadata = stableJson(diagnostics)
    for (const privateValue of ['稳定合成正文', 'lookup', 'aW5pdGlhbA==', 'tokens_estimate']) expect(metadata).not.toContain(privateValue)
    await value.provider.close()
  })
  it('缓存诊断读取实际最终断点：两断点/最后索引2与零turn-batch，不对未发出的输入制造锚点', async () => {
    const probes: ProviderRequestProbe[] = []
    const value = setup([final], { systemPrompt: '', history: [{ role: 'user', content: '上一问' }, { role: 'assistant', content: '上一答' }], probeSink: value => probes.push(value) })
    expect((await collect(value.harness.start(identity))).state.status).toBe('completed')
    expect(probes.at(-1)!.cacheDiagnostics).toMatchObject({ agent_messages: 3, cache_anchor_count: 2, cache_anchor_indices: [0, 2], cache_anchor_last_index: 2, turn_batch_count: 0 })
    await value.provider.close()
  })
  it.each(['openai', 'responses', 'anthropic', 'ollama'])('%s正常对话的实际请求记录稳定历史与动态尾部边界', async protocol => {
    const config = { provider: protocol === 'ollama' ? 'ollama' : protocol === 'anthropic' ? 'anthropic' : 'openai', api_format: protocol, model: 'synthetic-model' }
    const script = protocol === 'openai' ? final : protocol === 'responses' ? `data: ${JSON.stringify({ type: 'response.completed', response: { status: 'completed', output_text: '完成', output: [{ type: 'message', content: [{ type: 'output_text', text: '完成' }] }] } })}\n\n`
      : protocol === 'ollama' ? '{"message":{"content":"完成"},"done":true}\n'
      : [{ type: 'message_start', message: { content: [] } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '完成' } }, { type: 'content_block_stop', index: 0 }, { type: 'message_stop' }].map(event => `data: ${JSON.stringify(event)}\n\n`).join('')
    const value = setup([script], { config, extraReminder: '本Run动态合成提醒' })
    const result = await collect(value.harness.start(identity)); expect(result.state.status).toBe('completed')
    const projection = vi.mocked(value.context.finalization.complete).mock.calls[0]![0].projection as import('@gugu/model-gateway/providers/contracts').ProviderProjection
    const rows = projection.wire.messages
    expect(projection.dynamicTailSize).toBe(1); expect(projection.wire.stableRowCount).toBe(rows.length - 1)
    expect(stableJson(rows.at(-1))).toContain('本Run动态合成提醒')
    await value.provider.close()
  })
  it.each(['过期', '跨Run', '成功收尾'])('私有续接%s后明确拒绝引用，不能静默丢签名继续模型请求', async kind => {
    let now = 0
    const value = setup([], { now: () => now })
    const context = await createCanonicalContextPort(value.context).prepare(identity, new AbortController().signal)
    if (isEarlyExit(context)) throw new Error('合成上下文不应早退')
    const continuationRef = await value.provider.stageContinuation({ identity, round: 1, modelIdentity: context.modelIdentity, accessScopeHash: context.accessScopeHash, areaDigest: context.prepared.digest, value: { private: '合成私有续接' } })
    if (kind === '过期') now = 15 * 60_000
    if (kind === '成功收尾') value.provider.finishRun(identity)
    const target = kind === '跨Run' ? { ...identity, runId: 'other-run' } : identity
    const stream = value.provider.stream({ identity: target, context: { ...context, identity: target, continuationRef }, round: 2, replyChoice: 'reply', signal: new AbortController().signal })
    await expect(stream.next()).rejects.toMatchObject({ code: 'input_rejected' })
    expect(value.sent).toHaveLength(0)
    await value.provider.close()
  })
  it('事务只能读取同一 Run 的私有续接，失败后可重试且修改副本不污染原值', async () => {
    const value = setup([])
    const context = await createCanonicalContextPort(value.context).prepare(identity, new AbortController().signal)
    if (isEarlyExit(context)) throw new Error('合成上下文不应早退')
    const continuationRef = await value.provider.stageContinuation({ identity, round: 2, modelIdentity: context.modelIdentity,
      accessScopeHash: context.accessScopeHash, areaDigest: 'synthetic-digest', value: { private: 'synthetic-secret' } })
    const staged = { ...context, continuationRef }
    await expect(value.provider.withStagedContinuation(staged, async ({ value: privateValue }) => {
      (privateValue as { private: string }).private = 'changed'
      throw new Error('transaction rolled back')
    })).rejects.toThrow('transaction rolled back')
    const restored = await value.provider.withStagedContinuation(staged, async input => input)
    expect(restored).toEqual({ value: { private: 'synthetic-secret' }, round: 2, areaDigest: 'synthetic-digest' })
    await expect(value.provider.withStagedContinuation({ ...staged, identity: { ...identity, ownerId: 'other' } }, async () => null)).rejects.toMatchObject({ code: 'input_rejected' })
    await expect(value.provider.withStagedContinuation({ ...staged, modelIdentity: 'other' }, async () => null)).rejects.toMatchObject({ code: 'input_rejected' })
    await expect(value.provider.withStagedContinuation({ ...staged, accessScopeHash: 'other' }, async () => null)).rejects.toMatchObject({ code: 'input_rejected' })
    value.provider.finishRun(identity)
    await expect(value.provider.withStagedContinuation(staged, async () => null)).rejects.toMatchObject({ code: 'input_rejected' })
    await value.provider.close()
  })
  it.each(['首轮恢复工具', '次轮恢复正文'])('Anthropic缺块%s实际跨Harness工具轮，工具只派发一次且最终正文只输出一次', async mode => {
    const sse = (...events: JsonObject[]) => events.map(event => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`).join('')
    const start: JsonObject = { type: 'message_start', message: { content: [], usage: { input_tokens: 3, output_tokens: 0 } } }
    const bad = sse(start, { type: 'content_block_stop', index: 0 })
    const use: JsonObject = { type: 'tool_use', id: 'lookup-a', name: 'lookup', input: { query: '合成' } }
    const text: JsonObject = { type: 'text', text: '已恢复合成结果。' }
    const normal = (block: JsonObject, reason: string) => sse(start, { type: 'content_block_start', index: 0, content_block: block }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 2 } }, { type: 'message_stop' })
    const json = (block: JsonObject, reason: string) => JSON.stringify({ role: 'assistant', content: [block], stop_reason: reason, usage: { input_tokens: 3, output_tokens: 2 } })
    const scripts = mode === '首轮恢复工具' ? [bad, json(use, 'tool_use'), normal(text, 'end_turn')] : [normal(use, 'tool_use'), bad, json(text, 'end_turn')]
    const value = setup(scripts, { config: { provider: 'anthropic', model: 'claude-sonnet-4-6' } })
    const result = await collect(value.harness.start(identity))
    expect(result.state.status).toBe('completed')
    expect(value.fake.ports.tools.dispatch).toHaveBeenCalledTimes(1)
    expect(value.sent).toHaveLength(3)
    expect(result.events.filter(event => event.type === 'token').map(event => event.payload.text).join('')).toBe('已恢复合成结果。')
    expect(result.state.text).toBe('已恢复合成结果。')
    expect((value.sent[1]!.body as JsonObject).stream).toBe(mode === '首轮恢复工具' ? undefined : true)
    expect((value.sent[2]!.body as JsonObject).stream).toBe(mode === '首轮恢复工具' ? true : undefined)
    await value.provider.close()
  })
  it('真实非聊天JSON分支去思考后解析围栏对象，不把内部JSON当结果', async () => {
    const value = setup([JSON.stringify({ choices: [{ message: { content: '<think>{"ok":false}</think>```json\n{"ok":true}\n```' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3 } })])
    const result = await runContextBranch<ProviderWire>({ ...identity, stableSystem: '固定人格', delta: '返回合成JSON', tools: [], canonicalHistory: [] }, { name: 'reflection', outputMode: 'json' },
      { digest, nextId: () => 'branch', provider: value.provider.branchProvider('model-a'), pauseBeforeRetry: async () => undefined, diagnostic: vi.fn() })
    expect(result).toMatchObject({ ok: true, output: { ok: true }, attempts: 1 })
    expect(value.sent).toHaveLength(1)
    await value.provider.close()
  })
  it('首轮消费初始图片后合法推进Canonical revision并保留正文，后续工具新图片仍正常发送', async () => {
    const value = setup([tool('{"query":"合成"}'), final], { initialImage: true, config: { provider: 'openai', model: 'synthetic-model', image: true } })
    value.fake.ports.tools.dispatch = vi.fn(async () => ({ kind: 'completed' as const, value: [{ type: 'text', text: '合成工具结果' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'dG9vbA==' } }], successful: true, mutated: false }))
    const result = await collect(value.harness.start(identity))
    expect(result.state.status, vi.mocked(value.fake.ports.presentError).mock.calls.map(([error]) => String(error)).join('\n')).toBe('completed')
    expect(stableJson(value.sent[0]!.body)).toContain('aW5pdGlhbA==')
    expect(stableJson(value.sent[1]!.body)).not.toContain('aW5pdGlhbA==')
    expect(stableJson(value.sent[1]!.body)).toContain('dG9vbA==')
    const entry = result.state.context!.prepared.area.entries.find(entry => entry.persistedMessageId === 'current')!
    expect(typeof entry.message.content).toBe('string'); expect(entry.message.content).toContain('读取合成信息')
    expect(entry.revision).toBeGreaterThan(0)
    expect(stableJson(result.state)).not.toContain('base64')
    await value.provider.close()
  })
  it('Anthropic真实工具流等待回答后仍恢复原生签名，问题工具不重派且Canonical不存私有块', async () => {
    const sse = (...events: JsonObject[]) => events.map(event => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`).join('')
    const start: JsonObject = { type: 'message_start', message: { content: [], usage: { input_tokens: 3, output_tokens: 0 } } }
    const end: JsonObject = { type: 'message_stop' }
    const first = sse(start,
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: 'synthetic-native-thinking', signature: 'synthetic-signature' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'question-a', name: 'lookup', input: { query: '合成' } } },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 3 } }, end)
    const second = sse(start,
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '已整理合成回答。' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } }, end)
    const value = setup([first, second], { config: { provider: 'anthropic', model: 'claude-sonnet-4-6', thinking: 'adaptive' } })
    value.fake.ports.tools.dispatch = vi.fn(async call => ({ kind: 'waiting' as const, interaction: { id: 'question', kind: 'question' as const, toolCall: call } }))
    const waiting = await collect(value.harness.start(identity))
    expect(waiting.state.status).toBe('waiting')
    const complete = await collect(value.harness.resume(identity, { interactionId: 'question', receiptId: 'answer', status: 'answered', value: '合成回答' }))
    expect(complete.state.status).toBe('completed')
    expect(value.fake.ports.tools.dispatch).toHaveBeenCalledTimes(1)
    expect(value.sent).toHaveLength(2)
    const body = value.sent[1]!.body as JsonObject
    expect(stableJson(body.messages)).toContain('synthetic-signature')
    expect(stableJson(body.messages)).toContain('合成回答')
    expect(stableJson(complete.state)).not.toContain('synthetic-native-thinking')
    expect(stableJson(complete.state)).not.toContain('synthetic-signature')
    await value.provider.close()
  })
  it('缓存probe接实际发送请求与当前usage，sink异常不阻塞成功且不输出凭据', async () => {
    const probes: unknown[] = []
    const value = setup([final], { probeSink: probe => { probes.push(probe); if (probe.outcome === 'success') throw new Error('合成Collector不可用') }, diagnose: () => { throw new Error('合成诊断端口不可用') } })
    expect((await collect(value.harness.start(identity))).state.status).toBe('completed')
    expect(probes).toHaveLength(2)
    expect(probes[1]).toMatchObject({ outcome: 'success', normalizedUsage: { contextInput: 7 }, rawUsage: { prompt_tokens: 7, completion_tokens: 3 }, wirePrefix: { rowsKey: 'messages' } })
    expect(stableJson(probes)).not.toContain('api_key')
    await value.provider.close()
  })
  it('非法工具JSON只反馈错误，修正后仅派发一次且真实请求带system与配对历史', async () => {
    const value = setup([tool('{"query":'), tool('{"query":"合成"}'), final])
    const result = await collect(value.harness.start(identity))
    expect(result.state.status).toBe('completed')
    expect(value.fake.ports.tools.dispatch).toHaveBeenCalledTimes(1)
    expect(value.sent).toHaveLength(3)
    const bodies = value.sent.map(request => request.body as JsonObject)
    expect(stableJson(bodies[0])).toContain('固定人格')
    expect(stableJson(bodies[1])).toContain('invalid_json')
    expect(stableJson(bodies[2])).toContain('tool_call_id')
    expect(result.events.filter(event => event.type === 'tool_done')).toHaveLength(2)
    expect(value.context.finalization.complete).toHaveBeenCalledTimes(1)
    expect(result.state.usage.contextInput).toBe(7)
    await value.provider.close()
  })
  it('实际出站wire快照供收尾反思使用，绑定checkpoint而非事后重渲染', async () => {
    const value = setup([final])
    await collect(value.harness.start(identity))
    const completion = vi.mocked(value.context.finalization.complete).mock.calls[0]![0]
    const body = value.sent[0]!.body as JsonObject
    // OpenAIAdapter沿用unknown适配器名；协议与模型身份另外精确绑定。
    expect(completion.projection?.wire).toMatchObject({ protocol: 'openai', provider: 'unknown', messages: body.messages })
    expect(completion.requestSystemPrompt).toBe('固定人格')
    expect(completion.projection?.modelIdentity).toBe('model-a')
    expect(stableJson(completion)).not.toContain('api_key')
    const projection = completion.projection as import('@gugu/model-gateway/providers/contracts').ProviderProjection
    await expect(value.provider.completeBranch({ ...identity, ownerId: 'foreign-owner', modelIdentity: 'model-a', stableSystem: '固定人格', delta: '分支', tools: [], projection: projection as import('../../../src/agent/models.js').OpaqueProviderProjection<ProviderWire> })).rejects.toMatchObject({ code: 'input_rejected' })
    expect(value.sent).toHaveLength(1)
    await value.provider.close()
  })
})

describe('共享重试、池与前缀协调契约', () => {
  it.each(['ReadTimeout', 'ReadError', 'RemoteProtocolError', 'WriteError', 'CloseError'])('原始%s在真实Chat/Responses流中按输出事实重试，诊断别名不导致异常重放', async name => {
    for (const protocol of ['openai', 'responses']) for (const emitted of [false, true]) {
      let requests = 0
      const cancel = vi.fn(), selected = providerSelection({ provider: 'openai', api_format: protocol, model: 'synthetic' })
      const token = protocol === 'openai' ? chat({ choices: [{ delta: { content: '合成正文' }, finish_reason: 'stop' }] }).split('data: [DONE]')[0]! : `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: '合成正文' })}\n\n`
      const end = protocol === 'openai' ? final : `data: ${JSON.stringify({ type: 'response.completed', response: { status: 'completed', output: [], output_text: '完成' } })}\n\n`
      const dependencies = { digest, transport: { request: async () => { const first = ++requests === 1; return { status: 200, headers: {}, cancel, body: (async function* () {
        if (first) { if (emitted) yield encode(token); throw Object.assign(new Error('合成私密上游异常'), { name }) }
        yield encode(end)
      })() } } } }
      const input = invocation({ config: selected.config, policy: selected.policy }), events: ProviderEvent[] = []
      const run = async () => { for await (const event of streamWithRetry(() => selected.driver.stream(input, dependencies), input.signal, { clock: { now: () => 0, sleep: async () => undefined } })) events.push(event) }
      if (emitted) await expect(run()).rejects.toMatchObject({ code: name === 'ReadTimeout' ? 'timeout' : 'network', options: { outputStarted: true } })
      else { await run(); expect(events.at(-1)).toMatchObject({ type: 'complete' }); expect(events.find(event => event.type === 'retry')).toMatchObject({ errorCode: name === 'ReadTimeout' ? 'timeout' : 'transport' }) }
      expect(requests).toBe(emitted ? 1 : 2); expect(cancel).toHaveBeenCalledTimes(requests)
      expect(stableJson(events)).not.toContain('合成私密上游异常')
    }
  })
  it.each(['openai', 'responses'])('真实%s分支按最终body参数协调，动态任务不改变键而输出预算改变键，无稳定历史不协调', async protocol => {
    const keys: string[] = []
    const coordinator: PrefixCoordinator = { run: async (key, _signal, operation) => { keys.push(key); return operation() } }
    const json = JSON.stringify(protocol === 'responses' ? { status: 'completed', output_text: '完成' } : { choices: [{ message: { content: '完成' }, finish_reason: 'stop' }] })
    const value = setup(Array.from({ length: 6 }, () => json), { coordinator, config: { provider: 'openai', model: 'synthetic-model', api_format: protocol } })
    const branch = { ...identity, modelIdentity: 'model-a', stableSystem: '固定规则', tools: [], canonicalHistory: [{ role: 'user' as const, content: '稳定历史' }], cacheSingleflight: true }
    await value.provider.completeBranch({ ...branch, delta: '任务甲', maxOutputTokens: 10 })
    await value.provider.completeBranch({ ...branch, delta: '任务乙', maxOutputTokens: 10 })
    await value.provider.completeBranch({ ...branch, delta: '任务乙', maxOutputTokens: 20 })
    await value.provider.completeBranch({ ...branch, canonicalHistory: [], delta: '任务甲', maxOutputTokens: 10 })
    await value.provider.completeBranch({ ...branch, canonicalHistory: [{ role: 'user', content: '不同稳定历史' }], delta: '任务甲', maxOutputTokens: 10 })
    await value.provider.completeBranch({ ...branch, tools: [{ type: 'function', function: { name: 'lookup', parameters: { type: 'object' } } }], delta: '任务甲', maxOutputTokens: 10 })
    expect(keys).toHaveLength(5); expect(keys[0]).toBe(keys[1]); expect(keys[2]).not.toBe(keys[0]); expect(keys[3]).not.toBe(keys[0]); expect(keys[4]).not.toBe(keys[0])
    expect(keys.every(key => /^[a-f0-9]{64}$/.test(key))).toBe(true)
    const budget = protocol === 'responses' ? 'max_output_tokens' : 'max_tokens'
    expect((value.sent[0]!.body as JsonObject)[budget]).toBe(10)
    expect((value.sent[2]!.body as JsonObject)[budget]).toBe(20)
    await value.provider.close()
  })
  it('缓存协调按主动或显式缓存能力门控，none不等于明确禁止显式缓存', () => {
    const policy = { ...openaiPolicy, capabilities: (config: ProviderConfig) => ({ ...openaiPolicy.capabilities(config), cache_mode: 'none' as const }), explicitCache: (config: ProviderConfig) => config.model === 'cached' }
    expect(providerCacheSupported(policy, { model: 'cached' })).toBe(true)
    expect(providerCacheSupported(policy, { model: 'uncached' })).toBe(false)
  })
  it('取消原因正文不通过预取消HTTP和独立请求抛出，也不开始网络请求', async () => {
    const controller = new AbortController(); controller.abort(new Error('合成私密取消原因'))
    const request = vi.fn(async () => { throw new Error('不应发请求') })
    await expect(requestJson({ transport: { request }, digest }, { url: 'https://provider.example/v1/models', method: 'GET', headers: {} }, controller.signal)).rejects.toMatchObject({ code: 'cancelled', message: '模型请求已取消' })
    const value = setup([])
    await expect(value.provider.completeText(identity, 'model-a', '合成正文', 20, controller.signal)).rejects.toMatchObject({ code: 'cancelled', message: '模型请求已取消' })
    expect(request).not.toHaveBeenCalled(); expect(value.sent).toHaveLength(0)
    await value.provider.close()
  })
  it('分支及独立请求探针保存实际请求和raw usage，诊断失败不会把成功变为错误', async () => {
    const json = JSON.stringify({ choices: [{ message: { content: '完成' }, finish_reason: 'stop' }], usage: { prompt_tokens: 4, completion_tokens: 2 } })
    const probes: unknown[] = []
    const value = setup([json, json], { probeSink: probe => { probes.push(probe); throw new Error('合成Collector故障') }, diagnose: () => { throw new Error('合成诊断故障') } })
    expect(await value.provider.completeText(identity, 'model-a', '独立合成请求')).toBe('完成')
    expect((await value.provider.completeBranch({ ...identity, modelIdentity: 'model-a', stableSystem: '合成规则', delta: '分支合成请求', tools: [], canonicalHistory: [] })).output).toBe('完成')
    expect(probes).toHaveLength(4)
    for (const probe of [probes[1], probes[3]]) expect(probe).toMatchObject({ outcome: 'success', rawUsage: { prompt_tokens: 4, completion_tokens: 2 }, normalizedUsage: { contextInput: 4 } })
    await value.provider.close()
  })
  it('Core观测端口记录反思分支的实际请求、usage和完成输出', async () => {
    const observations: AgentObservation[] = []
    const json = JSON.stringify({ choices: [{ message: { content: '合成分支输出' }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2 } })
    const value = setup([json], { observation: { record: event => observations.push(event) } })
    await value.provider.completeBranch({ ...identity, modelIdentity: 'model-a', stableSystem: '合成系统', delta: '合成分支输入', tools: [], canonicalHistory: [] })
    expect(observations.map(event => `${event.kind}:${event.name}`)).toEqual(['provider:request', 'provider:usage', 'provider:complete'])
    expect(observations[0]).toMatchObject({ input: { messages: expect.arrayContaining([{ role: 'user', content: '合成分支输入' }]) }, attributes: { purpose: 'branch' } })
    expect(observations[1]).toMatchObject({ usage: { input: 5, output: 2 }, attributes: { purpose: 'branch' } })
    expect(observations[2]).toMatchObject({ output: '合成分支输出', status: 'success', attributes: { purpose: 'branch' } })
    await value.provider.close()
  })
  it('独立反思追踪记录实际系统提示词和消息，并移除配置中的模型密钥', async () => {
    const observations: AgentObservation[] = []
    const apiKey = 'synthetic-reflection-key'
    const value = setup([JSON.stringify({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }] })], {
      config: { ...protocolFixture('openai').config, api_key: apiKey },
      observation: { record: event => observations.push(event) },
    })
    const observationIdentity = { ...identity, runId: 'reflection-fixture' }
    const delta = `合成反思证据 ${apiKey}`
    await value.provider.completeBranch({
      ...identity, observationIdentity, modelIdentity: 'model-a', scenario: 'reflection',
      stableSystem: '合成反思规则', delta, tools: [],
    })
    const request = value.sent[0]!.body as JsonObject
    const messages = request.messages as JsonObject[]
    expect(messages[0]).toMatchObject({ role: 'system' })
    expect(JSON.stringify(messages[0])).toContain('合成反思规则')
    expect(messages[1]).toEqual({ role: 'user', content: delta })
    expect(observations[0]).toMatchObject({
      identity: observationIdentity, attributes: { branch_name: 'reflection' },
    })
    expect(observations[0]?.input).toEqual({
      ...request, messages: [messages[0], { ...messages[1], content: '合成反思证据 [凭据]' }],
    })
    expect(JSON.stringify(observations)).not.toContain(apiKey)
    await value.provider.close()
  })
  it('Core观测端口记录分支Provider失败类别但不泄漏上游错误正文', async () => {
    const observations: AgentObservation[] = []
    const value = setup([{ status: 401, body: { message: 'synthetic upstream detail must not enter trace' } }], { observation: { record: event => observations.push(event) } })
    await expect(value.provider.completeBranch({ ...identity, modelIdentity: 'model-a', stableSystem: '合成系统', delta: '合成分支输入', tools: [], canonicalHistory: [] })).rejects.toMatchObject({ code: 'authentication' })
    expect(observations.map(event => `${event.kind}:${event.name}`)).toEqual(['provider:request', 'provider:complete'])
    expect(observations[1]).toMatchObject({ status: 'error', attributes: { purpose: 'branch', error_code: 'authentication' } })
    expect(JSON.stringify(observations)).not.toContain('synthetic upstream detail')
    await value.provider.close()
  })
  it('缓存指纹仅覆盖最后锚点前缀，动态尾部改变不使稳定前缀失配', () => {
    const build = (tail: string, stable = '固定合成上下文', tools: JsonObject[] = []) => {
      const values: unknown[] = []
      new RequestProbe({ tools, messages: [{ role: 'user', content: [{ type: 'text', text: stable, cache_control: { type: 'ephemeral' } }] }, { role: 'user', content: tail }] }, { id: 'probe', digest, now: () => 0, sink: value => values.push(value) })
      return values[0] as { wirePrefix: { digest: string; rowCount: number } }
    }
    expect(build('动态甲').wirePrefix).toEqual(build('动态乙').wirePrefix)
    expect(build('动态甲').wirePrefix.rowCount).toBe(1)
    expect(build('动态甲', '不同稳定历史').wirePrefix.digest).not.toBe(build('动态甲').wirePrefix.digest)
    expect(build('动态甲', undefined, [{ name: 'lookup' }]).wirePrefix.digest).not.toBe(build('动态甲').wirePrefix.digest)
  })
  it('模型列表经过真实诊断请求映射，原生Ollama用tags，控制字符凭据在发请求前拒绝', async () => {
    expect(providerDiagnosticRequest({ provider: 'ollama', model: 'synthetic', ollama_api_mode: 'native' }, 'models').url).toMatch(/\/api\/tags$/)
    expect(() => normalizedApiKey('synthetic\nsecret')).toThrow(ProviderError)
    const request = vi.fn(async () => ({ status: 200, headers: {}, body: collectSource([encode('{"data":[{"id":"synthetic-model"}]}')]), cancel: vi.fn() }))
    expect(await listProviderModels({ provider: 'openai', model: 'synthetic' }, { transport: { request }, digest }, new AbortController().signal)).toEqual([{ id: 'synthetic-model' }])
    expect(request.mock.calls[0]).toBeDefined()
  })
  it('池关闭和诊断同时失败仍回收scope，等待close不产生未处理拒绝', async () => {
    const pool = new ProviderClientPool({ diagnose: () => { throw new Error('合成诊断故障') } })
    const client = { close: vi.fn(async () => { throw new Error('合成关闭故障') }) }
    pool.get('run', 'key', () => client)
    await expect(pool.close()).resolves.toBeUndefined()
    expect(client.close).toHaveBeenCalledTimes(1)
  })
  it('MiniMax尾标记跨增量截断且不吞普通厂商同字面文本，思考精确标签不误伤正文', () => {
    const minimax = new ProviderStreamSanitizer(['[e~[', ']<]minimax'])
    expect(minimax.feed('正常回复\n```python\nprint(1)\n```[e')).toBe('正常回复\n```python\nprint(1)\n```')
    expect(minimax.feed('~[\n内部泄漏')).toBe(''); expect(minimax.flush()).toBe('')
    const normal = new ProviderStreamSanitizer()
    expect(normal.feed('说明一下 [e~[ 这段文本')).toBe('说明一下 [e~[ 这段文本')
    expect(normal.feed('前文<thi')).toBe('前文'); expect(normal.feed('nk>内部')).toBe('')
    expect(normal.feed('判断</thi')).toBe(''); expect(normal.feed('nk>后文')).toBe('后文'); expect(normal.flush()).toBe('')
    const math = new ProviderStreamSanitizer(); expect(math.feed('1 <')).toBe('1 '); expect(math.flush()).toBe('<')
    const partial = new ProviderStreamSanitizer(); partial.feed('<thi'); expect(partial.flush()).toBe('')
    const unclosed = new ProviderStreamSanitizer(); expect(unclosed.feed('可见<think>私有合成片段')).toBe('可见'); expect(unclosed.flush()).toBe('')
    const ordinary = new ProviderStreamSanitizer(); expect(ordinary.feed('正常回复。')).toBe('正常回复。'); expect(ordinary.flush()).toBe('')
    const words = new ProviderStreamSanitizer(); expect(words.feed('thinking普通单词<think>隐藏</think>可见')).toBe('thinking普通单词可见'); expect(words.flush()).toBe('')
    expect(stripThinking('thinking不是标签，<think>隐藏</think>保留')).toBe('thinking不是标签，保留')
    expect(stripThinking('<think>未闭合')).toBe(''); expect(stripThinking('<thi')).toBe('<thi')
    expect(stripThinking('<THINK>普通字面</THINK>')).toBe('<THINK>普通字面</THINK>')
  })
  it('无输出限流退避一次，重试码供Harness识别；新attempt的usage明确归零为未知', async () => {
    let attempts = 0
    const source = () => (async function* (): AsyncGenerator<ProviderEvent> {
      attempts++
      if (attempts === 1) { yield { type: 'usage', usage: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0, contextInput: 100 } }; throw new ProviderError('rate_limit', { retryable: true }) }
      yield { type: 'complete', text: '完成', calls: [] }
    })()
    const sleep = vi.fn(async () => undefined)
    const events = await all(streamWithRetry(source, new AbortController().signal, { clock: { now: () => 0, sleep } }))
    expect(attempts).toBe(2); expect(sleep).toHaveBeenCalledWith(5000, expect.any(AbortSignal))
    expect(events.find(event => event.type === 'retry')).toMatchObject({ errorCode: 'rate_limited' })
    const usages = events.filter((event): event is Extract<ProviderEvent, { type: 'usage' }> => event.type === 'usage')
    expect(usages.at(-1)!.usage.contextInput).toBeNull()
  })
  it('收到正文或私有输出事实后即使上游繁忙也不重放，错误正文不进入安全错误', async () => {
    const open = vi.fn(() => (async function* (): AsyncGenerator<ProviderEvent> { yield { type: 'token', text: '部分正文' }; throw new ProviderError('busy', { retryable: true }) })())
    await expect(all(streamWithRetry(open, new AbortController().signal))).rejects.toMatchObject({ code: 'busy' })
    expect(open).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(classifyProviderError({ status: 401, body: { message: 'private-token/正文' } }))).not.toContain('private-token')
  })
  it('MiniMax普通HTTP529不被业务码分类吞掉，2013窗口超限不重试', () => {
    expect(classifyProviderError({ response: { status_code: 429 } })).toMatchObject({ code: 'rate_limit', options: { status: 429, retryable: true } })
    expect(classifyProviderError({ cause: { response: { status_code: 401 } } })).toMatchObject({ code: 'authentication', options: { status: 401, retryable: false } })
    expect(classifyProviderError({ status_code: 600 }).options.status).toBeUndefined()
    for (const status of [399, 400, 503, 599, 600]) expect(classifyProviderError({ status_code: status }).options.status).toBe(status >= 400 && status <= 599 ? status : undefined)
    expect(classifyProviderError(new Error('合成内部错误')).options.status).toBeUndefined()
    expect(classifyProviderError({ status: 529 }, { providerUrl: 'https://api.minimaxi.com/anthropic/v1/messages' })).toMatchObject({ code: 'busy', options: { retryable: true } })
    expect(classifyProviderError({ status: 400, body: { error: { type: 'invalid_request_error', code: 2013, message: 'context window exceeds limit' } } }, { providerUrl: 'https://api.minimaxi.com/anthropic/v1/messages' })).toMatchObject({ code: 'context_overflow', options: { retryable: false } })
  })
  it('排队调用取消立即退出但第三个请求不越过仍运行的首请求，也不共享答案', async () => {
    const coordinator = new InProcessPrefixCoordinator(), started = deferred<void>(), release = deferred<void>()
    const first = coordinator.run('prefix', new AbortController().signal, async () => { started.resolve(); await release.promise; return '一' })
    await started.promise
    const controller = new AbortController(), skipped = vi.fn(async () => '不应运行')
    const second = coordinator.run('prefix', controller.signal, skipped); controller.abort()
    await expect(second).rejects.toMatchObject({ code: 'cancelled' })
    const next = vi.fn(async () => '三'), third = coordinator.run('prefix', new AbortController().signal, next)
    await Promise.resolve(); expect(next).not.toHaveBeenCalled()
    release.resolve(); expect(await first).toBe('一'); expect(await third).toBe('三'); expect(skipped).not.toHaveBeenCalled()
  })
  it('客户端复用只发生在相同凭据/网络键，最后scope退出才延迟关闭且新scope可取消关闭', async () => {
    let callback: () => void = () => undefined
    const clear = vi.fn(), client = { close: vi.fn(async () => undefined) }, factory = vi.fn(() => client)
    const pool = new ProviderClientPool({ timers: { set: action => { callback = action; return 1 }, clear } })
    expect(pool.get('a', 'key', factory)).toBe(pool.get('b', 'key', factory)); expect(factory).toHaveBeenCalledTimes(1)
    pool.finish('a'); expect(client.close).not.toHaveBeenCalled()
    pool.finish('b'); pool.get('c', 'key', factory); expect(clear).toHaveBeenCalledWith(1)
    callback(); expect(client.close).not.toHaveBeenCalled()
    pool.finish('c'); callback()
    const fresh = { close: vi.fn(async () => undefined) }
    expect(pool.get('d', 'key', () => fresh)).toBe(fresh); expect(fresh).not.toBe(client)
    await pool.close(); expect(client.close).toHaveBeenCalledTimes(1); expect(fresh.close).toHaveBeenCalledTimes(1)
    const key = providerConfigKey('openai', { baseUrl: 'https://provider.example/v1', apiKey: 'synthetic-secret', headers: {}, timeout: 10 }, digest)
    expect(key).toMatch(/^[a-f0-9]{64}$/); expect(key).not.toContain('synthetic-secret')
    expect(providerConfigKey('openai', { baseUrl: 'https://provider.example/v1', apiKey: 'synthetic-a', headers: {}, timeout: 10 }, digest))
      .not.toBe(providerConfigKey('openai', { baseUrl: 'https://provider.example/v1', apiKey: 'synthetic-b', headers: {}, timeout: 10 }, digest))
  })
})

it('模型投影统一包装工具并保留历史原文、调用配对和原生媒体', () => {
  const shell = { ok: false, stdout: '【原始输出】\n```\n另一行\n', stderr: '失败', exit_code: 2, scope: 'system', network_access: 'host' }
  const values = [
    { name: 'get_project', value: { id: 42, name: '合成项目', client: '小北', location: { kind: 'sandbox', value: '/project/2026/11/合成项目 #42' } } },
    { name: 'list_projects', value: [{ id: 42, name: '合成项目' }] },
    { name: 'global_search', value: { total: 0, groups: [] } },
    { name: 'shell', value: shell, error: true },
    { name: 'shell', value: { status: 'unknown' }, error: true },
    { name: 'lookup', value: { untouched: true } },
    { name: 'create_project', value: { project_id: 42, name: '合成项目', stage_details: [{ key: 's0', todo_count: 2 }] } },
    { name: 'update_stage', value: { error: '阶段不存在', hint: '请检查阶段键' }, error: true },
    { name: 'get_upcoming', value: { from: '2026-11-23', to: '2026-11-30', count: 3, items: [
      { kind: 'deadline', date: '2026-11-26', title: '材料截止', event_id: 8 },
      { kind: 'project_deadline', date: '2026-11-25', title: '合成项目', project_id: 42 },
      { kind: 'event', date: '2026-11-25', title: '开会', event_id: 7, project_id: 42 },
    ] } },
  ]
  const messages: CanonicalMessage[] = [{ role: 'user', content: values.map(({ name, value, error }, index) => ({
    type: 'tool_result', tool_name: name, tool_call_id: String(index), content: JSON.stringify(value),
    ...(error ? { is_error: true } : {}),
  })) }]
  const original = structuredClone(messages)
  const [projected] = formatToolResults(messages)
  const blocks = projected!.content as { tool_call_id: string; content: string; is_error?: boolean }[]
  expect(blocks.map(block => block.tool_call_id)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8'])
  expect(blocks[0]!.content).toContain('[location]\n  [kind]sandbox\n  [value]/project/2026/11/合成项目 #42')
  expect(blocks[0]!.content).toContain('[client]小北')
  expect(blocks[1]!.content).toBe('[tool_result]list_projects · success\n[items]\n  [1]\n    [id]42\n    [name]合成项目')
  expect(blocks[2]!.content).toContain('[total]0\n[groups][]')
  expect(blocks[3]).toMatchObject({ is_error: true })
  expect(blocks[3]!.content).toMatch(/^\[tool_result\]shell · error/u)
  expect(blocks[3]!.content).not.toMatch(/\[(ok|scope|network_access)\]/u)
  expect(blocks[3]!.content).toContain('[exit_code]2')
  expect(blocks[3]!.content).toContain('````\n' + shell.stdout + '````')
  expect(blocks[4]!.content).toContain('shell · unknown')
  expect(blocks[5]!.content).toBe('[tool_result]lookup · success\n[untouched]true')
  expect(blocks[6]!.content).toContain('[todo_count]2')
  expect(blocks[7]!.content).toContain(' · error\n[error]阶段不存在\n[hint]请检查阶段键')
  expect(blocks[8]!.content).toContain('[from]2026-11-23\n[to]2026-11-30\n[items]')
  expect(blocks[8]!.content).toContain('[event_id]7')
  expect(messages).toEqual(original)
  const media: CanonicalMessage[] = [{ role: 'user', content: [{
    type: 'tool_result', tool_name: 'global_search', tool_call_id: 'media',
    content: [{ type: 'image', source: { type: 'base64', data: 'AAAA' } }],
  }] }]
  expect(formatToolResults(media)).toEqual(media)
})

it('日历回执展示事件标识、时间、提醒与批量结果', () => {
  const reminders = [{ lead_minutes: 15, channels: ['qq'], enabled: true, delivery_mode: 'owner_private' }]
  const format = (name: string, value: unknown, isError = false) => formatToolResult(name, JSON.stringify(value), isError)

  expect(format('get_current_time', { date: '2026-11-25', time: '09:00:00', timezone: 'Asia/Shanghai' }))
    .toContain('[timezone]Asia/Shanghai')
  const list = format('list_events', [{ id: 7, title: '周会', time: null, project_id: 42, reminders }])
  for (const field of ['[id]7', '[project_id]42', '[time]null', '[lead_minutes]15', '[delivery_mode]owner_private'])
    expect(list).toContain(field)
  expect(format('list_events', [])).toContain('[items][]')
  expect(format('create_event', { success: true, event_id: 7, reminders })).toContain('[event_id]7')
  expect(format('update_event', { success: true, event_id: 7, reminders: [] })).toContain('[reminders][]')
  const deletion = format('delete_event', { success: true, deleted_count: 1, results: [{ success: false, deleted_event_id: 7, deleted_reminders: 2 }] })
  expect(deletion).toContain('[deleted_count]1')
  expect(deletion).toContain('[success]false')
  expect(deletion).toContain('[deleted_event_id]7')
  expect(deletion).toContain('[deleted_reminders]2')
  const failure = format('update_event', { error: '事件标题重名', candidates: [{ id: 7, title: '周会' }] })
  expect(failure).toContain(' · error\n[error]事件标题重名\n[candidates]')
  expect(failure).toContain('[id]7')
})

it('回放旧的 Shell 回执时隐藏时限快照，保留状态、日志原文和外部工具同名字段', () => {
  const task = { task_id: 'bg_example', status: 'timed_out', max_runtime_seconds: 1200, idle_timeout_seconds: 600 }
  const raw = [
    ['shell', task],
    ['background_task', { ...task, content: '日志提到 max_runtime_seconds' }],
    ['background_task', { items: [task] }],
    ['mcp_example_list', task],
  ] as const
  const history: CanonicalMessage[] = [{ role: 'user', content: raw.map(([tool_name, value], index) => ({
    type: 'tool_result', tool_name, tool_call_id: String(index), content: JSON.stringify(value),
  })) }]
  const original = structuredClone(history)
  const [message] = formatToolResults(history)
  const blocks = message!.content as { content: string }[]
  for (const { content } of blocks.slice(0, 3)) {
    expect(content).toContain('[task_id]bg_example')
    expect(content).toContain('[status]timed_out')
    expect(content).not.toMatch(/\[(max_runtime_seconds|idle_timeout_seconds)\]/u)
  }
  expect(blocks[1]!.content).toContain('日志提到 max_runtime_seconds')
  expect(blocks[3]!.content).toContain('[max_runtime_seconds]1200')
  expect(history).toEqual(original)
})

it('内部关联字段仅从对应回执移除，保留可操作标识与外部工具同名数据', () => {
  const format = (name: string, value: unknown) => formatToolResult(name, JSON.stringify(value), false)
  const task = { task_id: 'task', run_id: 'internal', tool_call_id: 'internal' }
  expect(format('background_task', { items: [task] })).not.toContain('internal')
  expect(format('background_task', task)).toContain('[task_id]task')
  expect(format('mcp_example_list', task)).toContain('[run_id]internal')
  expect(format('use_skill', { _capability_usage: { owner_fingerprint: 'internal' }, content: '正文' }))
    .toBe('[tool_result]use_skill · success\n[content]正文')
  expect(format('create_project', { stages: ['规划'], stage_details: [{ label: '规划', key: 's0' }] }))
    .not.toContain('[stages]')
  expect(format('create_project', { stages: ['规划'], stage_details: [] })).toContain('[stages]')
  expect(format('list_mail', { accounts: ['示例'], items: [], marked_read: 0, mark_read_failed: 1 }))
    .toBe('[tool_result]list_mail · success\n[accounts]\n  [1]示例\n[mark_read_failed]1')
  expect(format('group_context_search', { keyword: '关键词', queries: ['关键词'] })).not.toContain('[keyword]')
  expect(format('get_project', { tool: 'get_project', error: '无权限', _schema_recovery: true }))
    .toBe('[tool_result]get_project · error\n[error]无权限')
})

it('笔记只去除有正文替代的预览，检索总量、空结果和异常邮箱仍可见', () => {
  const format = (name: string, value: unknown) => formatToolResult(name, JSON.stringify(value), false)
  const detail = { content_md: '# 标题', numbered_content: 'L1:# 标题', content_plain: '冗余', preview: '冗余', version: 9 }
  const note = format('note_get', { node: detail })
  expect(note).not.toContain('冗余')
  expect(note).toBe('[tool_result]note_get · success\n[node]\n  [version]9\n  [content]L1:# 标题')
  expect(format('note_get', { node: { ...detail, content_md: '' } })).toContain('[content]""')
  expect(format('note_search', { matches: [detail, { preview: '仅摘要' }] })).toContain('[preview]仅摘要')
  for (const name of ['note_create', 'note_update', 'note_restore'])
    expect(format(name, { note: detail })).not.toContain('冗余')
  expect(format('global_search', { query: '示例', queries: ['示例'], total: 12 })).not.toContain('[query]')
  expect(format('list_recent_attachments', { count: 12, items: [] })).toContain('[count]12')
  expect(format('list_mail', { items: [], accounts: [], unavailable_accounts: ['示例'] }))
    .toContain('[items][]\n[unavailable_accounts]\n  [1]示例')
})

it('历史调用补齐工具名，等待确认不暴露交互标识，媒体引用保留顺序', () => {
  const image = { type: 'image', data: 'AAAA' }
  const messages: CanonicalMessage[] = [
    { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'ask_user' }] },
    { role: 'user', content: [
      { type: 'tool_result', tool_use_id: 'a', content: '{"pending":true,"interaction_id":"internal","kind":"question"}' },
      { type: 'tool_result', tool_name: 'view_media', content: [{ type: 'text', text: '示例' }, image] },
    ] },
  ]
  expect(formatToolResults(messages)[1]?.content).toMatchObject([
    { tool_use_id: 'a', content: '[tool_result]ask_user · waiting\n[kind]question' },
    { content: [{ type: 'text', text: '[tool_result]view_media · success\n[text]示例' }, image] },
  ])
  const summary = historyCompactionMessages(messages.map((message, i) => ({
    id: String(i), role: message.role, content_json: message.content, content: '', effective: i,
  })))
  expect(summary[1]?.content).toContain('[tool_result]ask_user · waiting')
  expect(summary[1]?.content).not.toContain('internal')
  expect(formatToolResult('update_client', JSON.stringify('{"error":"联系人不存在"}'), true))
    .toBe('[tool_result]update_contact · error\n[error]联系人不存在')
  expect(formatToolResult('lookup', '普通正文', false)).toContain('[value]普通正文')
  expect(formatToolResult('mcp_example_read', '['.repeat(5000) + '0' + ']'.repeat(5000), false)).toContain('[1]0')
})

describe('首轮标题生成', () => {
  const completion: Parameters<CanonicalContextPorts['finalization']['complete']>[0] = {
    identity, modelIdentity: 'model-a', text: '这是首轮回复。', accessScopeHash: digest(identity),
    request: null, projection: null, requestSystemPrompt: '', requestTools: [],
    providerContextInput: null, providerCompacted: false, hadTools: false,
  }

  it('模型未在截止前响应时，记录失败且交不出候选标题', async () => {
    const diagnose = vi.fn()
    const value = setup([signal => new Promise<string>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })], { diagnose })
    const updateTitle = vi.fn()
    value.provider.scheduleSessionTitle(completion, async (_input, complete) => {
      updateTitle(await complete('生成标题'))
    })
    await value.provider.close()
    expect(value.sent).toHaveLength(1)
    expect(updateTitle).not.toHaveBeenCalled()
    expect(diagnose).toHaveBeenCalledWith('session_title_failed', expect.any(Error))
  }, 25_000)

  it('模型超过旧的五秒期限后仍能返回候选标题', async () => {
    const response = JSON.stringify({ choices: [{ message: { content: '办公文件测试' }, finish_reason: 'stop' }] })
    const value = setup([async signal => {
      await new Promise(resolve => setTimeout(resolve, 5_100))
      signal.throwIfAborted()
      return response
    }])
    const updateTitle = vi.fn()
    value.provider.scheduleSessionTitle(completion, async (_input, complete) => {
      updateTitle(await complete('生成标题'))
    })
    await value.provider.close()
    expect(updateTitle).toHaveBeenCalledWith('办公文件测试')
  }, 10_000)

  it('Anthropic 使用协议必填的模型预算而非标题专用预算', async () => {
    const response = JSON.stringify({ content: [{ type: 'text', text: '办公文件测试' }], stop_reason: 'end_turn' })
    const value = setup([response], { config: { provider: 'anthropic', model: 'synthetic-model', max_tokens: 2048 } })
    const updateTitle = vi.fn()
    value.provider.scheduleSessionTitle(completion, async (_input, complete) => {
      updateTitle(await complete('生成标题'))
    })
    await value.provider.close()
    expect(value.sent[0]?.body).toMatchObject({ max_tokens: 2048 })
    expect(updateTitle).toHaveBeenCalledWith('办公文件测试')
  })

  it.each([
    { content: '办公文件测试', finishReason: 'stop', expected: '办公文件测试' },
    { content: '', finishReason: 'length', expected: '' },
  ])('按模型返回处理标题（$finishReason）', async ({ content, finishReason, expected }) => {
    const value = setup([JSON.stringify({
      choices: [{ message: { content }, finish_reason: finishReason }],
      usage: { prompt_tokens: 12, completion_tokens: finishReason === 'length' ? 40 : 6 },
    })])
    const result = vi.fn()
    value.provider.scheduleSessionTitle(completion, async (_input, complete) => {
      result(await complete('生成标题'))
    })
    await value.provider.close()
    expect(value.sent[0]?.body).not.toHaveProperty('max_tokens')
    expect(result).toHaveBeenCalledWith(expected)
  })
})

it('余额不足只识别明确的 HTTP 402 合约，且不重试', () => {
  const body = { error: { code: 'insufficient_credits', message: 'synthetic raw message' } }
  const error = classifyProviderError({ status: 402, body })
  expect(error.code).toBe('insufficient_credits')
  expect(error.options.retryable).toBe(false)
  expect(error.message).not.toContain(body.error.message)
  expect(classifyProviderError({ status: 402, body: { error: { code: 'other' } } }).code).toBe('upstream')
  expect(classifyProviderError({ status: 500, body }).code).toBe('upstream')
})

it('MiniMax 1008 提示检查订阅，不能跳转咕咕云充值或重试', () => {
  const response = { status: 402, body: { error: { code: '1008', message: 'synthetic-private' } } }
  const error = classifyProviderError(response, { providerUrl: 'https://api.minimax.cn/anthropic/v1/messages' })
  expect(error).toMatchObject({ code: 'minimax_balance_insufficient', options: { retryable: false } })
  expect(error.message).not.toContain('synthetic-private')
  expect(classifyProviderError(response, { providerUrl: 'https://other.example/v1' }).code).not.toBe(error.code)
})

it('prepare 阶段 accessScopeHash 变化时记录安全的 prepareReason，且不发起上游请求', async () => {
  const write = vi.fn()
  const value = setup([], { scopeHash: digest('changed-scope'), log: { write } })
  const result = await collect(value.harness.start(identity))
  expect(result.state.status).toBe('failed')
  expect(value.sent).toHaveLength(0)
  const logged = write.mock.calls.map(([entry]) => entry).find(entry => entry.event === 'agent.provider.error')
  expect(logged?.attributes).toMatchObject({
    providerErrorCode: 'input_rejected',
    providerStage: 'prepare',
    prepareReason: 'access_scope_changed',
  })
  expect(providerErrorMessage(new ProviderError('input_rejected', { stage: 'prepare', prepareReason: 'access_scope_changed' }))).toBe('模型或工作区配置已变化，请重新发起任务')
})

it('prepareReason 返回固定中文提示且不包含原始敏感信息', () => {
  expect(providerErrorMessage(new ProviderError('input_rejected', { stage: 'prepare', prepareReason: 'selection_invalid' }))).toBe('模型配置或路由解析结果无效，请检查模型设置后重试')
  expect(providerErrorMessage(new ProviderError('input_rejected', { stage: 'prepare', prepareReason: 'identity_mismatch' }))).toBe('请求身份校验不一致，请重新发起任务')
  expect(providerErrorMessage(new ProviderError('input_rejected', { stage: 'prepare', prepareReason: 'continuation_scope_mismatch' }))).toBe('续接上下文与当前模型或工作区不匹配，请重新发起任务')
  expect(providerErrorMessage(new ProviderError('input_rejected', { stage: 'prepare', prepareReason: 'continuation_unavailable' }))).toBe('续接上下文已失效或不可用，请重新发起任务')
})
