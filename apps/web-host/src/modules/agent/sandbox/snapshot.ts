import { userFileScopeEnabled } from '@gugu/core/agent'
import type { Pool } from 'pg'
import type { Kysely } from 'kysely'
import { createSessionWorkspaceTargetReader } from '@gugu/core/workspaces/shell-target'
import type { createTerminalRuntimeSettingsReader } from '../../terminals/settings.js'

export function createAgentShellSnapshotReader<DB>(
  pool: Pick<Pool, 'query'>,
  db: Kysely<DB>,
  settings: () => Promise<Omit<Awaited<ReturnType<ReturnType<typeof createTerminalRuntimeSettingsReader>>>, 'shellSystemEnabled' | 'stdioReady'> & { shellSystemEnabled?: boolean }>,
  automaticModeGlobalEnabled = false,
) {
  const readWorkspace = createSessionWorkspaceTargetReader(db, 'postgres')
  type Runtime = Awaited<ReturnType<typeof settings>>
  const sandboxAvailable = (runtime: Runtime) =>
    runtime.sandboxEnabled && runtime.sandboxReady && (runtime.networkProfile === 'none'
      || (runtime.networkProfile === 'egress' && !!runtime.egressProxyUrl && !runtime.egressProxyError))
  function readPolicy(runtime: Runtime, preferences: unknown) {
    const raw = typeof preferences === 'string' ? JSON.parse(preferences) : preferences
    const prefs = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
    return {
      automaticModeEnabled: automaticModeGlobalEnabled && prefs.automatic_mode_enabled === true,
      systemEnabled: runtime.shellSystemEnabled === true && prefs.shell_system_enabled === true,
      userEnabled: (prefs.shell_enabled ?? true) === true,
      userDangerousEnabled: (prefs.shell_dangerous_enabled ?? true) === true,
    }
  }
  const read = async (owner: string, session: string,
    diagnose?: (reason: 'invalid_session' | 'shell_disabled' | 'sandbox_unavailable' | 'workspace_unavailable' | 'account_unavailable') => void, interactiveWeb = false) => {
    const sessionId = Number(session)
    if (!Number.isSafeInteger(sessionId) || sessionId < 1) { diagnose?.('invalid_session'); return null }
    const runtime = await settings()
    if (!runtime.shellEnabled) { diagnose?.('shell_disabled'); return null }
    if (!sandboxAvailable(runtime)) {
      diagnose?.('sandbox_unavailable'); return null
    }
    const { rows: [row] } = await pool.query<{ preferences: unknown; web_session: boolean; full_write: boolean; security_version: number; workspace_id: number | null }>(`
      SELECT p.data_json AS preferences, u.security_version, s.workspace_id,
        (s.source IS NULL OR s.source='web') AS web_session,
        EXISTS(SELECT 1 FROM filesystem_authorization_grants g
          WHERE $3 AND s.source IS NOT NULL AND s.source <> 'web' AND g.user_id=s.user_id AND g.subject_type='session'
            AND g.subject_id=s.id::text AND g.scope='user_sandbox' AND g.permission='read_write'
            AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)) AS full_write
      FROM conversation_sessions s JOIN users u ON u.id=s.user_id
      LEFT JOIN user_preferences p ON p.user_id=s.user_id
      WHERE s.user_id=$1 AND s.id=$2 AND u.is_active=TRUE AND COALESCE(u.account_status,'active')='active'
    `, [owner, sessionId, runtime.filesystemAuthorizationEnabled])
    if (!row) { diagnose?.('account_unavailable'); return null }
    const target = row.workspace_id === null ? null : await readWorkspace(owner, sessionId, { explicitOnly: true })
    if (row.workspace_id !== null && !target) { diagnose?.('workspace_unavailable'); return null }
    const policy = readPolicy(runtime, row.preferences)
    return { ...(runtime.networkProfile === 'egress' ? { egressProxyUrl: runtime.egressProxyUrl } : {}),
      workspaceId: target?.workspaceId ?? null, workspaceTarget: JSON.stringify(target ?? { kind: 'personal' }), securityVersion: row.security_version,
      isolatedWorkspace: target?.kind === 'directory' ? `/workspace/${target.directoryName}` : undefined,
      automaticModeEnabled: policy.automaticModeEnabled,
      systemEnabled: policy.systemEnabled, facts: {
      adminEnabled: runtime.shellEnabled, userEnabled: policy.userEnabled,
      sandboxEnabled: runtime.sandboxEnabled, sandboxReady: runtime.sandboxReady,
      sessionOwned: true, workspaceValid: true, filesystemAuthorizationAvailable: true,
      fullUserSandboxWrite: userFileScopeEnabled({
        enabled: runtime.filesystemAuthorizationEnabled, interactiveOwner: interactiveWeb && row.web_session === true,
        explicitGrant: row.full_write === true,
      }), adminDangerousEnabled: runtime.shellDangerousEnabled,
      userDangerousEnabled: policy.userDangerousEnabled,
    } }
  }
  return Object.assign(read, {
    // 仅站内主会话的可信调度入口可用；其他入口默认只读取独立授权。
    interactiveWeb: (owner: string, session: string, diagnose?: Parameters<typeof read>[2]) => read(owner, session, diagnose, true),
    async describe(owner: string, session: string) {
      const snapshot = await read(owner, session)
      if (!snapshot?.facts.userEnabled) return null
      const root = snapshot.workspaceId === null ? '个人文件目录' : '会话绑定的工作区'
      const system = snapshot.systemEnabled
        ? '可按授权显式申请 scope=system，以 Web Host 服务账号执行，不能访问用户电脑。'
        : '当前未开放 system 执行。'
      return `Shell 默认在沙盒内执行，${snapshot.egressProxyUrl ? '仅允许通过管理员代理联网' : '禁止联网'}，默认目录为${root}，每次调用都会重建 /tmp。跨调用产物请直接写入已授权目录：生成文件时用 output_dir 指定新子目录，脚本使用相对路径。后续在原目录新增文本报告时，将 cwd 设为返回的目录，省略 output_dir，单独使用 printf 重定向到新文件。不要用 cp 或 rm 测试写权限。只读命令看到的挂载状态不代表写入命令的权限。${system}`
    },
    async readScheduledShellPolicy(owner: string) {
      const runtime = await settings()
      if (!runtime.shellEnabled) return null
      const { rows: [row] } = await pool.query<{ preferences: unknown }>(`
        SELECT p.data_json AS preferences
        FROM users u LEFT JOIN user_preferences p ON p.user_id=u.id
        WHERE u.id=$1 AND u.is_active=TRUE AND COALESCE(u.account_status,'active')='active'
      `, [owner])
      if (!row) return null
      const policy = readPolicy(runtime, row.preferences)
      if (!policy.userEnabled) return null
      return { systemEnabled: policy.systemEnabled }
    },
    async allowsReferenceRead(owner: string) {
      return (await settings()).shellEnabled && await ownerAllowsShell(owner)
    },
  })
  async function ownerAllowsShell(owner: string) {
    const { rows: [row] } = await pool.query<{ enabled: boolean }>(`
        SELECT COALESCE(NULLIF(p.data_json::jsonb -> 'shell_enabled', 'null'::jsonb), 'true'::jsonb) = 'true'::jsonb AS enabled
        FROM users u LEFT JOIN user_preferences p ON p.user_id=u.id
        WHERE u.id=$1 AND u.is_active=TRUE AND COALESCE(u.account_status,'active')='active'
      `, [owner])
    return row?.enabled === true
  }
}
