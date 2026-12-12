import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, open, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createToolRegistry } from '@gugu/core/tools'
import { createToolResultCheckpoint, createViewMediaTool as createCoreViewMediaTool, stableJson, type ContextReferenceCodec } from '@gugu/core/agent'
import { renderOpenaiHistory } from '../../../../../../packages/core/src/agent/providers/openai/history.js'
import { projectAnthropicHistory } from '../../../../../../packages/core/src/agent/providers/anthropic/history.js'
import { adapterFor } from '../../../../../../packages/core/src/agent/providers/registry.js'
import { createViewMediaTool, withViewMediaReferences } from '../../../../src/modules/agent/tools/files/media.js'

const identity = { ownerId: 'synthetic-owner', sessionId: '1', runId: 'synthetic-run' }
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvt0AAAAASUVORK5CYII=', 'base64')
// 两帧依次为红色、蓝色，检查原始动画字节完整通过工具链路。
const gif = Buffer.from('R0lGODlhAgACAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAMgAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBMgABACwAAAAAAgACAIEAAP8AAAAAAAAAAAAIBgABCAQQEAA7', 'base64')
const scope = { identity, roundId: '1', signal: new AbortController().signal, resolution: null,
  async execute(): Promise<never> { throw new Error('查看图片不执行命令') } }
const base: ContextReferenceCodec = { async hydrate(entry) { return entry.message }, async dehydrate(entry) { return entry.message } }

for (const [extension, mime, bytes, size] of [['png', 'image/png', png, 1], ['gif', 'image/gif', gif, 2]] as const) {
  test(`view_media 将原始 ${extension} 送给 Provider，检查点只保存 Run 引用`, async () => {
    const tool = createViewMediaTool({
      authorize: async () => true, supportsImage: async () => true, mount: async () => null,
      async open() { return { status: 200, headers: {}, body: (async function* () { yield bytes })(), cancel() {} } },
    })
    const registry = createToolRegistry({ tools: [tool], authorize: async () => true })
    const call = { id: 'image', name: 'view_media', input: { url: `https://example.test/image.${extension}` } }
    const result = await registry.tools.dispatch(call, scope)
    assert.equal(result.kind, 'completed')
    if (result.kind !== 'completed') return
    assert.deepEqual(result.value, { mime, width: size, height: size })
    const codec = withViewMediaReferences(base)
    const checkpoint = createToolResultCheckpoint(codec, { digest: value => createHash('sha256').update(stableJson(value)).digest('hex') })
    const coordinate = { identity, round: 1, call }
    const stored = await checkpoint.checkpointToolResult(coordinate, result)
    assert.doesNotMatch(stableJson(stored), /image_url|example\.test/u)
    assert.ok(!stableJson(stored).includes(bytes.toString('base64')))
    const restored = await checkpoint.restoreToolResult(coordinate, stored)
    assert.equal(restored.kind, 'completed')
    if (restored.kind !== 'completed') return
    const body = renderOpenaiHistory([{ role: 'user', content: [{
      type: 'tool_result', tool_call_id: call.id, content: restored.modelValue as import('@gugu/core/agent').Json,
    }] }])
    assert.ok(stableJson(body).includes(`data:${mime};base64,${bytes.toString('base64')}`))
    const entry = { message: { role: 'user', content: result.modelValue }, source: 'tool_round' } as Parameters<ContextReferenceCodec['hydrate']>[0]
    const hydrated = await codec.hydrate(entry, identity)
    const reordered = JSON.parse(stableJson(hydrated)) as typeof hydrated
    const dehydrated = await codec.dehydrate({ ...entry, message: reordered }, identity)
    assert.match(stableJson(dehydrated), /view-media-ref/u)
    assert.ok(!stableJson(dehydrated).includes(bytes.toString('base64')))
    const foreignIdentity = { ...identity, runId: 'another-run' }
    const foreign = await codec.hydrate(entry, foreignIdentity)
    assert.match(stableJson(foreign), /媒体已过期/u)
  })
}

