import { validProjectData } from '#fields'

export type ProjectData = { name: string; summary?: string | null; start_date?: string | null; deadline?: string | null;
  status?: string; priority?: string | null; archived?: boolean; progress?: number; done_at?: string;
  client?: string | null; color?: string | null; current_stage?: string | null; stages?: Array<{ key: string }> }
export type ProjectMutation = { mutation_id: string; sync_id: string; base_version: number; operation: 'upsert' | 'delete'; data?: ProjectData; deleted_data?: ProjectData; restore?: true; operated_at?: string }
export const projectSyncVersion = 1

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = (value: unknown): value is string => typeof value === 'string' && uuid.test(value)

export function validMutation(value: ProjectMutation | null) {
  if (!value || typeof value !== 'object' || !isUuid(value.mutation_id) || !isUuid(value.sync_id) ||
      !Number.isInteger(value.base_version) || value.base_version < 0 || value.base_version >= 2147483647) return false
  if (value.operated_at !== undefined && (typeof value.operated_at !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value.operated_at) ||
      value.operated_at.startsWith('0000') || !Number.isFinite(Date.parse(value.operated_at)) ||
      new Date(value.operated_at).toISOString() !== value.operated_at)) return false
  if (value.restore !== undefined && (value.restore !== true || value.operation !== 'upsert')) return false
  if (value.deleted_data !== undefined && (value.operation !== 'delete' || value.base_version !== 0 ||
      !value.operated_at || !validProjectData(value.deleted_data))) return false
  if (value.operation === 'delete') return value.data == null
  return value.operation === 'upsert' && validProjectData(value.data)
}

export function projectMutations(body: unknown): ProjectMutation[] | undefined {
  const list = (body as { mutations?: unknown } | null)?.mutations
  if (!Array.isArray(list) || !list.length || list.length > 100 || !list.every(validMutation)) return
  return list.map(item => ({ ...item, mutation_id: item.mutation_id.toLowerCase(), sync_id: item.sync_id.toLowerCase() }))
}

export function projectPullQuery(url: string) {
  const query = new URL(url, 'http://localhost').searchParams
  const cursor = query.get('cursor') ?? '0'
  const rawLimit = query.get('limit') ?? '100'
  const limit = Number(rawLimit)
  if (/^(0|[1-9][0-9]{0,18})$/.test(cursor) && BigInt(cursor) <= 9223372036854775807n &&
      /^[1-9][0-9]{0,2}$/.test(rawLimit) && limit <= 100) return { cursor, limit }
}
