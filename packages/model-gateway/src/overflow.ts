export function isContextOverflowError(error: unknown): boolean {
  const own = (value: unknown, key: string): unknown => value && typeof value === 'object'
    ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined
  // SDK异常body可能有循环、BigInt或访问器；分类不能调用JSON序列化或触发访问器。
  const bodyText = (value: unknown): string => {
    const pending: unknown[] = [value], seen = new Set<unknown>(), text: string[] = []
    for (let visited = 0; pending.length && visited < 256; visited++) {
      const item = pending.pop()
      if (typeof item === 'string') { text.push(item.slice(0, 8192)); continue }
      if (!item || typeof item !== 'object' || seen.has(item)) continue
      seen.add(item)
      for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(item)))
        if ('value' in descriptor) pending.push(descriptor.value)
    }
    return text.join(' ')
  }
  const pending: unknown[] = [error], seen = new Set<unknown>()
  while (pending.length) {
    const current = pending.pop()
    if (!current || typeof current !== 'object' || seen.has(current))
      continue
    seen.add(current)
    pending.push(own(current, 'cause'), own(current, '__cause__'), own(current, '__context__'))
    const text = [own(current, 'message'), own(current, 'code'), own(current, 'type'), own(current, 'param'), bodyText(own(current, 'body'))]
      .filter((value): value is string => typeof value === 'string').join(' ').toLowerCase()
    if (['context_overflow', 'request_too_large', 'context_length_exceeded', 'context_window_exceeded', 'input_too_long', 'prompt_too_long'].some(marker => text.includes(marker)))
      return true
    if (['max_tokens', 'maximum output', 'output token limit'].some(marker => text.includes(marker)))
      continue
    if (['maximum context length', 'context window exceeded', 'context length exceeded', 'context window exceeds limit', 'input token count exceeds', 'prompt is too long', 'input is too long', 'request entity too large', 'request too large'].some(marker => text.includes(marker)))
      return true
    if (String(own(current, 'status_code') ?? own(current, 'status') ?? own(own(current, 'response'), 'status_code')) === '413')
      return true
  }
  return false
}
