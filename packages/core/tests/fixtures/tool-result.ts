import type { ToolResult } from '../../src/agent/models.js'

/** 需要结果正文的测试先验证工具已经完成，不把等待或未知状态当成空结果。 */
export function completedValue(result: ToolResult): unknown {
  if (result.kind !== 'completed') throw new Error(`工具未完成：${result.kind}`)
  return result.value
}
