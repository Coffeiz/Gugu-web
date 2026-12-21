import type { SearchAccess } from '@/services/searchAccess'
import { desktopData } from '../bridge/bridge'

const terms = (queries: string[]) => queries.slice(0, 8).map(term => [...term].slice(0, 64).join(''))

export const desktopSearchAccess: SearchAccess = {
  async streamFiles(queries, references, signal, receive) {
    signal.throwIfAborted()
    const id = crypto.randomUUID()
    const cancel = () => { void desktopData.search([], { action: 'cancel', id }).catch(() => {}) }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      let response = await desktopData.search(terms(queries), { action: 'start', id, references })
      while (true) {
        signal.throwIfAborted()
        if (!response.batch) throw new Error('搜索响应无效')
        receive(response.batch)
        if (response.batch.done) return
        response = await desktopData.search([], { action: 'next', id })
      }
    } catch (error) {
      if (!signal.aborted) cancel()
      throw error
    } finally { signal.removeEventListener('abort', cancel) }
  },
  async query(queries, signal) {
    signal?.throwIfAborted()
    const result = await desktopData.search(terms(queries), 'business')
    signal?.throwIfAborted()
    return result
  },
  async queryNotes(query, signal) {
    signal?.throwIfAborted()
    const normalized = query.trim().toLocaleLowerCase()
    const notes = await desktopData.notes()
    signal?.throwIfAborted()
    const items = notes.filter(note => `${note.title ?? ''}\n${note.contentMd}`.toLocaleLowerCase().includes(normalized))
      .map(note => ({ id: note.id }))
    return { groups: [{ type: 'note', items }] }
  },
}