test('跨 Run 只恢复同一会话中仍获授权且字节一致的图片附件', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-view-media-replay-'))
  try {
    const path = join(root, 'image.png')
    await writeFile(path, png)
    const attachId = 'a'.repeat(32)
    const tool = createCoreViewMediaTool({
      authorize: async () => true, supportsImage: async () => true, openPath: async () => null,
      open: async () => { throw new Error('附件回放不可请求网络') },
      openAttachment: async () => ({ handle: await open(path, 'r'), name: 'image.png', size: png.length }),
    })
    const registry = createToolRegistry({ tools: [tool], authorize: async () => true })
    const result = await registry.tools.dispatch({ id: 'image', name: 'view_media', input: { attach_id: attachId } }, scope)
    assert.equal(result.kind, 'completed')
    if (result.kind !== 'completed') return
    const entry = { message: { role: 'user', content: result.modelValue }, source: 'tool_round' } as Parameters<ContextReferenceCodec['hydrate']>[0]
    const next = { ...identity, runId: 'synthetic-next' }
    let permitted = true, reads = 0, checks = 0
    const readImage: NonNullable<Parameters<typeof withViewMediaReferences>[1]> = async (current, id) => {
      checks++
      assert.equal(current.ownerId, identity.ownerId)
      assert.equal(current.sessionId, identity.sessionId)
      assert.equal(id, attachId)
      if (!permitted) return null
      reads++
      return { bytes: await readFile(path), mime: 'image/png' }
    }
    const codec = withViewMediaReferences(base, readImage)
    const original = await codec.hydrate(entry, identity)
    const before = await withViewMediaReferences(base).hydrate(entry, next)
    assert.notDeepEqual(before, original)
    const config = { provider: 'minimax', model: 'MiniMax-M4', api_format: 'anthropic', image: true } as const
    const prefix = (message: typeof original) => JSON.stringify(projectAnthropicHistory([message], config, adapterFor(config)))
    const baseline = await Promise.all(Array.from({ length: 8 }, () =>
      withViewMediaReferences(base, readImage).hydrate(entry, next)))
    assert.equal(reads, 8)
    const deduped = await Promise.all(Array.from({ length: 4 }, () => codec.hydrate(entry, next)))
    for (let round = 0; round < 4; round++) deduped.push(await codec.hydrate(entry, next))
    assert.equal(reads, 9)
    assert.equal(prefix(deduped[0]!), prefix(original))
    assert.deepEqual(deduped.map(prefix), baseline.map(prefix))
    assert.ok(prefix(original).includes(png.toString('base64')))
    const cancelled = AbortSignal.abort()
    await assert.rejects(codec.hydrate(entry, next, cancelled), { name: 'AbortError' })
    for (const other of [{ ...next, ownerId: 'other' }, { ...next, sessionId: '2' }])
      assert.match(stableJson(await codec.hydrate(entry, other)), /媒体已过期/u)
    assert.equal(checks, 9)
    await writeFile(path, gif)
    const changedRun = { ...next, runId: 'changed-file' }
    assert.match(stableJson(await codec.hydrate(entry, changedRun)), /媒体已过期/u)
    assert.equal(reads, 10)
    permitted = false
    const revokedRun = { ...next, runId: 'revoked' }
    assert.match(stableJson(await codec.hydrate(entry, revokedRun)), /媒体已过期/u)
    assert.equal(checks, 11)
    assert.equal(reads, 10)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('view_media 从已固定的会话挂载读取，拒绝符号链接及范围外路径', { skip: process.platform !== 'linux' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-view-media-'))
  try {
    await writeFile(join(root, 'image.gif'), gif)
    await symlink(join(root, 'image.gif'), join(root, 'link.png'))
    const registry = createToolRegistry({ authorize: async () => true, tools: [createViewMediaTool({
      authorize: async () => true, supportsImage: async () => true,
      async mount() {
        const anchor = await open(root, 'r')
        return { sandboxCwd: '/workspace', sandboxMounts: [
          { target: '/workspace', source: root, descriptor: anchor.fd, readonly: true },
        ], close: () => anchor.close() }
      },
      async open() { throw new Error('路径查看不请求网络') },
    })] })
    const call = (path: string) => registry.tools.dispatch({ id: 'image', name: 'view_media', input: { path } }, scope)
    const relative = await call('image.gif')
    assert.equal(relative.kind === 'completed' && relative.successful, true)
    if (relative.kind === 'completed') assert.deepEqual(relative.value, {
      mime: 'image/gif', width: 2, height: 2, previewPath: '/workspace/image.gif',
    })
    const valid = await call('/workspace/image.gif')
    assert.equal(valid.kind === 'completed' && valid.successful, true)
    if (valid.kind === 'completed') {
      assert.deepEqual(valid.value, { mime: 'image/gif', width: 2, height: 2 })
      const entry = { message: { role: 'user', content: valid.modelValue }, source: 'tool_round' } as Parameters<ContextReferenceCodec['hydrate']>[0]
      const restored = await withViewMediaReferences(base).hydrate(entry, identity)
      assert.ok(stableJson(restored).includes(gif.toString('base64')))
    }
    for (const path of ['/workspace/link.png', '/workspace/../image.png', '/unmounted/image.png']) {
      const rejected = await call(path)
      assert.equal(rejected.kind === 'completed' && !rejected.successful, true)
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('view_media 对无视觉模型、混用输入和重定向分别拒绝', async () => {
  let supports = false
  let requests = 0
  const registry = createToolRegistry({ authorize: async () => true, tools: [createViewMediaTool({
    authorize: async () => true, supportsImage: async () => supports, mount: async () => null,
    async open() {
      requests++
      return { status: 302, headers: { location: 'https://example.test/next' }, body: (async function* () { yield png })(), cancel() {} }
    },
  })] })
  const call = { id: 'image', name: 'view_media', input: { url: 'https://example.test/image.png' } }
  const unsupported = await registry.tools.dispatch(call, scope)
  assert.match(stableJson(unsupported), /当前模型不支持图片输入/u)
  supports = true
  const invalid = await registry.tools.dispatch({ ...call, input: { ...call.input, path: '/workspace/image.png' } }, scope)
  assert.equal(invalid.kind === 'completed' && !invalid.successful, true)
  assert.equal(requests, 0)
  const redirected = await registry.tools.dispatch(call, scope)
  assert.equal(redirected.kind === 'completed' && !redirected.successful, true)
  assert.equal(requests, 1)
})

test('view_media 已授权 owner 可凭精确 ID 跨会话查看附件，其他 owner 无法打开', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-view-history-'))
  const attachId = 'a'.repeat(16)
  const path = join(root, 'image.png')
  try {
    await writeFile(path, png)
    let opened = 0
    const registry = createToolRegistry({ authorize: async () => true, tools: [createViewMediaTool({
      authorize: async () => true, supportsImage: async () => true, mount: async () => null,
      async open() { throw new Error('历史附件不请求网络') },
      attachments: {
        pool: { async query(_sql: string, [owner, session, ids]: [string, number | null, string[]]) {
          return { rows: owner === identity.ownerId && session === null && ids.includes(attachId)
            ? [{ attach_id: attachId, kind: 'image', size: png.length }] : [] }
        } } as never,
        async download() { opened++; return { handle: await open(path, 'r') } },
      },
    })] })
    const call = { id: 'history-image', name: 'view_media', input: { attach_id: attachId } }
    const valid = await registry.tools.dispatch(call, { ...scope, identity: { ...identity, sessionId: '2' } })
    assert.equal(valid.kind === 'completed' && valid.successful, true)
    const denied = await registry.tools.dispatch(call, { ...scope, identity: { ...identity, ownerId: 'other-owner' } })
    assert.equal(denied.kind === 'completed' && !denied.successful, true)
    assert.equal(opened, 1)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('view_media 对非 200 图片直链给出明确状态并把内部失败交给宿主诊断', async () => {
  const reported: unknown[] = []
  const tool = createViewMediaTool({
    authorize: async () => true, supportsImage: async () => true, mount: async () => null,
    async open() { return { status: 400, headers: {}, body: (async function* () { yield Buffer.from('<html/>') })(), cancel() {} } },
    report(error) { reported.push(error) },
  })
  const registry = createToolRegistry({ tools: [tool], authorize: async () => true })
  const result = await registry.tools.dispatch({ id: 'image', name: 'view_media', input: { url: 'https://example.test/denied.jpg' } }, scope)
  assert.equal(result.kind, 'completed')
  if (result.kind !== 'completed') return
  assert.equal(result.successful, false)
  assert.match(stableJson(result.value), /HTTP 400/u)
  assert.equal(reported.length, 1)
})

test('音频以原生块返回，或交给语音模型转写', async () => {
  const wav = Buffer.from('RIFF0000WAVE')
  let native = true
  let transcriptions = 0
  const tool = createViewMediaTool({
    authorize: async () => true, supportsImage: async () => false, mount: async () => null,
    model: async () => native ? { model: 'test-audio', api_format: 'openai', audio: true,
      capability_overrides: { audio: true } } : null,
    async transcribe(_identity, input) {
      assert.equal(input.mime, 'audio/wav')
      assert.deepEqual(input.bytes, wav)
      transcriptions++
      return '示例转写'
    },
    async open() { return { status: 200, headers: {}, body: (async function* () { yield wav })(), cancel() {} } },
  })
  const registry = createToolRegistry({ tools: [tool], authorize: async () => true })
  const call = { id: 'audio', name: 'view_media', input: { url: 'https://example.test/media' } }
  const result = await registry.tools.dispatch(call, scope)
  assert.equal(result.kind, 'completed')
  if (result.kind !== 'completed') return
  assert.equal(result.successful, true)
  assert.equal(transcriptions, 0)
  assert.ok(!stableJson(result).includes(wav.toString('base64')))
  const entry = { message: { role: 'user', content: result.modelValue }, source: 'tool_round' } as Parameters<ContextReferenceCodec['hydrate']>[0]
  const restored = await withViewMediaReferences(base).hydrate(entry, identity)
  const request = renderOpenaiHistory([{ role: 'user', content: [{
    type: 'tool_result', tool_call_id: call.id, content: restored.content,
  }] }])
  assert.ok(stableJson(request).includes(`data:audio/wav;base64,${wav.toString('base64')}`))
  native = false
  const transcript = await registry.tools.dispatch(call, scope)
  assert.match(stableJson(transcript), /示例转写/u)
  assert.equal(transcriptions, 1)
})

test('视频用 Provider 媒体规则生成原生内容，纯文本模型明确拒绝', async () => {
  const bytes = Buffer.from('0000ftyp0000')
  let enabled = true
  const tool = createViewMediaTool({
    authorize: async () => true, supportsImage: async () => false, mount: async () => null,
    model: async () => ({ model: 'test-video', api_format: 'openai', video: enabled, capability_overrides: { video: true } }),
    video: async (_config, run) => run({
      transport: { async request() { throw new Error('内联视频无需上传') } },
      digest: () => 'video',
      async probeVideo() { return { duration: 1 } },
    }),
    async open() { return { status: 200, headers: {}, body: (async function* () { yield bytes })(), cancel() {} } },
  })
  const registry = createToolRegistry({ tools: [tool], authorize: async () => true })
  const call = { id: 'video', name: 'view_media', input: { url: 'https://example.test/test.mp4' } }
  const result = await registry.tools.dispatch(call, scope)
  assert.equal(result.kind, 'completed')
  if (result.kind !== 'completed') return
  assert.equal(result.successful, true)
  const entry = { message: { role: 'user', content: result.modelValue }, source: 'tool_round' } as Parameters<ContextReferenceCodec['hydrate']>[0]
  const restored = await withViewMediaReferences(base).hydrate(entry, identity)
  const request = renderOpenaiHistory([{ role: 'user', content: [{
    type: 'tool_result', tool_call_id: call.id, content: restored.content,
  }] }])
  assert.ok(stableJson(request).includes(`data:video/mp4;base64,${bytes.toString('base64')}`))
  assert.ok(!stableJson(result).includes(bytes.toString('base64')))
  enabled = false
  const rejected = await registry.tools.dispatch(call, scope)
  assert.match(stableJson(rejected), /未开启受支持的视频输入/u)
})

test('云 MiniMax 本地视频超过工具内联读取上限仍使用流与文件引用', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-view-media-stream-'))
  const path = join(directory, 'fixture.mp4')
  const setup = await open(path, 'w')
  const size = 100 * 1024 * 1024
  await setup.truncate(size)
  await setup.close()
  let streamed = false
  try {
    const tool = createCoreViewMediaTool({
      streamMiniMaxVideo: true,
      model: async () => ({ model: 'MiniMax-M3.1-Flash', provider: 'minimax', api_format: 'anthropic', video: true }),
      authorize: async () => true, supportsImage: async () => false,
      async openPath() { return { handle: await open(path, 'r'), size, name: 'fixture.mp4' } },
      async open() { throw new Error('测试不访问网络') },
      async video(_config, run) {
        return run({
          transport: { async request() { throw new Error('测试不访问网络') } },
          digest: () => 'fixture',
          probeVideo: async () => ({ duration: 1 }),
          async uploadVideo(source) {
            assert.equal(source.size, size)
            assert.equal(source.bytes, undefined)
            assert.ok(source.stream)
            streamed = true
            return 'fixture-file'
          },
        })
      },
    })
    const registry = createToolRegistry({ authorize: async () => true, tools: [tool] })
    const result = await registry.tools.dispatch({ id: 'large-video', name: 'view_media', input: { path: 'fixture.mp4' } }, scope)
    assert.equal(result.kind === 'completed' && result.successful, true)
    assert.equal(streamed, true)
    if (result.kind === 'completed') {
      const entry = { message: { role: 'user', content: result.modelValue } } as Parameters<ContextReferenceCodec['hydrate']>[0]
      assert.match(stableJson(await withViewMediaReferences(base).hydrate(entry, identity)), /mm_file:\/\/fixture-file/)
    }
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('群聊可查看本会话附件和公网图片，拒绝宿主路径、越界附件及音频', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-group-view-media-'))
  const ownId = 'a'.repeat(32)
  let allowed = true, attached = 0, requested = 0
  const tool = createCoreViewMediaTool({
    groupImagesOnly: true, authorize: async () => allowed, supportsImage: async () => true,
    async openPath() { assert.fail('群聊不能访问宿主路径') },
    async openAttachment(candidate, id) {
      if (candidate.sessionId !== identity.sessionId || id !== ownId) return null
      attached++
      return { handle: await open(join(root, 'image.png'), 'r'), name: 'image.png', size: png.length }
    },
    async open(url) {
      requested++
      const bytes = url.endsWith('.mp3') ? Buffer.from('ID3synthetic') : png
      return { status: 200, headers: {}, body: (async function* () { yield bytes })(), cancel() {} }
    },
    async transcribe() { assert.fail('群聊图片工具不能转写音频') },
  })
  const registry = createToolRegistry({ tools: [tool], authorize: async () => true })
  const dispatch = (input: Parameters<typeof registry.tools.dispatch>[0]['input'], sessionId = identity.sessionId) =>
    registry.tools.dispatch({ id: 'image', name: 'view_media', input }, { ...scope, identity: { ...identity, sessionId } })
  try {
    await writeFile(join(root, 'image.png'), png)
    for (const input of [{ attach_id: ownId }, { url: 'https://example.test/image' }]) {
      const result = await dispatch(input)
      assert.equal(result.kind === 'completed' && result.successful, true)
    }
    const foreign = await dispatch({ attach_id: ownId }, '2')
    assert.equal(foreign.kind === 'completed' && foreign.successful, false)
    for (const input of [{ path: '/personal/image.png' }, { attach_id: 'b'.repeat(32) },
      { url: 'https://example.test/sample.mp3' }, { url: 'file:///personal/image.png' }]) {
      const result = await dispatch(input)
      assert.equal(result.kind === 'completed' && result.successful, false)
    }
    allowed = false
    const revoked = await dispatch({ url: 'https://example.test/image' })
    assert.equal(revoked.kind === 'completed' && revoked.successful, false)
    assert.equal(attached, 1)
    assert.equal(requested, 2)
  } finally { await rm(root, { recursive: true, force: true }) }
})
