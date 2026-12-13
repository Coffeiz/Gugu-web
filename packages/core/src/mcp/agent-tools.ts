import { createHash } from 'node:crypto'
import { stableJson } from '../agent/context/history/canonical-history.js'
import type { ConfirmationClaimReference, createConfirmationGate } from '../agent/tools/confirmation.js'
import { validateInputArguments } from './schema-adapter.js'
import type { PreparedToolDefinition, RunIdentity, ToolCall, ToolPlan, ToolResult } from '../agent/models.js'
import type { ToolPort } from '../agent/ports.js'
import type { McpStoredServer } from './server-list.js'
import type { McpDirectoryTool, McpServiceSummary, McpToolLookup } from './tool-directory.js'

type Registry = { capabilities(identity: RunIdentity): Promise<PreparedToolDefinition[]>; tools: ToolPort }
type RuntimeDispatch = { result: string; executed?: boolean } | { error: string; executed?: boolean } | { uncertain: true }

export interface AgentMcpToolPortsOptions {
  services?(ownerId: string): Promise<readonly McpServiceSummary[]>
  directory(ownerId: string, lookup?: McpToolLookup): Promise<readonly McpDirectoryTool[]>
  runtime: { dispatchForAgent(ownerId: string, serverId: string, name: string, args: unknown, signal?: AbortSignal, authorize?: () => Promise<boolean>): Promise<RuntimeDispatch> }
  authorize(identity: RunIdentity, name: string, signal?: AbortSignal): Promise<boolean>
  confirmation?: {
    readPolicy(ownerId: string, tool: McpDirectoryTool, signal: AbortSignal): Promise<{
      mode: 'auto' | 'confirm_all'; version: string
      parentAutoApprove?: boolean
    } | null>
    gate: Pick<ReturnType<typeof createConfirmationGate>, 'prepare' | 'verify'>
    claim(reference: ConfirmationClaimReference, signal: AbortSignal): Promise<boolean>
  }
  configured?(identity: RunIdentity, name: string, signal?: AbortSignal): Promise<boolean>
}

export function createMcpConfirmationPolicy(
  servers: (owner: string) => Promise<readonly McpStoredServer[]>,
  automatic: () => Promise<boolean>,
): NonNullable<AgentMcpToolPortsOptions['confirmation']>['readPolicy'] {
  return async (owner, tool, signal) => {
    signal.throwIfAborted()
    const row = (await servers(owner)).find(server => server.id === tool.server_id)
    if (!row?.enabled || row.transport !== 'http') return null
    const mode = row.confirm_mode
    if (mode !== 'auto' && mode !== 'confirm_all') return null
    const parentAutoApprove = await automatic()
    signal.throwIfAborted()
    return { mode, parentAutoApprove, version: createHash('sha256').update(JSON.stringify(row)).digest('hex') }
  }
}

