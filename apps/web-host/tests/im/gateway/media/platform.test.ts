import { QqMediaIngressError } from '@gugu/gateway/qq'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseQqMessage } from '@gugu/gateway/qq'
import { createPlatformMedia, type PlatformAttachmentStore } from '../../../../src/modules/im/gateway/media/platform.js'
import type { ProviderTransport } from '@gugu/model-gateway/providers'
import { createTelegramBotApi } from '@gugu/gateway/telegram'
import { normalizeTelegramMessage } from '@gugu/gateway/telegram'

const scope = { ownerId: '11111111-1111-4111-8111-111111111111', botId: '4', platform: 'qq' as const, chatType: 'c2c' as const, chatId: null, platformUserId: 'member-a' }
const signal = new AbortController().signal
const response = (status: number, headers: Record<string, string> = {}, bytes: Uint8Array = Buffer.from('data')) => ({ status, headers, body: (async function* () { yield bytes })(), cancel() {} })
function storage() {
  const staged: unknown[] = [], released: unknown[] = []
  const value: PlatformAttachmentStore = {
    stage: async (input, signal) => { assert.equal(signal?.aborted, false); staged.push(input); return { ownerId: scope.ownerId, attachId: `attachment-${staged.length}`, created: true, creationReceipt: `receipt-${staged.length}` } },
    reuse: async () => { throw new Error('测试不应复用引用') }, release: async input => { released.push(input) },
  }
  return { value, staged, released }
}
test('QQ每次重定向均经正式公网校验，拒绝私网前不发第二次HTTP且不暂存', async () => {
  const store = storage(), requests: string[] = []
  const transport: ProviderTransport = { request: async input => { requests.push(input.url); return response(302, { location: 'http://127.0.0.1/private' }) }, async close() {} }
  const media = createPlatformMedia({ storage: store.value, transport, resolve: async () => [{ address: '9.9.9.9', family: 4 }] })
  const parsed = parseQqMessage('C2C_MESSAGE_CREATE', { id: 'qq-a', content: '附件', author: { user_openid: 'member-a' }, attachments: [{ url: 'https://cdn.example.test/file', filename: '合成.txt' }] }, { botId: '4', ownerId: scope.ownerId })!
  await assert.rejects(media.qq(scope, parsed, signal), error => error instanceof Error && error.message === 'IM 媒体接入未完成' && !error.cause)
  assert.deepEqual(requests, ['https://cdn.example.test/file']); assert.equal(store.staged.length, 0)
  await media.close()
})
test('QQ 语音清理 MIME 参数后进入语音暂存，下载拒绝保留状态码', async () => {
  const store = storage()
  let status = 200
  const media = createPlatformMedia({ storage: store.value,
    transport: { request: async () => response(status), async close() {} },
    resolve: async () => [{ address: '9.9.9.9', family: 4 }] })
  const parsed = parseQqMessage('C2C_MESSAGE_CREATE', { id: 'qq-voice', author: { user_openid: 'member-a' },
    attachments: [{ url: 'https://cdn.example.test/voice', filename: '合成.amr', content_type: 'Audio/AMR; codec=amr' }] },
    { botId: '4', ownerId: scope.ownerId })!
  const payload = await media.qq(scope, parsed, signal)
  assert.deepEqual(payload.attachments, ['attachment-1'])
  const staged = store.staged[0] as { mime: string; voice: boolean }
  assert.equal(staged.mime, 'audio/amr')
  assert.equal(staged.voice, true)
  status = 403
  await assert.rejects(media.qq(scope, parsed, signal), error =>
    error instanceof QqMediaIngressError && error.code === 'qq_media_download' && error.httpStatus === 403)
  assert.equal(store.staged.length, 1)
  await media.close()
})
test('QQ 暂存采用图片的实际格式，文件名后缀不覆盖 JPEG', async () => {
  const store = storage(), jpeg = Buffer.from([255, 216, 255, 224])
  const media = createPlatformMedia({ storage: store.value,
    transport: { request: async () => response(200, {}, jpeg), async close() {} },
    resolve: async () => [{ address: '9.9.9.9', family: 4 }] })
  try {
    const parsed = parseQqMessage('C2C_MESSAGE_CREATE', { id: 'qq-image', author: { user_openid: 'member-a' },
      attachments: [{ url: 'https://cdn.example.test/image', filename: '合成.png', content_type: 'image/jpeg' }] },
    { botId: '4', ownerId: scope.ownerId })!
    await media.qq(scope, parsed, signal)
    const staged = store.staged[0] as { ext: string; mime: string }
    assert.equal(staged.ext, 'jpg')
    assert.equal(staged.mime, 'image/jpeg')
  } finally { await media.close() }
})
test('批次暂存失败仅释放本批创建收据，不清理复用或其他owner附件', async () => {
  const store = storage(); let attempts = 0
  const original = store.value.stage
  store.value.stage = async (input, signal) => { if (++attempts === 2) throw new Error('synthetic-sensitive-path'); return original(input, signal) }
  const media = createPlatformMedia({ storage: store.value, transport: { request: async () => response(200), async close() {} }, resolve: async () => [{ address: '9.9.9.9', family: 4 }] })
  const parsed = parseQqMessage('C2C_MESSAGE_CREATE', { id: 'qq-a', content: '附件', author: { user_openid: 'member-a' }, attachments: [
    { url: 'https://cdn.example.test/one', filename: '一.txt' }, { url: 'https://cdn.example.test/two', filename: '二.txt' },
  ] }, { botId: '4', ownerId: scope.ownerId })!
  await assert.rejects(media.qq(scope, parsed, signal), /IM 媒体接入未完成/)
  assert.deepEqual(store.released, [{ scope, attachId: 'attachment-1', creationReceipt: 'receipt-1' }])
  await media.close()
})
test('Telegram引用仅查同scope历史，目标平台消息绑定新draft引用，不重下远程原附件', async () => {
  const store = storage(), refs: unknown[] = [], notices: string[] = []
  store.value.reuse = async input => { refs.push(input); return { ownerId: scope.ownerId, attachId: 'quoted-draft', created: true, creationReceipt: 'quote-receipt' } }
  const media = createPlatformMedia({ storage: store.value }), privateScope = { ...scope, platform: 'telegram' as const }
  const parsed = normalizeTelegramMessage({ update_id: 99, message: { message_id: 31, date: 100, chat: { id: 9, type: 'private' }, from: { id: 9 }, text: '引用这张图',
    reply_to_message: { message_id: 30, chat: { id: 9, type: 'private' }, from: { id: 9 }, photo: [{ file_id: 'never-download-this-file', width: 1, height: 1 }] } } }, { botId: '4', ownerId: scope.ownerId, botUsername: 'gugu', botPlatformId: '99' })!
  const api = createTelegramBotApi({ transport: { request: async () => { throw new Error('引用不得调用网络') }, async close() {} } })
  const payload = await media.telegram(privateScope, parsed, api, async () => { throw new Error('纯引用不取token') }, signal, async text => { notices.push(text) })
  assert.deepEqual(payload?.attachments, ['quoted-draft']); assert.deepEqual(payload?.quoted_attachments, [])
  assert.equal(refs.length, 1); assert.equal((refs[0] as { targetPlatformMessageId: string }).targetPlatformMessageId, '4:9:31')
  assert.equal(store.staged.length, 0); assert.deepEqual(notices, [])
  await media.close(); await api.close()
})

