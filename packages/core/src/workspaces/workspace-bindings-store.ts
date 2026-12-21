import type { Kysely } from 'kysely'
import { dataContext } from '../contracts/index.js'
import type { WorkspaceBindingRuntime } from './workspace-bindings.js'
import type { WorkspaceDeclaration } from './workspace-declarations.js'
import type { WorkspaceListRow } from './workspace-list.js'
import type { WorkspaceListTables } from './workspace-list-store.js'

export type WorkspaceBindingTables = Pick<WorkspaceListTables, 'workspaces' | 'agent_sessions'>

function mapWorkspaceDeclaration(row: Omit<WorkspaceListRow, 'is_default'> & {
  is_default: number | boolean
}): WorkspaceDeclaration {
  return { id: Number(row.id), name: row.name, kind: row.kind,
    projectId: row.project_id == null ? null : Number(row.project_id),
    directoryId: row.directory_id == null ? null : Number(row.directory_id),
    isDefault: Boolean(row.is_default), boundSessionCount: 0 }
}

/** 复用调用方持有的数据库；只读写声明绑定，不创建表、授予执行权限或关闭连接池。 */
export function createKyselyWorkspaceBindingRuntime(db: Kysely<WorkspaceBindingTables>, backend: 'sqlite' | 'postgres'): WorkspaceBindingRuntime {
  const owner = (value: string) => {
    const normalized = dataContext(value).ownerId
    return backend === 'sqlite' ? normalized.replaceAll('-', '') : normalized
  }
  return {
    async transaction(work, options = {}) {
      const signal = options.signal
      signal?.throwIfAborted()
      return db.transaction().execute(async tx => {
        signal?.throwIfAborted()
        const result = await work({
          async getOwnedSession(ownerId, sessionId) {
            let query = tx.selectFrom('agent_sessions').select(['id', 'workspace_id'])
              .where('user_id', '=', owner(ownerId)).where('id', '=', sessionId)
            if (backend === 'postgres') query = query.forUpdate()
            const row = await query.executeTakeFirst()
            return row ? { id: Number(row.id), workspaceId: row.workspace_id == null ? null : Number(row.workspace_id) } : null
          },
          async workspaceForOwner(ownerId, workspaceId) {
            const query = tx.selectFrom('workspaces').select(['id', 'name', 'kind', 'project_id', 'directory_id', 'is_default'])
              .where('user_id', '=', owner(ownerId)).where('id', '=', workspaceId)
            const row = await query.executeTakeFirst()
            return row ? mapWorkspaceDeclaration(row) : null
          },
          async setWorkspace(ownerId, sessionId, workspaceId) {
            await tx.updateTable('agent_sessions').set({ workspace_id: workspaceId })
              .where('user_id', '=', owner(ownerId)).where('id', '=', sessionId).execute()
          },
        })
        // 只在提交之前取消并回滚；已提交成功不再伪装成未执行。
        signal?.throwIfAborted()
        return result
      })
    },
  }
}
