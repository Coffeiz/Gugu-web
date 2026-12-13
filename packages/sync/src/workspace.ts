import { createPostgresKysely } from '@gugu/database/postgres/kysely'
import { pullWorkspaceChanges, pushWorkspaceChange, workspaceHeads, workspaceMutation, type WorkspaceMutation } from '@gugu/core/workspace-sync'
import type { Pool } from 'pg'

export const workspaceBodyLimit = 1024 * 1024 + 4096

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
      const cursor = params.get('cursor') ?? '0'
      if (!/^(0|[1-9]\d{0,18})$/u.test(cursor) || BigInt(cursor) > 9223372036854775807n) return null
      return pullWorkspaceChanges(db, owner, cursor, 1, params.get('canvas') === '1', schema)
    },
  }
}
