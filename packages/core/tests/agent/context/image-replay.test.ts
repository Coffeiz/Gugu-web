import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { createCanonicalContextPort } from '../../../src/agent/context/assemble.js'
import {
  limitRequestImages,
  MAX_IMAGES_PER_REQUEST,
  MODEL_UNSUPPORTED_IMAGE_PLACEHOLDER,
  replayHistoricalImages,
  resolveMaxImagesPerRequest,
  withHistoryImageReferences,
} from '../../../src/agent/context/history/image-replay.js'
import type { CanonicalMessage, PersistedHistoryRow } from '../../../src/agent/models.js'
import { projectAnthropicHistory } from '../../../src/agent/providers/anthropic/history.js'
import { createPolicy } from '../../../src/agent/providers/base.js'
import { prepareOpenAiCache } from '../../../src/agent/providers/openai/history.js'
import { responsesContent } from '../../../src/agent/providers/openai/responses.js'

const idFor = (index: number) => index.toString(16).padStart(32, '0')
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const pngBytes = Buffer.from('89504e470d0a1a0a', 'hex')

function rowWithImages(seq: number, ids: string[]): PersistedHistoryRow {
  return {
    ownerId: 'owner-1',
    sessionId: '1',
    id: String(seq),
    messageSeq: seq,
    role: 'user',
    content: `第 ${seq} 轮`,
    files: ids.map(attach_id => ({ attach_id, kind: 'image', ext: 'png', name: `图${attach_id.slice(-2)}.png`, size: pngBytes.byteLength })),
  }
}

describe('resolveMaxImagesPerRequest', () => {
  it('默认 20，模型声明和 Mistral 官方主机取最小值', () => {
    expect(resolveMaxImagesPerRequest()).toBe(MAX_IMAGES_PER_REQUEST)
    expect(resolveMaxImagesPerRequest({ max_images_per_request: 10 })).toBe(10)
    expect(resolveMaxImagesPerRequest({ max_images_per_request: 50 })).toBe(20)
    expect(resolveMaxImagesPerRequest({ base_url: 'https://api.mistral.ai/v1' })).toBe(8)
    expect(resolveMaxImagesPerRequest({ base_url: 'https://proxy.example.com/v1' })).toBe(20)
  })
})

describe('replayHistoricalImages', () => {
  it('从新到旧回放剩余配额，移除已回放附件的冗余提示并保留超限占位', async () => {
    const entries = Array.from({ length: 24 }, (_, idx) => {
      const id = idFor(idx + 1)
      const row = rowWithImages(idx + 1, [id])
      const message: CanonicalMessage = {
        role: 'user',
        content: [{ type: 'text', text: `第 ${idx + 1} 轮\n\n[历史图片附件：attach_id=${id}，名称=图.png]` }],
      }
      return { row, message }
    })
    const readImage = vi.fn(async () => ({ bytes: pngBytes, mime: 'image/png' }))
    const result = await replayHistoricalImages(entries, {
      ownerId: 'owner-1',
      sessionId: '1',
      runId: 'run-42',
      port: { readImage },
      currentTurnImages: 2,
    })
    expect(result.stats).toEqual({ replayed: 18, omittedBudget: 6, unavailable: 0 })
    expect(readImage).toHaveBeenCalledTimes(18)
    expect(readImage).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'owner-1', sessionId: '1', runId: 'run-42' }), undefined)
    // 最新 18 条包含 image block 且去掉了冗余 attach_id 提示
    const newest = result.entries[23]!.message.content as Array<{ type: string; text?: string }>
    expect(newest.some(block => block.type === 'image')).toBe(true)
    expect(newest.some(block => block.type === 'text' && block.text?.includes('[历史图片附件：'))).toBe(false)
    // 最旧 6 条带超限占位符
    const oldest = result.entries[0]!.message.content as Array<{ type: string; text?: string }>
    expect(oldest.some(block => block.type === 'image')).toBe(false)
    expect(oldest.some(block => block.type === 'text' && block.text?.includes('只保留最近 20 张图片'))).toBe(true)
    // 原 canonical 数组未被原地修改
    const orig = entries[23]!.message.content as Array<{ type: string }>
    expect(orig.some(block => block.type === 'image')).toBe(false)
  })

  it('附件读取失败或返回 null 时显式降级并计数', async () => {
    const id = idFor(1)
    const entries = [{
      row: rowWithImages(1, [id]),
      message: { role: 'user' as const, content: '看图' },
    }]
    const result = await replayHistoricalImages(entries, {
      ownerId: 'owner-1',
      sessionId: '1',
      port: { readImage: async () => null },
    })
    expect(result.stats).toEqual({ replayed: 0, omittedBudget: 0, unavailable: 1 })
    const content = result.entries[0]!.message.content as Array<{ type: string; text?: string }>
    expect(content.some(block => block.text?.includes(`图片未能重新载入：attach_id=${id}`))).toBe(true)
  })
})

