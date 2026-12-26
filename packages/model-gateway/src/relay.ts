import { providerSelection, ProviderError, type ProviderTransport } from './providers/index.js'
import { modelPayload } from './index.js'
import { createHash } from 'node:crypto'
import type { Json, JsonObject, ProviderProtocol } from './providers/index.js'

class InvalidPlatformRequest extends Error {
  readonly statusCode = 422
  constructor() { super('模型请求包含不支持的参数') }
}

const fields: Record<ProviderProtocol, string[]> = {
  openai: ['messages', 'max_tokens', 'tools', 'tool_choice', 'response_format', 'reasoning_effort', 'thinking', 'enable_thinking', 'thinking_budget', 'preserve_thinking', 'temperature', 'top_p'],
  responses: ['input', 'instructions', 'max_output_tokens', 'tools', 'text', 'reasoning', 'prompt_cache_key'],
  anthropic: ['messages', 'system', 'max_tokens', 'tools', 'thinking', 'reasoning', 'output_config', 'temperature', 'top_p'],
  ollama: ['messages', 'tools', 'think', 'format'],
}

const records = (value: Json | undefined): JsonObject[] => {
  if (!Array.isArray(value)) throw new InvalidPlatformRequest()
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new InvalidPlatformRequest()
    return item as JsonObject
  })
}

function dataUrl(value: Json | undefined) {
  return typeof value === 'string' && /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(value)
}

function content(value: Json | undefined, depth = 0) {
  if (value == null || typeof value === 'string') return
  if (depth > 3) throw new InvalidPlatformRequest()
  for (const part of records(value)) {
    switch (part.type) {
      case 'text': case 'input_text': case 'output_text': case 'tool_use': case 'thinking': case 'redacted_thinking':
        break
      case 'input_audio':
        if (part.input_audio == null || typeof part.input_audio !== 'object' || Array.isArray(part.input_audio)
          || typeof part.input_audio.data !== 'string' || !/^[a-z0-9+/=\s]+$/i.test(part.input_audio.data)) throw new InvalidPlatformRequest()
        break
      case 'image_url': case 'input_image': {
        const image = part.image_url
        if (!dataUrl(image && typeof image === 'object' && !Array.isArray(image) ? image.url : image)) throw new InvalidPlatformRequest()
        break
      }
      case 'image': {
        const source = part.source
        if (!source || typeof source !== 'object' || Array.isArray(source) || source.type !== 'base64'
          || typeof source.data !== 'string' || !/^[a-z0-9+/=\s]+$/i.test(source.data)) throw new InvalidPlatformRequest()
        break
      }
      case 'tool_result':
        content(part.content, depth + 1)
        break
      default:
        throw new InvalidPlatformRequest()
    }
  }
}

