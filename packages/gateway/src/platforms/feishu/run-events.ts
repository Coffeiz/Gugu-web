import type { RunEvent } from '@gugu/core/agent'
import { resolveImToolLabel } from '@gugu/core/im/run-delivery'
import { createImChartParser, type ImChartRenderer } from '../../runtime/chart-parser.js'
import type { FeishuToolEvent } from './presentation.js'

export interface FeishuStreamFinal { type: 'final'; text: string; cancelled?: boolean; hasFiles?: boolean; creditExhausted?: boolean }
export type FeishuStreamEvent = { type: 'token'; text: string } | FeishuStreamFinal | FeishuToolEvent
  | { type: 'round_end' } | { type: 'chart_image'; source: string; png: Uint8Array }

/** 增量跟踪顶层围栏；源码始终原样透传，渲染失败不能改写canonical正文。 */
export function createFeishuRunEventProjector(options: {
  renderCharts?: ImChartRenderer
  theme?: Parameters<typeof createImChartParser>[0]['theme']
  signal?: AbortSignal
  checkpoint?: unknown
  toolSummary?: { locale?: string | null }
} = {}) {
  const parser = createImChartParser({ ...options, renderCharts: options.renderCharts ?? (async () => []) })
  return {
    snapshot: parser.snapshot,
    /** 调用方须按RunEvent顺序await；不执行平台发送，不新增业务事件或Agent循环。 */
    async push(event: RunEvent): Promise<FeishuStreamEvent[]> {
      const payload = event.payload
      if (event.type === 'token' && typeof payload.text === 'string')
        return [{ type: 'token', text: payload.text }, ...await parser.append(payload.text)]
      // 空的委派事件只用于 QQ 收尾，不在卡片上生成没有名称的工具条目。
      if (event.type === 'tool_call' && Object.keys(payload).length === 0) return []
      if (event.type === 'tool_call' || event.type === 'tool_done') return [{ type: event.type,
        ...(typeof payload.toolCallId === 'string' ? { toolCallId: payload.toolCallId } : {}),
        ...(typeof payload.name === 'string' ? { name: payload.name, label: resolveImToolLabel(payload.name, payload.display, undefined, options.toolSummary?.locale) } : {}),
        ...(typeof payload.status === 'string' ? { status: payload.status } : {}),
        ...(typeof payload.toolDurationMs === 'number' && Number.isFinite(payload.toolDurationMs) ? { toolDurationMs: payload.toolDurationMs } : {}),
        ...('display' in payload ? { display: payload.display } : {}),
        ...('input' in payload ? { input: payload.input } : {}),
        ...('result' in payload ? { result: payload.result } : {}),
      }]
      if (event.type === 'round_end') return [{ type: 'round_end' }]
      if (event.type === 'final') {
        const charts = await parser.finish()
        const creditExhausted = payload.status === 'failed' && payload.errorCode === 'insufficient_credits'
        return [...charts, { type: 'final', text: !creditExhausted && typeof payload.text === 'string' ? payload.text : '',
          cancelled: payload.status === 'cancelled', ...(creditExhausted ? { creditExhausted } : {}),
          hasFiles: Array.isArray(payload.files) && payload.files.length > 0 }]
      }
      return []
    },
  }
}