describe('limitRequestImages', () => {
  it('仅保留最新的 maxImages 张图片，且未改动消息保持对象同一性', () => {
    const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
    const unchanged: CanonicalMessage = { role: 'assistant', content: 'ok' }
    const messages: CanonicalMessage[] = [
      { role: 'user', content: [img, img] },
      unchanged,
      { role: 'user', content: [img] },
    ]
    const limited = limitRequestImages(messages, 1)
    expect(limited.omittedCount).toBe(2)
    expect(limited.messages[1]).toBe(unchanged)
    expect((limited.messages[0]!.content as Array<{ type: string; text?: string }>)).toHaveLength(1)
    expect((limited.messages[0]!.content as Array<{ type: string; text?: string }>)[0]!.type).toBe('text')
    expect((limited.messages[2]!.content as Array<{ type: string }>)[0]!.type).toBe('image')
  })
})

describe('切模型图片降级', () => {
  const textOnlyPolicy = createPolicy('text-only', {
    capabilities: () => ({
      api_format: 'anthropic', cache_mode: 'active', thinking: false,
      structured_json: false, structured_schema: false, tools: true,
      parallel_tools: true, image: false, audio: false, video: false,
    }),
  })

  it('Anthropic 投影遇到不支持视觉的模型时替换占位符而非抛错', () => {
    const img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }
    const messages: CanonicalMessage[] = [{ role: 'user', content: [{ type: 'text', text: '看看' }, img, img] }]
    const projected = projectAnthropicHistory(messages, { model: 'text-only' }, textOnlyPolicy)
    expect(projected[0]!.content).toEqual([
      { type: 'text', text: '看看' },
      { type: 'text', text: MODEL_UNSUPPORTED_IMAGE_PLACEHOLDER },
    ])
  })

  it('Responses 内容转换遇到不支持视觉的模型时替换 input_text 占位符并合并相邻重复项', () => {
    const content = responsesContent(
      [
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
        { type: 'input_image', image_url: 'data:image/png;base64,BBBB' },
      ],
      { image: false, audio_formats: [], video: false },
    )
    expect(content).toEqual([{ type: 'input_text', text: MODEL_UNSUPPORTED_IMAGE_PLACEHOLDER }])
  })
})

describe('prepareOpenAiCache R3 历史图片缓存锚点', () => {
  const cachePolicy = createPolicy('cache-test', {
    explicitCache: () => true,
    singleHistoryCacheAnchor: () => true,
  })
  const history: import('../../../src/agent/providers/contracts.js').JsonObject[] = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }, { type: 'text', text: 'turn1' }] },
    { role: 'assistant', content: 'answer1' },
    { role: 'user', content: 'turn2' },
  ]

  it('B1（旧行为）：遇到历史 base64 图片时锚点被截断到图片之前', () => {
    const b1 = prepareOpenAiCache(history, cachePolicy, { model: 'm' }, digest, history.length, undefined, { cacheHistoricalImages: false })
    // 锚点只落在 system 上，answer1 和 turn2 没有任何 cache_control
    expect(JSON.stringify(b1.messages[3])).not.toContain('cache_control')
    expect(JSON.stringify(b1.messages[2])).not.toContain('cache_control')
  })

  it('B2（R3）：稳定前缀内历史图片不截断缓存锚点', () => {
    const b2 = prepareOpenAiCache(history, cachePolicy, { model: 'm' }, digest, history.length, undefined, { cacheHistoricalImages: true })
    expect(JSON.stringify(b2.messages[3])).toContain('cache_control')
    expect(b2.anchor).not.toBeNull()
  })
})

