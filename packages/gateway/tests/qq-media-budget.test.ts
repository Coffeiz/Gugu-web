import assert from 'node:assert/strict'
import test from 'node:test'
import { type QqQuotedMediaFailure, appendQqQuotedMediaNotices, processQqMedia, QqMediaIngressError } from '../dist/platforms/qq/media-download.js'
import { createImMediaBudget } from '../dist/runtime/media-budget.js'

const signal = new AbortController().signal

function transportOf(size) {
  return {
    transport: {
      request: async () => ({
        status: 200,
        headers: {},
        body: (async function* () { yield Buffer.alloc(size, 7) })(),
        cancel() {},
      }),
    },
    resolve: async () => [{ address: '9.9.9.9', family: 4 as const }],
  }
}

const direct = (index) => ({
  source: 'message' as const, attachmentIndex: index, sourcePlatformMessageId: null,
  item: { url: `https://cdn.example.test/${index}`, filename: `${index}.jpg`, content_type: 'image/jpeg' },
})
const quoted = () => ({
  source: 'quote' as const, attachmentIndex: 0, sourcePlatformMessageId: 'msg-1',
  item: { url: 'https://cdn.example.test/quoted', filename: 'quoted.jpg', content_type: 'image/jpeg' },
})

test('直传附件按单文件上限判断：两个各 400 字节的文件在 1KB 批次内都会被接收', async () => {
  const budget = createImMediaBudget(1024, 4, 512)
  const received = []
  await processQqMedia([direct(0), direct(1)], budget, signal, {
    ...transportOf(400),
    quoteFailure: code => assert.fail(code),
    quote: async () => false,
    file: async (_media, file) => { received.push(file.bytes.byteLength) },
  })
  assert.deepEqual(received, [400, 400])
})

test('引用附件超出单文件上限时保留消息并标记未载入，不再整条丢弃', async () => {
  const budget = createImMediaBudget(1024, 4, 512)
  const failures = new Set<QqQuotedMediaFailure>()
  const received = []
  const processed = await processQqMedia([quoted()], budget, signal, {
    ...transportOf(1024),
    quoteFailure: code => failures.add(code),
    quote: async () => false,
    file: async (_media, file) => { received.push(file.bytes.byteLength) },
  })
  assert.equal(processed, true)
  assert.deepEqual([...failures], ['qq_media_size'])
  assert.deepEqual(received, [])
})

test('直传附件超出单文件上限时整批失败并给出 qq_media_size', async () => {
  const budget = createImMediaBudget(1024, 4, 512)
  await assert.rejects(processQqMedia([direct(0)], budget, signal, {
    ...transportOf(1024),
    quoteFailure: code => assert.fail(code),
    quote: async () => false,
    file: async () => {},
  }), error => error instanceof QqMediaIngressError && error.code === 'qq_media_size')
})

test('引用 MOV 在原附件无法复用时下载并交给入库', async () => {
  const media = quoted()
  media.item.filename = 'clip.mov'
  media.item.content_type = 'video/quicktime'
  const received = []
  await processQqMedia([media], createImMediaBudget(1024, 4, 512), signal, {
    ...transportOf(400),
    quoteFailure: code => assert.fail(code),
    quote: async () => false,
    file: async (_media, file) => { received.push([file.ext, file.mime, file.bytes.byteLength, file.quoted]) },
  })
  assert.deepEqual(received, [['mov', 'video/quicktime', 400, true]])
})


test('引用附件无法复用时与直发使用相同格式识别，保留引用标记', async () => {
  for (const [filename, content_type] of [
    ['合成.zip', 'application/zip'], ['合成.zip', 'application/octet-stream'],
    ['示例.pdf', 'application/pdf'], ['示例.amr', 'audio/amr'], ['未知.xyz', 'application/octet-stream'],
  ]) {
    const media = quoted()
    Object.assign(media.item, { filename, content_type })
    const received: unknown[] = []
    await processQqMedia([media], createImMediaBudget(1024, 4, 512), signal, {
      ...transportOf(32), quote: async () => false, quoteFailure: code => assert.fail(code),
      file: async (_, file) => { received.push([file.ext, file.mime, file.voice, file.quoted, file.bytes.length]) },
    })
    assert.deepEqual(received, [[filename.split('.').pop(), content_type, filename.endsWith('.amr'), true, 32]])
  }
})

test('引用语音没有下载地址时优先复用原附件，原附件不可用时保留正文并提示直接发送', async () => {
  const media = quoted()
  media.item.url = ''
  media.item.filename = '示例.amr'
  media.item.content_type = 'application/octet-stream'
  for (const available of [true, false]) {
    const failures = new Set<QqQuotedMediaFailure>()
    const lookedUp = []
    const result = await processQqMedia([media], createImMediaBudget(1024, 4, 512), signal, {
      transport: { request: async () => assert.fail('引用语音不得重新下载') },
      async quote(item, sourceId) {
        lookedUp.push([sourceId, item.attachmentIndex])
        return available
      },
      quoteFailure: code => failures.add(code),
      file: async () => assert.fail('未从原消息复用的语音不得入库'),
    })
    assert.equal(result, true)
    assert.deepEqual(lookedUp, [['msg-1', 0]])
    assert.deepEqual([...failures], available ? [] : ['qq_quote_unavailable'])
    const text = appendQqQuotedMediaNotices('听下', failures)
    if (available) assert.equal(text, '听下')
    else assert.match(text, /^听下\n\n［引用附件未能载入.*请直接发送原附件。］$/u)
  }
})

test('引用图片下载被拒时保留消息，且不报告大小超限', async () => {
  const failures = new Set<QqQuotedMediaFailure>()
  const processed = await processQqMedia([quoted()], createImMediaBudget(1024, 4, 512), signal, {
    transport: { request: async () => ({ status: 403, headers: {}, body: null, cancel() {} }) },
    resolve: async () => [{ address: '9.9.9.9', family: 4 as const }],
    quote: async () => false,
    quoteFailure: code => failures.add(code),
    file: async () => assert.fail('下载失败的文件不得入库'),
  })
  assert.equal(processed, true)
  assert.deepEqual([...failures], ['qq_media_download'])
  assert.doesNotMatch(appendQqQuotedMediaNotices('看图', failures), /超出大小限制/u)
})
