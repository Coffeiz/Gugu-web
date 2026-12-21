import assert from 'node:assert/strict'
import test from 'node:test'
import { sendQqImageBatch } from '../dist/runtime/media-delivery.js'
import { QqMediaUploadError } from '../dist/platforms/qq/media-upload.js'

test('多图同时上传，按原顺序发送，上传失败可继续且未知结果不重发', async () => {
  const first = Promise.withResolvers<void>()
  const started = []
  const sent = []
  const platform = { platform: 'qq' as const,
    mediaUpload: { async upload(input) {
      assert.equal(input.partConcurrencyLimit, 5)
      const { fileName } = input
      started.push(fileName)
      if (fileName === '1.png') await first.promise
      if (fileName === '3.png') throw new QqMediaUploadError('prepare', 'FAILED_CONFIRMED')
      return { file_info: fileName }
    } },
    sender: { async media(_recipient, media) {
      sent.push(media.filename)
      return { platformMessageIds: [], outcome: media.filename === '2.png' ? 'unknown' as const : 'accepted' as const }
    } },
  }
  const inputs = [1, 2, 3, 4].map(index => ({
    platform, scope: { platform: 'qq' as const, chatType: 'group' as const, chatId: 'synthetic', platformUserId: 'owner' },
    file: { name: String(index), ext: 'png', mime: 'image/png' },
    bytes: Uint8Array.of(1), authorize: async () => true,
  }))
  const results = Array.fromAsync(sendQqImageBatch(inputs))
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(started, ['1.png', '2.png'])
  assert.deepEqual(sent, [])
  first.resolve()
  assert.deepEqual((await results).map(item => item.outcome), ['accepted', 'unknown', 'rejected', 'accepted'])
  assert.deepEqual(sent, ['1.png', '2.png', '4.png'])
})

test('QQ 私聊和群聊可投递 100 MiB 普通文件，超过上限时不上传', async () => {
  const { sendImMedia, imOutboundMediaLimits } = await import('../dist/runtime/media-delivery.js')
  const uploads = []
  const platform = { platform: 'qq' as const,
    mediaUpload: { async upload(input) { uploads.push([input.target, input.fileType, input.data.byteLength]); return { file_info: 'synthetic' } } },
    sender: { async media() { return { platformMessageIds: [], outcome: 'accepted' as const } } },
  }
  const limit = 100 * 1024 * 1024
  assert.equal(imOutboundMediaLimits.qq, limit)
  const bytes = new Uint8Array(limit + 1)
  const input = { platform, file: { name: 'sample', ext: 'mov', mime: 'video/quicktime' }, authorize: async () => true }
  for (const chatType of ['c2c', 'group'] as const) {
    const scope = { platform: 'qq' as const, chatType, chatId: 'synthetic', platformUserId: 'owner' }
    await sendImMedia({ ...input, scope, bytes: bytes.subarray(0, limit) })
    await sendImMedia({ ...input, scope, bytes })
  }
  assert.deepEqual(uploads, [['users', 4, limit], ['groups', 4, limit]])
})
