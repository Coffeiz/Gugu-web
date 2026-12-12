import type { Pool } from 'pg'
import { canonicalAgentToolName, createAgentRunToolPorts, type CanonicalRunPreparationPorts, type RunIdentity } from '@gugu/core/agent'
import { createChatToolRegistry } from '@gugu/core/agent/scenes/chat'
import type { AgentDispatchLease } from '../run/dispatch.js'
import type { createAgentToolRegistry } from './registry.js'
import type { AgentMcpToolPortsOptions } from './mcp/ports.js'
import { createWebAgentMcpRunAuthorization } from './mcp/authorize.js'

export function bindWebChatMcp(
  pool: Pick<Pool, 'query'>,
  lease: AgentDispatchLease,
  mcp?: AgentMcpToolPortsOptions,
  confirmationForRun?: (lease: AgentDispatchLease) => AgentMcpToolPortsOptions['confirmation'],
): AgentMcpToolPortsOptions | undefined {
  if (!mcp) return undefined
  const confirmation = confirmationForRun?.(lease) ?? mcp.confirmation
  if (confirmationForRun && !confirmation) return undefined
  const authorization = createWebAgentMcpRunAuthorization(pool, lease)
  return {
    ...mcp,
    confirmation,
    async authorize(identity, name, signal) {
      return await authorization.authorize(identity, name, signal) && await mcp.authorize(identity, name, signal)
    },
  }
}

/** 同一个租约绑定注册器同时提供 Provider schema 和 Harness 实际分派端口。 */
export function createWebAgentToolPorts(
  lease: Pick<AgentDispatchLease, 'identity'>,
  registry: Pick<ReturnType<typeof createAgentToolRegistry>, 'capabilities' | 'tools'>,
  preparation: Omit<CanonicalRunPreparationPorts, 'discover'>,
  mcp?: AgentMcpToolPortsOptions,
): { tools: typeof registry.tools; preparation: CanonicalRunPreparationPorts } {
  const identity = Object.freeze({ ...lease.identity })
  const matchesLease = (candidate: RunIdentity) => candidate.ownerId === identity.ownerId
    && candidate.sessionId === identity.sessionId && candidate.runId === identity.runId
  const boundRegistry = createChatToolRegistry(registry, mcp ? {
    ...mcp,
    async configured(candidate, name, signal) {
      if (!matchesLease(candidate)) return false
      const configuration = await preparation.configuration(candidate, signal ?? new AbortController().signal)
      return configuration.identity.ownerId === identity.ownerId
        && configuration.identity.subject.kind === 'session'
        && configuration.identity.subject.id === identity.sessionId
        && configuration.source === 'web'
        && ((mcp.services && name.startsWith('mcp_') && configuration.toolNames.includes('call_tool') && configuration.toolNames.includes('search_tools'))
          || configuration.toolNames.some(tool => canonicalAgentToolName(tool) === canonicalAgentToolName(name)))
        && (!mcp.configured || await mcp.configured(candidate, name, signal))
    },
  } : undefined)
  return createAgentRunToolPorts({
    identity, registry: boundRegistry, preparation, lazyMcp: Boolean(mcp?.services),
    configurationMatches(configuration) {
      return configuration.source === 'web' && configuration.identity.subject.kind === 'session'
        && configuration.identity.subject.id === identity.sessionId
    },
  })
}
