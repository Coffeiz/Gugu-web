import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import test from 'node:test'
import path from 'node:path'
import { tmpdir } from 'node:os'
import type { Pool, PoolClient } from 'pg'
import { encode } from 'silk-wasm'
import { createPostgresAgentAttachmentUploadOperations, copyOldWebChatAttachmentFiles } from '../../../src/modules/agent/attachments/persistence.js'

function database(options: { used?: number; failInsert?: boolean } = {}) {
  const calls: Array<{ sql: string; values?: unknown[] }> = []
  const query = async (sql: string, values?: unknown[]) => {
    calls.push({ sql, values })
    if (sql.includes('COALESCE(SUM(size)')) return { rows: [{ used: options.used ?? 0 }], rowCount: 1 }
    if (sql.startsWith('INSERT INTO chat_attachments') && options.failInsert) throw new Error('synthetic insert failure')
    return { rows: [], rowCount: 1 }
  }
  const client = { query, release() {} }
  const pool = { query, async connect() { return client } } as unknown as Pick<Pool, 'query' | 'connect'>
  return { pool, calls }
}

test('草稿持久化以 owner 和受控 key 写入 Local 文件并在事务提交后返回 Python DTO', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gugu-attachment-stage-'))
  const source = path.join(root, 'source')
  const storage = path.join(root, 'storage')
  const body = Buffer.from('%PDF-synthetic-body')
  await writeFile(source, body, { mode: 0o600 })
  const db = database()
  try {
    const operations = createPostgresAgentAttachmentUploadOperations(db.pool, storage)
    const result = await operations.stage('11111111-1111-4111-8111-111111111111', {
      path: source, name: '参考资料', ext: 'PDF', mime: 'application/pdf', size: body.length, voice: false,
    })
    assert.deepEqual(result, { attach_id: result.attach_id, name: '参考资料', ext: 'pdf', size: body.length, kind: 'text', duration: null, img_width: null, img_height: null, qq_face: null })
    const insert = db.calls.find(call => call.sql.startsWith('INSERT INTO chat_attachments'))
    assert.ok(insert)
    assert.equal(insert.values?.[1], '11111111-1111-4111-8111-111111111111')
    assert.equal(insert.values?.[3], '参考资料')
    assert.equal(insert.values?.[4], 'pdf')
    assert.equal(insert.values?.[6], 'text')
    assert.ok(db.calls.some(call => call.sql === 'COMMIT'))
    assert.ok(db.calls.some(call => call.sql.includes('pg_advisory_xact_lock')))
    const storageKey = String(insert.values?.[2])
    assert.equal(await readFile(path.join(storage, ...storageKey.split('/'))).then(value => value.toString()), body.toString())
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('草稿记录提交失败时回滚数据库并删除刚写入的孤儿字节', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gugu-attachment-rollback-'))
  const source = path.join(root, 'source')
  const storage = path.join(root, 'storage')
  await writeFile(source, 'text-body', { mode: 0o600 })
  const db = database({ failInsert: true })
  try {
    const operations = createPostgresAgentAttachmentUploadOperations(db.pool, storage)
    await assert.rejects(operations.stage('11111111-1111-4111-8111-111111111111', {
      path: source, name: '草稿', ext: 'txt', mime: 'text/plain', size: 9, voice: false,
    }), /synthetic insert failure/)
    assert.ok(db.calls.some(call => call.sql === 'ROLLBACK'))
    const directory = path.join(storage, '11111111-1111-4111-8111-111111111111', '.chat_attachments')
    assert.deepEqual(await readdir(directory), [])
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('同一 owner 连续上传时复用已创建的私有暂存目录', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gugu-attachment-reuse-'))
  const source = path.join(root, 'source')
  const storage = path.join(root, 'storage')
  await writeFile(source, 'text-body', { mode: 0o600 })
  try {
    const operations = createPostgresAgentAttachmentUploadOperations(database().pool, storage)
    const owner = '11111111-1111-4111-8111-111111111111'
    await operations.stage(owner, { path: source, name: '第一份', ext: 'txt', mime: 'text/plain', size: 9, voice: false })
    await operations.stage(owner, { path: source, name: '第二份', ext: 'txt', mime: 'text/plain', size: 9, voice: false })
    const directory = path.join(storage, owner, '.chat_attachments')
    assert.equal((await readdir(directory)).length, 2)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('有效 SILK 语音按 Python 的 24kHz 单声道路径转换成 MP3 后暂存', async () => {
  const pcm = Buffer.alloc(4800 * 2)
  for (let frame = 0; frame < 4800; frame++) {
    pcm.writeInt16LE(Math.round(Math.sin((frame / 24000) * Math.PI * 2 * 440) * 8000), frame * 2)
  }
  const silk = (await encode(pcm, 24000)).data
  const root = await mkdtemp(path.join(tmpdir(), 'gugu-attachment-silk-'))
  const source = path.join(root, 'source.silk')
  const storage = path.join(root, 'storage')
  await writeFile(source, silk, { mode: 0o600 })
  const db = database()
  try {
    const operations = createPostgresAgentAttachmentUploadOperations(db.pool, storage)
    const result = await operations.stage('11111111-1111-4111-8111-111111111111', {
      path: source, name: '语音样例', ext: 'silk', mime: 'audio/silk', size: silk.length, voice: false,
    })
    assert.equal(result.ext, 'mp3')
    assert.ok(result.size > 0)
    const insert = db.calls.find(call => call.sql.startsWith('INSERT INTO chat_attachments'))
    assert.ok(insert)
    assert.equal(insert.values?.[4], 'mp3')
    assert.equal(insert.values?.[5], 'audio/mpeg')
    const staged = await readFile(path.join(storage, ...String(insert.values?.[2]).split('/')))
    assert.notDeepEqual(staged, silk)
    assert.ok(staged.length > 0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('无法解码的 SILK 仍按 Python 缺少解码结果时保留原附件', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gugu-attachment-invalid-silk-'))
  const source = path.join(root, 'source.silk')
  const storage = path.join(root, 'storage')
  const body = Buffer.from('#!SILK_V3-invalid')
  await writeFile(source, body, { mode: 0o600 })
  const db = database()
  try {
    const operations = createPostgresAgentAttachmentUploadOperations(db.pool, storage)
    const result = await operations.stage('11111111-1111-4111-8111-111111111111', {
      path: source, name: '损坏语音', ext: 'silk', mime: 'audio/silk', size: body.length, voice: false,
    })
    assert.equal(result.ext, 'silk')
    const insert = db.calls.find(call => call.sql.startsWith('INSERT INTO chat_attachments'))
    assert.ok(insert)
    assert.equal(await readFile(path.join(storage, ...String(insert.values?.[2]).split('/'))).then(value => value.toString()), body.toString())
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('Web 聊天录音把所属用户的转写结果和草稿一起保存', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gugu-attachment-voice-'))
  const source = path.join(root, 'source.wav')
  const storage = path.join(root, 'storage')
  const body = Buffer.from('524946462800000057415645666d74201000000001000100803e0000007d000002001000646174610400000000000000', 'hex')
  await writeFile(source, body, { mode: 0o600 })
  const db = database()
  const owner = '11111111-1111-4111-8111-111111111111'
  try {
    const operations = createPostgresAgentAttachmentUploadOperations(db.pool, storage, async (userId, input) => {
      assert.equal(userId, owner)
      assert.deepEqual(input.bytes, body)
      assert.equal(db.calls.length, 0)
      return '测试语音转写'
    })
    const result = await operations.stage(owner, {
      path: source, name: '测试录音', ext: 'wav', mime: 'audio/wav', size: body.length, voice: true,
    })
    assert.equal(result.transcript, '测试语音转写')
    const insert = db.calls.find(call => call.sql.startsWith('INSERT INTO chat_attachments'))
    assert.deepEqual(JSON.parse(String(insert?.values?.at(-1))), { transcript: result.transcript })
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('保留旧附件字节并幂等建立新路径', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gugu-attachment-cleanup-'))
  const owner = '11111111-1111-4111-8111-111111111111'
  const old = path.join(root, owner, '.chat_staging')
  const preserved = [path.join(root, owner, '.chat_attachments'), path.join(root, owner, 'personal'),
    path.join(root, 'other', '.chat_staging')]
  try {
    for (const directory of [old, ...preserved]) {
      await mkdir(directory, { recursive: true })
      await writeFile(path.join(directory, 'sample'), '合成文件')
    }
    await writeFile(path.join(old, 'previous.png'), '旧附件')
    await (await import('node:fs/promises')).unlink(path.join(old, 'sample'))
    await copyOldWebChatAttachmentFiles(root)
    await copyOldWebChatAttachmentFiles(root)
    assert.equal(await readFile(path.join(preserved[0]!, 'previous.png'), 'utf8'), '旧附件')
    assert.equal(await readFile(path.join(old, 'previous.png'), 'utf8'), '旧附件')
    for (const directory of preserved) assert.equal(await readFile(path.join(directory, 'sample'), 'utf8'), '合成文件')
  } finally { await rm(root, { recursive: true, force: true }) }
})