test('QQ 引用附件超出大小限制时保留消息并标注未载入，不再整条丢弃', async () => {
  const store = storage(), requests: string[] = []
  store.value.reuse = async () => null
  const media = createPlatformMedia({ storage: store.value,
    transport: { async request(input) {
      requests.push(input.url)
      // 用 content-length 声明超大体积：下载前就被单文件上限拦下，不必真的传大字节。
      return response(200, { 'content-length': String(101 * 1024 * 1024) }, Buffer.alloc(0))
    }, async close() {} },
    resolve: async () => [{ address: '9.9.9.9', family: 4 }] })
  const group = { ...scope, chatType: 'group' as const, chatId: 'synthetic-group' }
  try {
    const parsed = parseQqMessage('GROUP_AT_MESSAGE_CREATE', {
      id: 'reply-event', content: '看一下这张图', group_openid: group.chatId,
      author: { user_openid: group.platformUserId },
      message_scene: { ext: ['msg_idx=reply-index', 'msg_ref_idx=original-index'] },
      msg_elements: [{ msg_idx: 'original-index', image: { url: 'https://cdn.example.test/quoted-image' } }],
    }, { botId: group.botId, ownerId: group.ownerId })!
    const payload = await media.qq(group, parsed, signal)
    assert.match(String(payload.text), /引用附件超出大小限制/)
    assert.deepEqual(payload.attachments, [])
    assert.equal(store.staged.length, 0)
    assert.equal(requests.length, 1)
  } finally { await media.close() }
})

