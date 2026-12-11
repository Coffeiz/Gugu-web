import { expect, it } from 'vitest'
import { projectAgentTimelineEvents } from '../../../src/agent/sessions/message-projection.js'

it.each(['completed', 'partial', 'failed', 'unknown'])('历史生图事件保留 %s 状态，详细输入和结果仍按需读取', status => {
  const [event] = projectAgentTimelineEvents([{ id: 1, displayTimeline: [
    { kind: 'tool', toolName: 'generate_image', toolInput: { prompt: '合成提示词' },
      toolResult: JSON.stringify({ status, error: '合成错误详情' }) },
  ] }])
  expect(event).toMatchObject({ imageGenerationOutcome: status, detailsAvailable: true })
  expect(event).not.toHaveProperty('toolInput')
  expect(event).not.toHaveProperty('toolResult')
})

it('生成附件在历史中保留对应的调用和实际图片尺寸', () => {
  const [event] = projectAgentTimelineEvents([{ id: 2, displayTimeline: [
    { kind: 'assistant', generatedImageToolCallId: 'synthetic-call',
      files: [{ attach_id: 'synthetic-image', ext: 'png', img_width: 1536, img_height: 2048 }] },
  ] }])
  expect(event).toMatchObject({
    generatedImageToolCallId: 'synthetic-call',
    files: [{ attach_id: 'synthetic-image', img_width: 1536, img_height: 2048 }],
  })
})
