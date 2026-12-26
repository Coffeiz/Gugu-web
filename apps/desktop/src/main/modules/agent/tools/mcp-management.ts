import { randomUUID } from 'node:crypto'
import { CoreError } from '@gugu/core/contracts'
import type { SqlDataRuntime } from '@gugu/core/data'
import { isPublicAddress } from '@gugu/model-gateway/providers/transport/node'
import type { NodeProviderTransportOptions } from '@gugu/model-gateway/providers/transport/node'
import { createSqliteToolConfirmation } from '@gugu/core/host/sessions'
import { stageSqliteMcpCredential } from '@gugu/core/host/sessions'
import { createMcpManagementTool, createMcpManagementEditOperations, createMcpManagementRemoveOperations, createMcpManagementCreateOperations, describeMcpManagementUpdate } from '@gugu/core/host/tools'
import { testMcp, type McpConfig } from '@gugu/core/mcp/desktop-connection'
import { createDesktopMcpCrypto } from '@gugu/core/host/tools'
import type { createDesktopMcpAgentRuntime } from '@gugu/core/mcp/desktop-agent-runtime'
import { validateMcpEndpoint } from '@gugu/core/mcp/server-config'
import { createMcpServerConfigLister } from '@gugu/core/mcp/server-list'
import { desktopMcp, desktopMcpMaxServers } from '@gugu/core/host/storage'

export function createDesktopMcpManagement(options: {
  core: SqlDataRuntime
  ownerId: string
  databasePath: string
  interactive: boolean
  authorizeWrite: Parameters<typeof createSqliteToolConfirmation>[1]
  resolveProxy: NodeProviderTransportOptions['resolveProxy']
  getRuntime: () => ReturnType<typeof createDesktopMcpAgentRuntime>
}) {
  const { core, ownerId, databasePath, interactive, authorizeWrite, resolveProxy, getRuntime } = options
  const { db } = core
  const mcpCrypto = createDesktopMcpCrypto(databasePath)
  const validateMcpToolEndpoint = (endpoint: string) => validateMcpEndpoint(endpoint, isPublicAddress)
  const mcpAddConfirmation = createSqliteToolConfirmation(db, authorizeWrite, 'add_mcp_server',
    async (_tx, identity, input, snapshot): Promise<string> => {
      if (!mcpAdd) throw new CoreError('conflict', 'MCP 创建确认不可用')
      return mcpAdd.describe(identity, input, snapshot)
    })
  const mcpAdd = core.receipts && interactive ? createMcpManagementCreateOperations(core, {
    settings: () => ({ default_timeout_seconds: 30, max_tools_per_server: 64, max_servers_per_user: desktopMcpMaxServers }),
    id: randomUUID, encrypt: mcpCrypto.encrypt, validateEndpoint: validateMcpToolEndpoint,
    authorize: authorizeWrite, confirmation: mcpAddConfirmation, stageCredential: stageSqliteMcpCredential,
  }) : undefined
  const mcpUpdateConfirmation = createSqliteToolConfirmation(db, authorizeWrite, 'update_mcp_server',
    (tx, identity, input, snapshot) => describeMcpManagementUpdate(tx, identity, input, snapshot, 'sqlite', validateMcpToolEndpoint))
  const mcpRemoveConfirmation = createSqliteToolConfirmation(db, authorizeWrite, 'remove_mcp_server',
    async (tx, identity, input, snapshot): Promise<string> => {
      if (!mcpRemove) throw new CoreError('conflict', 'MCP 删除确认不可用')
      return mcpRemove.describe(tx, identity, input, snapshot)
    })
  const mcpRemove = core.receipts && interactive ? createMcpManagementRemoveOperations(core, {
    crypto: mcpCrypto, maxTools: 64,
  }, { confirmation: mcpRemoveConfirmation, async invalidate() {} }) : undefined
  const management = createMcpManagementTool({
    list: createMcpServerConfigLister(db, 'sqlite'), decrypt: mcpCrypto.decrypt, enabled: () => true,
    async testConnection(owner, id, signal) {
      if (owner !== ownerId) return { ok: false, errorKind: 'configuration' }
      const config = await desktopMcp(db, owner, mcpCrypto).config(id) as McpConfig
      const result = await testMcp(config, resolveProxy, { allowLoopback: false, signal })
      return result.ok ? { ok: true, toolNames: result.tools } : { ok: false, errorKind: result.errorKind }
    },
    state: (owner, id): ReturnType<ReturnType<typeof createDesktopMcpAgentRuntime>['state']> => getRuntime().state(owner, id),
  }, mcpRemove, core.receipts && interactive ? createMcpManagementEditOperations(core, {
    decrypt: mcpCrypto.decrypt,
    authorize: authorizeWrite,
    update: { crypto: mcpCrypto, maxTools: 64, confirmation: mcpUpdateConfirmation,
      validateEndpoint: validateMcpToolEndpoint, credential: { id: randomUUID, stage: stageSqliteMcpCredential } },
    async afterCommit(owner, id, reload, signal) {
      if (!reload) return
      signal.throwIfAborted()
      await getRuntime().directory(owner)
      signal.throwIfAborted()
      const { state } = await getRuntime().state(owner, id)
      return { ok: state === 'ok', state, error: null }
    },
  }) : undefined, mcpAdd)
  return { management, mcpCrypto, mcpAddConfirmation, mcpUpdateConfirmation, mcpRemoveConfirmation }
}
