import { createHash } from 'node:crypto'
import {
  memoryFileDiff, memoryFileRecords, memoryRecordId, personalMemoryFiles, renderMemoryFile,
  type MemoryFile, type MemoryMutation, type MemoryRecordVersion,
} from '@gugu/sync/memory/records'

type Change = MemoryRecordVersion & { cursor: string }
export type MemoryReplicaState = {
  cursor: string
  records: MemoryRecordVersion[]
  conflicts?: MemoryMutation[]
}

export type MemoryReplica = {
  load(): Promise<MemoryReplicaState>
  read(file: MemoryFile): Promise<string | undefined>
  apply(file: MemoryFile, expected: string | undefined, content: string | undefined): Promise<boolean>
  save(state: MemoryReplicaState): Promise<void>
}

export type MemoryEndpoint = {
  pull(cursor: string): Promise<{ changes: Change[]; cursor: string; hasMore: boolean }>
  push(mutation: MemoryMutation): Promise<{ status: 'applied' | 'conflict'; current: MemoryRecordVersion }>
}

const files = Object.keys(personalMemoryFiles) as MemoryFile[]

function persistentMutation(scope: string, mutation: MemoryMutation): MemoryMutation {
  const digest = createHash('sha256').update(JSON.stringify([
    scope, mutation.file, mutation.key, mutation.baseVersion, mutation.value,
  ])).digest('hex')
  return { ...mutation, mutationId: [digest.slice(0, 8), digest.slice(8, 12), '5' + digest.slice(13, 16),
    '8' + digest.slice(17, 20), digest.slice(20, 32)].join('-') }
}

/** 提交本机差异后按游标拉取，文件应用成功才确认远端进度。 */
export async function syncPersonalMemory(scope: string, replica: MemoryReplica, endpoint: MemoryEndpoint, signal: AbortSignal) {
  const state = await replica.load()
  const snapshot = await Promise.all(files.map(async file => ({ file, text: await replica.read(file) })))
  const current = snapshot.flatMap(({ file, text }) => memoryFileRecords(file, text))
  const versions = new Map(state.records.map(record => [memoryRecordId(record), record]))
  const conflicts = new Map((state.conflicts ?? []).map(mutation => [mutation.mutationId, mutation]))
  const latestVersions = () => [...versions.values()]

  for (const unsaved of memoryFileDiff(state.records, current, () => '')) {
    signal.throwIfAborted()
    const mutation = persistentMutation(scope, unsaved)
    const receipt = await endpoint.push(mutation)
    versions.set(memoryRecordId(receipt.current), receipt.current)
    // 同一键的并发版本保留在本地，以免覆盖后丢失未获确认的改动。
    if (receipt.status === 'conflict' && mutation.value !== null && receipt.current.value !== null)
      conflicts.set(mutation.mutationId, mutation)
  }

  let cursor = state.cursor
  for (;;) {
    signal.throwIfAborted()
    const page = await endpoint.pull(cursor)
    let next = BigInt(cursor)
    for (const change of page.changes) {
      if (BigInt(change.cursor) <= next) throw new TypeError('记忆同步游标未推进')
      next = BigInt(change.cursor)
      const { cursor: _, ...record } = change
      const key = memoryRecordId(record)
      if ((versions.get(key)?.version ?? 0) < record.version) versions.set(key, record)
    }
    if (next.toString() !== page.cursor || (page.hasMore && page.cursor === cursor)) throw new TypeError('记忆同步分页无效')
    cursor = page.cursor
    if (!page.hasMore) break
  }

  const records = latestVersions()
  if (conflicts.size) await replica.save({ ...state, conflicts: [...conflicts.values()] })
  for (const { file, text } of snapshot) {
    const rendered = renderMemoryFile(file, records)
    const before = memoryFileRecords(file, text)
    const after = memoryFileRecords(file, rendered)
    if (!memoryFileDiff(before.map(record => ({ ...record, version: 0 })), after, () => '').length) continue
    signal.throwIfAborted()
    if (!await replica.apply(file, text, rendered)) return false
  }
  signal.throwIfAborted()
  await replica.save({ cursor, records, ...(conflicts.size ? { conflicts: [...conflicts.values()] } : {}) })
  return true
}