describe('createCanonicalContextPort 历史图片脱水回归', () => {
  it('savePreparedContext 将回放的历史图片还原为 attachment_ref，同时请求前缀保留 base64 image block', async () => {
    const id = idFor(99)
    let next = 0
    const contextPort = createCanonicalContextPort({
      digest,
      nextId: () => `msg-${++next}`,
      finalization: { async complete() {} },
      references: {
        async dehydrate(entry) { return entry.message },
        async hydrate(entry) { return entry.message },
      },
      preparation: {
        async buildRag() { return { tail: [] } },
        formatMessageTime: () => '2026-12-25 11:45',
        replayImages: { readImage: async () => ({ bytes: pngBytes, mime: 'image/png' }) },
      },
      compaction: { async summarize() { return '' } },
      async prepareRequest() { return { model: 'm', messages: [] } as never },
      currentRequest() { return null },
      diagnoseCompactionFailure() {},
      async stageContinuation() { throw new Error('unused') },
      async releaseContinuations() {},
      async load(identity) {
        return {
          modelIdentity: 'model-1',
          accessScopeHash: 'scope-1',
          contextWindow: 128000,
          input: {
            ownerId: identity.ownerId,
            sessionId: identity.sessionId,
            history: [rowWithImages(1, [id])],
            fixedPrefix: [],
            userTimezone: 'Asia/Shanghai',
            currentUser: { message: { role: 'user', content: '图片里是什么' } },
          },
        }
      },
    })
    const prepared = await contextPort.prepare({ ownerId: 'owner-1', sessionId: '1', runId: 'run-1' }, new AbortController().signal)
    expect('earlyExitReason' in prepared).toBe(false)
    // 持久化 checkpoint 只包含稳定 attachment_ref，不包含 base64 媒体载荷
    if (!('earlyExitReason' in prepared) && 'prepared' in prepared) {
      const savedJson = JSON.stringify(prepared.prepared)
      expect(savedJson).toContain('"type":"attachment_ref"')
      expect(savedJson).toContain(id)
      expect(savedJson).not.toContain('"type":"image"')
      expect(savedJson).not.toContain(pngBytes.toString('base64'))
    }
  })

  it('withHistoryImageReferences 在空 hydrate 宿主（如 Web Host）上还原 attachment_ref 为 base64 图片，缺失时显式占位', async () => {
    const idOk = idFor(11)
    const idMissing = idFor(12)
    const baseCodec = {
      async dehydrate(entry: { message: CanonicalMessage }) { return entry.message },
      async hydrate(entry: { message: CanonicalMessage }) { return entry.message },
    }
    const wrapped = withHistoryImageReferences(baseCodec, {
      readImage: async input => input.attachId === idOk ? { bytes: pngBytes, mime: 'image/png' } : null,
    })
    const result = await wrapped.hydrate({
      sequence: 1, revision: 1, id: 'm1', source: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'attachment_ref', kind: 'image', attach_id: idOk },
          { type: 'attachment_ref', kind: 'image', attach_id: idMissing },
        ],
      },
    } as never, { ownerId: 'owner-1', sessionId: '1', runId: 'run-9' } as never)
    const blocks = result.content as Array<{ type: string; source?: { type: string; media_type: string; data: string }; text?: string }>
    expect(blocks[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: pngBytes.toString('base64') },
    })
    expect(blocks[1]?.type).toBe('text')
    expect(blocks[1]?.text).toContain(`图片未能重新载入：attach_id=${idMissing}`)
  })

  it('同时支持 Web 16 位十六进制 attach_id 的提取、回放、提示清理与水合', async () => {
    const id16 = '0123456789abcdef'
    const row = rowWithImages(7, [id16])
    const replayed = await replayHistoricalImages([{
      row,
      message: {
        role: 'user',
        content: `请看图\n[历史图片附件：shot.png，attach_id=${id16}]`,
      },
    }], {
      ownerId: 'owner-1',
      sessionId: '1',
      maxImages: 20,
      port: { readImage: async input => input.attachId === id16 ? { bytes: pngBytes, mime: 'image/png' } : null },
    })
    expect(replayed.stats.replayed).toBe(1)
    expect(JSON.stringify(replayed.entries[0]?.message.content)).not.toContain('[历史图片附件：')
    const baseCodec = {
      async dehydrate(entry: { message: CanonicalMessage }) { return entry.message },
      async hydrate(entry: { message: CanonicalMessage }) { return entry.message },
    }
    const wrapped = withHistoryImageReferences(baseCodec, {
      readImage: async input => input.attachId === id16 ? { bytes: pngBytes, mime: 'image/png' } : null,
    })
    const hydrated = await wrapped.hydrate({
      sequence: 1, revision: 1, id: 'm16', source: 'user',
      message: { role: 'user', content: [{ type: 'attachment_ref', kind: 'image', attach_id: id16 }] },
    } as never, { ownerId: 'owner-1', sessionId: '1', runId: 'run-16' } as never)
    expect((hydrated.content as Array<{ type: string }>)[0]?.type).toBe('image')
  })
})
