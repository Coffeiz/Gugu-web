import assert from 'node:assert/strict'
import type { ToolResult } from '@gugu/core/agent'

/** 验证真实缓存投影和 checkpoint 信封后读取工具结果，不绕过 Provider wire。 */
export function providerToolPayload(message: { tool_call_id?: string; content?: unknown },
  committed: readonly { callId: string; result: ToolResult }[], verifyLabels = false): unknown {
  let content = message.content
  if (typeof content !== 'string') {
    assert.ok(Array.isArray(content))
    assert.equal(content.length, 1)
    assert.deepEqual(Object.keys(content[0]).sort(), ['cache_control', 'text', 'type'])
    assert.equal(content[0].type, 'text')
    assert.deepEqual(content[0].cache_control, { type: 'ephemeral' })
    content = content[0].text
  }
  assert.ok(typeof content === 'string')
  assert.ok(content.startsWith('[tool_result]'))
  const result = committed.findLast(entry => entry.callId === message.tool_call_id)?.result
  assert.ok(result?.kind === 'completed')
  const envelope = (typeof result.value === 'string' ? JSON.parse(result.value) : result.value) as {
    type: string; scope: { callId: string }; payload: unknown
  }
  assert.equal(envelope.type, 'harness-tool-result-checkpoint')
  assert.equal(envelope.scope.callId, message.tool_call_id)
  assert.match(content, result.successful
    ? /^\[tool_result\].* · success/u
    : /^\[tool_result\].* · (error|unknown|partial|cancelled)/u)
  if (result.successful && /^(?:canvas-|tasks$)/u.test(message.tool_call_id ?? '')) {
    const value = result.modelValue === undefined ? envelope.payload : result.modelValue
    const rows = Array.isArray(value) ? value : [value]
    const fields = new Set(content.split('\n').map(line => line.trim()))
    assert.ok(content.includes('\n'))
    for (const row of rows) {
      for (const [key, value] of Object.entries(row)) {
        if (['id', 'workspace_id', 'filesystem_authorized', 'canvas_id', 'deleted_node_id', 'deleted_relation_id', 'can_restore', 'atomic', 'deleted'].includes(key))
          assert.ok(fields.has(`[${key}]${value}`), `模型回执缺少字段 ${key}`)
      }
    }
  }
  if (verifyLabels && Array.isArray(envelope.payload)) {
    for (const row of envelope.payload) {
      const label = row.name ?? row.title
      if (typeof label === 'string') assert.ok(content.includes(label))
    }
  }
  return JSON.parse(JSON.stringify(result.modelValue === undefined ? envelope.payload : result.modelValue))
}