test('QQ 群聊引用未入库的原图时下载图片并归入当前消息，已有原图时复用', async () => {
  const store = storage(), requests: string[] = [], refs: string[] = []
  let cached = false
  store.value.reuse = async input => {
    refs.push(input.sourcePlatformMessageId)
    return cached ? { ownerId: scope.ownerId, attachId: 'quoted-draft', created: true, creationReceipt: 'quote-receipt' } : null
  }
  const media = createPlatformMedia({ storage: store.value,
    transport: { async request(input) {
      requests.push(input.url)
      return response(200, {}, Buffer.from([255, 216, 255, 224]))
    }, async close() {} },
    resolve: async () => [{ address: '9.9.9.9', family: 4 }] })
  const group = { ...scope, chatType: 'group' as const, chatId: 'synthetic-group' }
  try {
    const parsed = parseQqMessage('GROUP_AT_MESSAGE_CREATE', {
      id: 'reply-event', content: '看一下这张图', group_openid: group.chatId,
      author: { user_openid: group.platformUserId },
      message_scene: { ext: ['msg_idx=reply-index', 'msg_ref_idx=original-index'] },
      msg_elements: [{ msg_idx: 'original-index', image: { url: 'https://cdn.example.test/quoted-image' } }],
    }, { botId: group.botId, ownerId: group.ownerId })!
    const payload = await media.qq(group, parsed, signal)
    assert.equal(payload.reply_to_platform_message_id, 'original-index')
    assert.deepEqual(payload.attachments, ['attachment-1'])
    assert.deepEqual(requests, ['https://cdn.example.test/quoted-image'])
    assert.deepEqual(store.staged.map(input => {
      const { sourcePlatformMessageId, sourceAttachmentIndex, quoted, mime } = input as Parameters<PlatformAttachmentStore['stage']>[0]
      return { sourcePlatformMessageId, sourceAttachmentIndex, quoted, mime }
    }), [{ sourcePlatformMessageId: 'reply-index', sourceAttachmentIndex: 0, quoted: true, mime: 'image/jpeg' }])
    cached = true
    assert.deepEqual((await media.qq(group, parsed, signal)).attachments, ['quoted-draft'])
    assert.deepEqual(refs, ['original-index', 'original-index'])
    assert.equal(requests.length, 1)
  } finally { await media.close() }
})

test('QQ 群成员引用没有本地副本的 ZIP 时只下载一次，保留原名、字节和引用归属', async () => {
  const store = storage()
  store.value.reuse = async () => null
  const requests: string[] = []
  const bytes = Buffer.concat([Buffer.from([80, 75, 5, 6]), Buffer.alloc(18)])
  const media = createPlatformMedia({ storage: store.value,
    transport: { async request(input) {
      requests.push(input.url)
      return response(200, {}, bytes)
    }, async close() {} },
    resolve: async () => [{ address: '9.9.9.9', family: 4 }] })
  const group = { ...scope, chatType: 'group' as const, chatId: 'synthetic-group' }
  try {
    const parsed = parseQqMessage('GROUP_AT_MESSAGE_CREATE', {
      id: 'reply', content: '保存附件', group_openid: group.chatId,
      author: { user_openid: group.platformUserId },
      message_scene: { ext: ['msg_idx=reply-index', 'ref_msg_idx=original-index'] },
      message_reference: { attachments: [{ file_url: 'https://cdn.example.test/archive', file_name: '合成.01.zip', content_type: 'application/zip' }] },
    }, { botId: group.botId, ownerId: group.ownerId })!
    const payload = await media.qq(group, parsed, signal)
    assert.equal(payload.text, '保存附件')
    assert.deepEqual(payload.attachments, ['attachment-1'])
    assert.deepEqual(requests, ['https://cdn.example.test/archive'])
    const file = store.staged[0] as Parameters<PlatformAttachmentStore['stage']>[0]
    assert.equal(file.quoted, true)
    assert.equal(file.sourcePlatformMessageId, 'reply-index')
    assert.equal(file.name, '合成.01')
    assert.equal(file.ext, 'zip')
    assert.deepEqual(file.bytes, bytes)
  } finally { await media.close() }
})
