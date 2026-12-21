/**
 * ACP（Agent Client Protocol）线协议常量与类型。
 *
 * 命名注意：提供界面的一方是 Client，提供 AI 能力的一方是 Agent。
 * 咕咕作为 Client，外部编码 agent（codex-acp、claude-agent-acp）作为 Agent。
 *
 * 参考：https://agentclientprotocol.com/protocol/v1/overview
 */

/** 当前稳定 wire 版本。v2 仍为预览，兼容性由 initialize 协商的 protocolVersion 决定。 */
export const ACP_PROTOCOL_VERSION = 1

export const ACP_PREVIEW_PROTOCOL_VERSION = 2

/** Client → Agent：Client 发给 Agent 的请求。 */
export const CLIENT_METHODS = {
  initialize: 'initialize',
  authenticate: 'authenticate',
  sessionNew: 'session/new',
  sessionLoad: 'session/load',
  sessionPrompt: 'session/prompt',
  sessionCancel: 'session/cancel',
  sessionSetMode: 'session/set_mode',
  sessionSetModel: 'session/set_model',
  logout: 'logout',
} as const

/** Agent → Client：Agent 发给 Client 的请求。 */
export const AGENT_METHODS = {
  requestPermission: 'session/request_permission',
  readTextFile: 'fs/read_text_file',
  writeTextFile: 'fs/write_text_file',
  terminalCreate: 'terminal/create',
  terminalOutput: 'terminal/output',
  terminalRelease: 'terminal/release',
  terminalWaitForExit: 'terminal/wait_for_exit',
  terminalKill: 'terminal/kill',
  elicitationCreate: 'elicitation/create',
} as const

/** 双方向通知。 */
export const NOTIFICATION_METHODS = {
  sessionUpdate: 'session/update',
  elicitationComplete: 'elicitation/complete',
} as const

export type ClientMethod = (typeof CLIENT_METHODS)[keyof typeof CLIENT_METHODS]
export type AgentMethod = (typeof AGENT_METHODS)[keyof typeof AGENT_METHODS]

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id: number | string
  method: string
  params?: unknown
}

export interface JsonRpcNotification {
  jsonrpc: '2.0'
  method: string
  params?: unknown
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: number | string
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export type JsonRpcMessage = JsonRpcRequest | JsonRpcNotification | JsonRpcResponse

export function isRequest(message: JsonRpcMessage): message is JsonRpcRequest {
  return 'method' in message && 'id' in message
}

export function isNotification(message: JsonRpcMessage): message is JsonRpcNotification {
  return 'method' in message && !('id' in message)
}

export function isResponse(message: JsonRpcMessage): message is JsonRpcResponse {
  return !('method' in message)
}

/** 客户端能力声明：决定 Agent 能否回调 fs / terminal / elicitation。 */
export interface ClientCapabilities {
  fs?: { readTextFile: boolean; writeTextFile: boolean }
  terminal?: boolean
  elicitation?: Record<string, boolean>
  /** MCP-over-ACP：允许 Agent 通过既有 ACP 连接回访本 Client 提供的 MCP server。 */
  mcpCapabilities?: { acp: boolean }
}

export interface AgentCapabilities {
  loadSession?: boolean
  promptCapabilities?: { image: boolean; audio: boolean; embeddedContext: boolean }
  mcpCapabilities?: { http: boolean; sse: boolean }
}

/** 初始化协商结果。 */
export interface InitializedSession {
  protocolVersion: number
  agentCapabilities: AgentCapabilities
  authMethods: readonly { id: string; name?: string; description?: string }[]
}
