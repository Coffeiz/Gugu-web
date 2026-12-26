import { describe, expect, it } from 'vitest'
import { isNotification, isRequest, isResponse, type JsonRpcMessage } from '../../src/drivers/acp/index.js'

describe('ACP 双向 JSON-RPC 消息分流', () => {
  it.each([
    [{ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: 1 } }, 'request'],
    [{ jsonrpc: '2.0', id: 'permission-1', method: 'session/request_permission', params: {} }, 'request'],
    [{ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 'session-1' } }, 'notification'],
    [{ jsonrpc: '2.0', id: 0, result: { protocolVersion: 1 } }, 'response'],
    [{ jsonrpc: '2.0', id: 'permission-1', error: { code: -32601, message: '不支持的方法' } }, 'response'],
  ] as const)('经过 JSON 传输后只进入 %s 对应的处理器', (wire, expected) => {
    const message = JSON.parse(JSON.stringify(wire)) as JsonRpcMessage
    const destinations = [isRequest(message) && 'request', isNotification(message) && 'notification', isResponse(message) && 'response'].filter(Boolean)
    expect(destinations).toEqual([expected])
  })
})
