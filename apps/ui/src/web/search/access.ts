import { request, BASE_URL, CLIENT_ID } from '@/api/client'
import type { FileBatch, SearchAccess } from '@/services/searchAccess'

export const webSearchAccess: SearchAccess = {
  async streamFiles(queries, references, signal, receive) {
    const params = new URLSearchParams()
    for (const term of queries) params.append('queries', term)
    const response = await fetch(`${BASE_URL}/search/files?${params}`, {
      credentials: 'include', signal,
      headers: { 'X-Client-Id': CLIENT_ID, 'X-Search-References': references ? '1' : '0' },
    })
    if (!response.ok || !response.body) throw new Error('文件搜索失败')
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) throw new Error('文件搜索连接中断')
        const lines = (buffer + value).split('\n')
        buffer = lines.pop()!
        for (const line of lines) {
          signal.throwIfAborted()
          const batch: FileBatch = JSON.parse(line)
          receive(batch)
          if (batch.done) return
        }
      }
    } finally { await reader.cancel().catch(() => {}) }
  },
  query(queries, signal) {
    const params = new URLSearchParams({ mode: 'OR', business: '1' })
    for (const term of queries) params.append('queries', term)
    return request('GET', `/search?${params}`, null, false, signal)
  },
  queryNotes(query, signal) {
    const params = new URLSearchParams({ mode: 'OR', per_type: '200', types: 'note', queries: query })
    return request('GET', `/search?${params}`, null, false, signal)
  },
}
