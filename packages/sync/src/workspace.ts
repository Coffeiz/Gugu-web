import { createPostgresKysely } from '@gugu/database/postgres/kysely'
import { contactMutation, pullContactChanges, pullWorkspaceChanges, pushWorkspaceChange, workspaceHeads, workspaceMutation, type WorkspaceMutation } from '@gugu/core/workspace-sync'
import type { Pool } from 'pg'

export const workspaceBodyLimit = 1024 * 1024 + 4096

function readCursor(params: URLSearchParams) {
  const cursor = params.get('cursor') ?? '0'
  return /^(0|[1-9]\d{0,18})$/u.test(cursor) && BigInt(cursor) <= 9223372036854775807n ? cursor : null
}

export function createContactSyncStore(pool: Pool, schema: 'gugu_sync' | 'gugu_saas' = 'gugu_sync') {
  const db = createPostgresKysely(pool)
  return {
    async head(owner: string) {
      const { rows } = await pool.query<{ cursor: string }>(
        `SELECT coalesce(max(cursor),0) AS cursor FROM ${schema === 'gugu_sync' ? 'gugu_sync' : 'gugu_saas'}.contact_sync_objects WHERE owner_id=$1`, [owner])
      return rows[0]!
    },
    async pull(owner: string, url: string) {
      const cursor = readCursor(new URL(url, 'http://localhost').searchParams)
      return cursor === null ? null : pullContactChanges(db, owner, cursor, schema)
    },
    async push(owner: string, body: unknown) {
      const parsed = contactMutation.safeParse(body)
      if (!parsed.success) return null
      const result = await pushWorkspaceChange(db, owner, parsed.data, schema)
      return { results: [{ ...result, mutation_id: parsed.data.mutation_id }] }
    },
  }
}

export function createWorkspaceSyncStore(pool: Pool, schema: 'gugu_saas' | 'gugu_sync' = 'gugu_saas') {
  const db = createPostgresKysely(pool)
  return {
    heads: (owner: string) => workspaceHeads(db, owner, schema),
    async push(owner: string, body: unknown) {
      const parsed = workspaceMutation.safeParse(body)
      if (!parsed.success) return null
      const result = await pushWorkspaceChange(db, owner, parsed.data as WorkspaceMutation, schema)
      return { results: [{ ...result, mutation_id: parsed.data.mutation_id }], kind: parsed.data.kind }
    },
    async pull(owner: string, url: string) {
      const params = new URL(url, 'http://localhost').searchParams
      const cursor = readCursor(params)
      if (cursor === null) return null
      return pullWorkspaceChanges(db, owner, cursor, 1, params.get('canvas') === '1', schema)
    },
  }
}
