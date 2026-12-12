import { createMcpAgentToolPorts, type AgentMcpToolPortsOptions } from '../../../mcp/agent-tools.js'

type ChatToolRegistry = Parameters<typeof createMcpAgentToolPorts>[0]['base']

/** 主会话只将宿主已授权的连接器能力组装到当前工具注册器。 */
export function createChatToolRegistry(base: ChatToolRegistry, mcp?: AgentMcpToolPortsOptions) {
  return mcp ? createMcpAgentToolPorts({ ...mcp, base }) : base
}