/** Web 与 Desktop 共用动态 MCP 声明、串行计划、授权和未知结果处理。 */
export function createMcpAgentToolPorts(options: AgentMcpToolPortsOptions & { base: Registry }) {
  async function allowed(identity: RunIdentity, name: string, signal?: AbortSignal) {
    try { return await options.configured?.(identity, name, signal) !== false && await options.authorize(identity, name, signal) === true }
    catch { return false }
  }
  async function declared(ownerId: string, lookup?: McpToolLookup) {
    const result = new Map<string, McpDirectoryTool>()
    for (const tool of await options.directory(ownerId, lookup))
      if (tool.name.startsWith('mcp_') && !result.has(tool.name)) result.set(tool.name, tool)
    return result
  }
  const tools: ToolPort = {
    async plan(calls, identity): Promise<ToolPlan> {
      if (calls.some(call => call.name.startsWith('mcp_'))) return { mode: 'serial' }
      return options.base.tools.plan ? options.base.tools.plan(calls, identity) : { mode: 'parallel', maxConcurrency: 5 }
    },
    async dispatch(call: ToolCall, scope): Promise<ToolResult> {
      if (!call.name.startsWith('mcp_')) return options.base.tools.dispatch(call, scope)
      const identity = Object.freeze({ ...scope.identity })
      scope.signal.throwIfAborted()
      if (!await allowed(identity, call.name, scope.signal))
        return { kind: 'completed', value: { error: '工具不存在或未开放' }, successful: false, mutated: false, executed: false }
      const tool = (await declared(identity.ownerId, options.services ? { names: [call.name] } : undefined)).get(call.name)
      if (!tool) return { kind: 'completed', value: { error: '工具不存在或未开放' }, successful: false, mutated: false, executed: false }
      scope.signal.throwIfAborted()
      const confirmation = options.confirmation
      let authorizeDispatch = options.services ? () => allowed(identity, call.name, scope.signal) : undefined
      if (confirmation) {
        const rejected = (error: string): ToolResult =>
          ({ kind: 'completed', value: { error }, successful: false, mutated: false, executed: false })
        if (call.parseError) return rejected('MCP 工具参数无效')
        const validated = validateInputArguments(tool.name, tool.input_schema, call.input)
        if (!validated.success) {
          return { kind: 'completed', value: { result: JSON.stringify(validated.error) },
            successful: false, mutated: false, executed: false }
        }
        const policy = await confirmation.readPolicy(identity.ownerId, tool, scope.signal)
        if (!policy) return rejected('MCP 工具不可用，请重新加载工具目录')
        const digest = (value: unknown) => createHash('sha256').update(stableJson(value)).digest('hex')
        const argsDigest = digest(validated.data)
        const snapshot = {
          targetRefs: { mcp_server: [tool.server_id] },
          targetsDigest: digest([tool.server_id, tool.name]),
          versionsDigest: digest([policy.version, policy.mode, policy.parentAutoApprove === true, tool.input_schema]),
          displaySummary: `调用 MCP 工具「${tool.name}」`,
        }
        let claim: ConfirmationClaimReference | undefined
        if (scope.resolution || (policy.mode === 'confirm_all' && !policy.parentAutoApprove)) {
          if (!scope.resolution) {
            const prepared = await confirmation.gate.prepare(call, scope, argsDigest, snapshot)
            return prepared.ok ? { kind: 'waiting', interaction: prepared.value } : rejected('无法申请 MCP 调用确认')
          }
          const approved = await confirmation.gate.verify(call, scope, argsDigest, snapshot)
          if (!approved.ok) return rejected('MCP 调用确认无效或已过期')
          claim = approved.value
        }
        const stillAuthorized = async () => {
          if (!await allowed(identity, call.name, scope.signal)) return false
          const current = await confirmation.readPolicy(identity.ownerId, tool, scope.signal)
          return current?.version === policy.version && current.mode === policy.mode
            && Boolean(current.parentAutoApprove) === Boolean(policy.parentAutoApprove)
        }
        authorizeDispatch = async () => {
          if (!await stillAuthorized()) return false
          if (!claim) return true
          return await confirmation.claim(claim, scope.signal) && await stillAuthorized()
        }
      }
      let result: RuntimeDispatch
      try { result = await options.runtime.dispatchForAgent(identity.ownerId, tool.server_id, tool.name, call.input, scope.signal,
        authorizeDispatch) }
      catch { return { kind: 'unknown' } }
      if ('uncertain' in result) return { kind: 'unknown' }
      if ('error' in result) {
        const executed = result.executed !== false
        return { kind: 'completed', value: { error: result.error }, successful: false, mutated: executed, executed }
      }
      if (result.executed === false)
        return { kind: 'completed', value: { result: result.result }, successful: false, mutated: false, executed: false }
      return { kind: 'completed', value: { result: result.result }, successful: true, mutated: true, executed: true }
    },
    async reconcile(call, identity) {
      if (call.name.startsWith('mcp_')) return { kind: 'unknown' }
      return options.base.tools.reconcile(call, identity)
    },
    async reconcileAfterUnknown(call, identity, signal) {
      if (call.name.startsWith('mcp_')) return { kind: 'unknown' }
      return await options.base.tools.reconcileAfterUnknown?.(call, identity, signal) ?? { kind: 'unknown' }
    },
  }
  return {
    async capabilities(identity: RunIdentity, lookup?: McpToolLookup): Promise<PreparedToolDefinition[]> {
      identity = Object.freeze({ ...identity })
      const builtins = await options.base.capabilities(identity)
      if (options.services && !lookup) return builtins
      const names = new Set(builtins.map(tool => tool.name))
      const dynamic: PreparedToolDefinition[] = []
      for (const [name, tool] of await declared(identity.ownerId, options.services ? lookup : undefined)) {
        if (names.has(name) || !await allowed(identity, name)) continue
        names.add(name)
        dynamic.push({ name, schema: { type: 'function', function: {
          name, description: tool.description, parameters: tool.input_schema,
        } } as PreparedToolDefinition['schema'] })
      }
      return options.services && lookup?.server ? dynamic : [...builtins, ...dynamic]
    },
    tools,
  }
}
