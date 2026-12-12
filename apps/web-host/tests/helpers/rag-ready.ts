import { setTimeout } from 'node:timers/promises'

/** Automatic RAG deliberately warms outside the foreground run; wait only in tests. */
export async function awaitRagReady<T extends Record<string, unknown>>(read: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 5000
  for (;;) {
    const result = await read()
    if (result.reason !== 'index_warming') return result
    if (Date.now() >= deadline) throw new Error('Automatic RAG did not finish warming')
    await setTimeout(10)
  }
}
