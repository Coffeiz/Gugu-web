import type { ProviderProtocol } from './providers/contracts.js'
function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

function count(...values: unknown[]): number | undefined {
  return values.find((value): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
}

/** 保留分帧计数，结算时再规范化，避免后续输出帧覆盖缓存字段。 */
export function createUsageCollector(format: string) {
  let input: number | undefined
  let output: number | undefined
  let read: number | undefined
  let write: number | undefined
  return {
    observe(payload: unknown) {
      const event = asObject(payload)
      const usage = asObject(event.usage ?? asObject(event.message).usage ?? asObject(event.response).usage)
      input = count(format === 'ollama' ? event.prompt_eval_count : undefined, usage.input_tokens, usage.prompt_tokens, input)
      output = count(format === 'ollama' ? event.eval_count : undefined, usage.output_tokens, usage.completion_tokens, output)
      read = count(usage.cache_read_input_tokens, usage.prompt_cache_hit_tokens,
        asObject(usage.input_tokens_details).cached_tokens, asObject(usage.prompt_tokens_details).cached_tokens,
        usage.cached_tokens, read)
      const creation = asObject(usage.cache_creation)
      const short = count(creation.ephemeral_5m_input_tokens), long = count(creation.ephemeral_1h_input_tokens)
      write = count(usage.cache_creation_input_tokens, usage.prompt_cache_creation_tokens, usage.cache_write_tokens,
        short !== undefined || long !== undefined ? (short ?? 0) + (long ?? 0) : undefined, write)
    },
    values() {
      const fresh = format === 'anthropic' || input === undefined ? input : Math.max(0, input - (read ?? 0) - (write ?? 0))
      return [fresh ?? null, output ?? null, read ?? null, write ?? null] as const
    },
  }
}

export function createSseObserver(observe: (value: unknown) => void, done?: () => void) {
  const decoder = new TextDecoder()
  let pending = ''
  let data: string[] = []
  let size = 0
  let oversized = false
  const maxFrame = 4 * 1024 * 1024
  function line(value: string) {
    value = value.replace(/\r$/, '')
    if (!value) {
      if (!oversized && data.length) {
        const payload = data.join('\n')
        if (payload === '[DONE]') done?.()
        else {
          try { observe(JSON.parse(payload)) } catch { /* 忽略无效 JSON 帧 */ }
        }
      }
      data = []
      size = 0
      oversized = false
    } else if (value.startsWith('data:') && !oversized) {
      size += value.length
      if (size <= maxFrame) data.push(value.slice(5).replace(/^ /, ''))
      else { oversized = true; data = [] }
    }
  }
  return (bytes?: Uint8Array) => {
    pending += decoder.decode(bytes, { stream: bytes !== undefined })
    const lines = pending.split('\n')
    pending = lines.pop() ?? ''
    for (const value of lines) line(value)
    if (pending.length > maxFrame) { oversized = true; pending = '' }
    if (!bytes) { if (pending) line(pending); line('') }
  }
}

/** 每次请求独享一个解析器。只采信上游累计帧，缺报与零值分开保留。 */
export function createRelayUsage(protocol: ProviderProtocol, mediaType: string) {
  const usage = createUsageCollector(protocol)
  const sse = mediaType === 'text/event-stream' ? createSseObserver(usage.observe) : null
  const decoder = new TextDecoder()
  let pending = ''
  let overflow = false
  let finished = false
  function consume(value: string) {
    if (!overflow && value.length <= 4194304) {
      try { usage.observe(JSON.parse(value)) } catch { /* 不完整帧不计入报告值 */ }
    }
    overflow = false
  }
  return {
    push(chunk: Uint8Array) {
      if (finished) return
      if (sse) return sse(chunk)
      pending += decoder.decode(chunk, { stream: true })
      if (mediaType !== 'application/json') {
        const lines = pending.split('\n')
        pending = lines.pop() ?? ''
        for (const line of lines) consume(line)
      }
      if (pending.length > 4194304) { pending = ''; overflow = true }
    },
    finish() {
      if (!finished) {
        finished = true
        if (sse) sse()
        else consume(pending + decoder.decode())
      }
      const [input, output, cacheRead, cacheWrite] = usage.values()
      return { input, output, cacheRead: cacheRead ?? 0, cacheWrite: cacheWrite ?? 0 }
    },
  }
}