export function platformModelWire(protocol: ProviderProtocol, raw: JsonObject, owner: string, budget: number): JsonObject {
  const body: JsonObject = Object.fromEntries(fields[protocol].flatMap(key => Object.hasOwn(raw, key) ? [[key, raw[key]!]] : []))
  for (const tool of records(body.tools ?? [])) {
    if (protocol === 'anthropic' ? tool.type !== undefined && tool.type !== 'custom' : tool.type !== 'function')
      throw new InvalidPlatformRequest()
  }
  if (body.tool_choice !== undefined && body.tool_choice !== 'auto') throw new InvalidPlatformRequest()

  if (protocol === 'responses') {
    body.input = records(body.input).filter(item => item.type !== 'reasoning').map((item): JsonObject => {
      if (item.type === 'function_call') {
        if (typeof item.name !== 'string' || typeof item.call_id !== 'string' || typeof item.arguments !== 'string')
          throw new InvalidPlatformRequest()
        return { type: item.type, name: item.name, call_id: item.call_id, arguments: item.arguments }
      }
      if (item.type === 'function_call_output') {
        if (typeof item.call_id !== 'string' || typeof item.output !== 'string') throw new InvalidPlatformRequest()
        return { type: item.type, call_id: item.call_id, output: item.output }
      }
      if (item.type !== undefined && item.type !== 'message') throw new InvalidPlatformRequest()
      if (item.role !== 'user' && item.role !== 'assistant') throw new InvalidPlatformRequest()
      content(item.content)
      return { role: item.role, content: item.content ?? '' }
    })
    if (typeof body.prompt_cache_key === 'string') {
      body.prompt_cache_key = 'gugu-' + createHash('sha256').update(JSON.stringify([owner, body.prompt_cache_key])).digest('hex').slice(0, 32)
    }
  } else {
    body.messages = records(body.messages).map(message => {
      if (typeof message.role !== 'string' || !['user', 'assistant', 'system', 'developer', 'tool'].includes(message.role))
        throw new InvalidPlatformRequest()
      content(message.content)
      if (message.images !== undefined && (!Array.isArray(message.images) || !message.images.every(value => typeof value === 'string' && /^[a-z0-9+/=\s]+$/i.test(value))))
        throw new InvalidPlatformRequest()
      const keys = ['role', 'content', 'tool_calls', 'tool_call_id', 'tool_name', 'name', 'reasoning_content', 'thinking', 'images']
      return Object.fromEntries(keys.flatMap(key => Object.hasOwn(message, key) ? [[key, message[key]!]] : []))
    })
    if (protocol === 'anthropic') content(body.system)
  }

  const key = protocol === 'responses' ? 'max_output_tokens' : 'max_tokens'
  const options = raw.options
  const requested = protocol === 'ollama' && options && typeof options === 'object' && !Array.isArray(options) ? options.num_predict : body[key]
  const output = typeof requested === 'number' && Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, budget) : budget
  if (protocol === 'ollama') body.options = { num_predict: output }
  else body[key] = output
  body.stream = raw.stream === true
  return body
}

// 不向桌面转发上游意外回显的鉴权值，匹配跨响应块的内容。
async function* rejectEchoedKey(body: AsyncIterable<Uint8Array>, key: string) {
  if (!key) { yield* body; return }
  const candidates = [Buffer.from(key), Buffer.from(JSON.stringify(key).slice(1, -1))]
  let tail = Buffer.alloc(0)
  for await (const chunk of body) {
    const bytes = tail.length ? Buffer.concat([tail, chunk]) : Buffer.from(chunk)
    if (candidates.some(value => bytes.includes(value))) throw new ProviderError('protocol', { requestStarted: true })
    let end = bytes.length
    for (const candidate of candidates) {
      const start = Math.max(0, bytes.length - candidate.length + 1)
      for (let i = start; i < end; i++) {
        if (bytes[i] === candidate[0] && bytes.subarray(i).equals(candidate.subarray(0, bytes.length - i))) end = i
      }
    }
    if (end) yield bytes.subarray(0, end)
    tail = bytes.subarray(end)
  }
  if (tail.length) yield tail
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

export async function relayModelRequest(selected: ReturnType<typeof providerSelection>, transport: ProviderTransport,
  owner: string, ref: string, wire: JsonObject, signal: AbortSignal, allowLocal: boolean) {
  const { config } = selected
  const outbound = selected.driver.buildRequest({
    config, policy: selected.policy, signal,
    scope: { ownerId: owner, sessionId: 'desktop-inference', runId: ref, round: 0, modelIdentity: ref, accessScopeHash: '' },
    purpose: 'standalone', history: [{ role: 'user', content: '请求协议探针' }], system: '', tools: [],
  }, { transport, digest }, wire.stream === true)
  const response = await transport.request({
    ...outbound, allowLocal: Boolean(allowLocal && outbound.allowLocal), timeoutMs: 120_000,
    body: modelPayload(wire, config.model, selected.driver.protocol),
  }, signal)
  const clean = rejectEchoedKey(response.body, config.api_key ?? '')
  return { ...response, body: clean }
}
