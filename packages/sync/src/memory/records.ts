import { createHash } from 'node:crypto'

export const personalMemoryFiles = {
  profile: 'profile.json',
  pattern: 'pattern.json',
  daily: 'daily.md',
  summary: 'summary.json',
  facts: 'facts.json',
  memory: 'memory.md',
  stance: 'stance.json',
  lens: 'lens.json',
} as const

export type MemoryFile = keyof typeof personalMemoryFiles
export type MemoryRecord = { file: MemoryFile; key: string; value: string | null }
export type MemoryRecordVersion = MemoryRecord & { version: number }
export type MemoryMutation = MemoryRecord & { baseVersion: number; mutationId: string }

const lists: ReadonlySet<MemoryFile> = new Set(['profile', 'pattern', 'facts'])
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu
export const maxMemoryValueBytes = 2_000_000

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function keyForItem(file: MemoryFile, raw: unknown): string {
  const item = object(raw)
  const text = typeof raw === 'string' ? raw.trim() : typeof item?.text === 'string' ? item.text.trim() : ''
  if (!text) throw new TypeError('记忆条目缺少正文')
  if (file === 'facts' && typeof item?.id === 'string' && item.id.trim())
    return digest('id:' + item.id)
  return digest('text:' + text.normalize('NFC').toLowerCase())
}

function dailyItem(raw: unknown) {
  const item = object(raw)
  if (!item || typeof item.day !== 'string' || (item.day !== '' && !/^\d{4}-\d{2}-\d{2}$/u.test(item.day))
    || typeof item.text !== 'string' || !item.text.trim()) return null
  return { day: item.day, text: item.text }
}

function dailyKey(item: { day: string; text: string }) {
  return digest(JSON.stringify([item.day, item.text]))
}

export function memoryFileRecords(file: MemoryFile, content: string | undefined): MemoryRecord[] {
  if (content === undefined || !content.trim()) return []
  if (Buffer.byteLength(content) > maxMemoryValueBytes) throw new TypeError('记忆正文超过同步上限')
  if (file === 'daily') {
    const blocks = content.split(/(?:^|\n)## (\d{4}-\d{2}-\d{2})\r?\n/gu)
    const records = new Map<string, MemoryRecord>()
    for (let index = 0; index < blocks.length; index += index === 0 ? 1 : 2) {
      const day = index === 0 ? '' : blocks[index]!
      const section = blocks[index === 0 ? 0 : index + 1] ?? ''
      for (const text of section.trim().split(/\r?\n(?=- )/u).map(entry => entry.trimEnd()).filter(Boolean)) {
        const item = { day, text }
        const key = dailyKey(item)
        records.set(key, { file, key, value: JSON.stringify(item) })
      }
    }
    return [...records.values()]
  }
  if (!lists.has(file)) {
    if (personalMemoryFiles[file].endsWith('.json')) {
      const parsed = object(JSON.parse(content))
      if (!parsed) throw new TypeError('记忆文档格式无效')
      if (!Object.keys(parsed).length) return []
    }
    return [{ file, key: 'document', value: content }]
  }
  const raw: unknown = JSON.parse(content)
  if (!Array.isArray(raw)) throw new TypeError('记忆条目格式无效')
  const records = new Map<string, MemoryRecord>()
  for (const item of raw) {
    const key = keyForItem(file, item)
    records.set(key, { file, key, value: JSON.stringify(item) })
  }
  return [...records.values()]
}

export function renderMemoryFile(file: MemoryFile, records: readonly MemoryRecord[]): string | undefined {
  const active = records.filter(record => record.file === file && record.value !== null)
  if (file === 'daily') {
    const sections = new Map<string, string[]>()
    for (const record of active) {
      const item = dailyItem(JSON.parse(record.value!))
      if (!item) throw new TypeError('每日记忆条目无效')
      const entries = sections.get(item.day) ?? []
      entries.push(item.text)
      sections.set(item.day, entries)
    }
    const days = [...sections.keys()].filter(Boolean).sort().reverse()
    const output = [sections.get('')?.join('\n'), ...days.map(day => `## ${day}\n${sections.get(day)!.join('\n')}`)]
      .filter(Boolean).join('\n\n')
    return output ? output + '\n' : undefined
  }
  if (!lists.has(file)) return active.find(record => record.key === 'document')?.value ?? undefined
  return '[\n' + active.map(record => record.value).join(',\n') + '\n]'
}

export function memoryRecordId(record: Pick<MemoryRecord, 'file' | 'key'>): string {
  return record.file + ':' + record.key
}

export function parseMemoryMutation(input: unknown): MemoryMutation | null {
  const candidate = object(input)
  if (!candidate || typeof candidate.file !== 'string' || !Object.hasOwn(personalMemoryFiles, candidate.file)
    || typeof candidate.key !== 'string' || typeof candidate.mutationId !== 'string' || !uuid.test(candidate.mutationId)
    || typeof candidate.baseVersion !== 'number' || !Number.isSafeInteger(candidate.baseVersion) || candidate.baseVersion < 0
    || (candidate.value !== null && (typeof candidate.value !== 'string' || candidate.value.includes('\0')
      || Buffer.byteLength(candidate.value) > maxMemoryValueBytes)))
    return null
  const file = candidate.file as MemoryFile
  const value = candidate.value
  try {
    if (lists.has(file)) {
      if (!/^[0-9a-f]{64}$/u.test(candidate.key) || (value !== null && keyForItem(file, JSON.parse(value)) !== candidate.key)) return null
    } else if (file === 'daily') {
      const item = value === null ? null : dailyItem(JSON.parse(value))
      if (!/^[0-9a-f]{64}$/u.test(candidate.key) || (value !== null && (!item || dailyKey(item) !== candidate.key))) return null
    } else {
      if (candidate.key !== 'document') return null
      if (value !== null && personalMemoryFiles[file].endsWith('.json') && !object(JSON.parse(value))) return null
    }
  } catch {
    return null
  }
  return { file, key: candidate.key, value, baseVersion: candidate.baseVersion, mutationId: candidate.mutationId }
}

/** 文件是已有 Agent 的视图，条目和墓碑才是同步单位。 */
export function memoryFileDiff(previous: readonly MemoryRecordVersion[], current: readonly MemoryRecord[],
  nextId: () => string): MemoryMutation[] {
  const old = new Map(previous.map(record => [memoryRecordId(record), record]))
  const live = new Map(current.map(record => [memoryRecordId(record), record]))
  const changes: MemoryMutation[] = []
  for (const record of current) {
    const base = old.get(memoryRecordId(record))
    if (base?.value !== record.value) changes.push({ ...record, baseVersion: base?.version ?? 0, mutationId: nextId() })
  }
  for (const record of previous) {
    if (record.value !== null && !live.has(memoryRecordId(record)))
      changes.push({ file: record.file, key: record.key, value: null, baseVersion: record.version, mutationId: nextId() })
  }
  return changes
}
