import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createWebHistoryImageReplayPort } from '../../../src/modules/agent/context/history-images.js'

const ownerId = '11111111-1111-4111-8111-111111111111'
const otherOwnerId = '22222222-2222-4222-8222-222222222222'
const attachId = 'a'.repeat(32)
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex')

test('createWebHistoryImageReplayPort 按 ownerId + sessionId 读取并缓存缩放后的历史图片', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-web-history-img-'))
  try {
    const key = `${ownerId}/.chat_attachments/${attachId}`
    await mkdir(join(root, ownerId, '.chat_attachments'), { recursive: true })
    await writeFile(join(root, key), png)

    let fitCalls = 0
    let lastParams: unknown[] | undefined
    const fit = async (input: { bytes: Uint8Array; ext: string }) => {
      fitCalls++
      return { bytes: Buffer.from(input.bytes), mime: 'image/png' as const, width: 1, height: 1 }
    }
    const query = async (_sql: string, params?: unknown[]) => {
      lastParams = params
      return {
        rows: [{ attach_id: attachId, user_id: ownerId, storage_key: key, ext: 'png', kind: 'image', size: png.byteLength }],
      }
    }
    const port = createWebHistoryImageReplayPort({ query } as never, root, { fit })

    const first = await port.readImage({ ownerId, sessionId: '10', attachId, expectedBytes: png.byteLength })
    assert.equal(first?.mime, 'image/png')
    assert.equal(first?.bytes.byteLength, png.byteLength)
    assert.equal(fitCalls, 1)

    // 同一文件 stamp 命中内存缓存，不再重复 fit
    const second = await port.readImage({ ownerId, sessionId: '10', attachId, expectedBytes: png.byteLength })
    assert.equal(second?.bytes.byteLength, png.byteLength)
    assert.equal(fitCalls, 1)

    // SQL 查询严格限定 attach_id + user_id + session_id
    assert.deepEqual(lastParams, [attachId, ownerId, '10'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('createWebHistoryImageReplayPort 拒绝非法标识、跨 owner 路径与无效 sessionId', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-web-history-img-'))
  try {
    let fitCalls = 0
    const fit = async () => { fitCalls++; return null }
    const query = async () => ({
      rows: [{ attach_id: attachId, user_id: otherOwnerId, storage_key: `${otherOwnerId}/.chat_attachments/${attachId}`, ext: 'png', kind: 'image', size: png.byteLength }],
    })
    const port = createWebHistoryImageReplayPort({ query } as never, root, { fit })

    assert.equal(await port.readImage({ ownerId, sessionId: '10', attachId: 'bad' }), null)
    assert.equal(await port.readImage({ ownerId, sessionId: '0', attachId }), null)
    assert.equal(await port.readImage({ ownerId, sessionId: '10', attachId }), null)
    assert.equal(fitCalls, 0)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
