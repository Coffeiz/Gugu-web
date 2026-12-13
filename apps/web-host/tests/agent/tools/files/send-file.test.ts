import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createAgentToolRegistry } from '../../../../src/modules/agent/tools/registry.js'
import { createWebScheduledAttachmentResources } from '../../../../src/modules/scheduled-tasks/delivery/files.js'

test('send_item 实际 Host adapter 读取 owner 文件，阻断越界路径和失效 lease 暂存', { skip: process.platform !== 'linux' && 'Host 文件树使用 Linux 授权目录端口' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-agent-send-file-'))
  const ownerId = randomUUID(), identity = { ownerId, sessionId: '9', runId: 'send-file-run' }
  const relativePath = `${ownerId}/个人文件/report.txt`
  let leaseCurrent = false, staged = 0
  try {
    await mkdir(join(root, ownerId, '个人文件'), { recursive: true })
    await writeFile(join(root, relativePath), 'safe', 'utf8')
    const resources = createWebScheduledAttachmentResources(root,
      async () => { throw new Error('此用例不读取聊天附件') }, {
        open: async () => ({ status: 200, headers: { 'content-type': 'image/png' },
          body: (async function* () { yield new Uint8Array([1, 2, 3]) })(), async cancel() {} }),
        async stage(owner, input) {
          assert.equal(owner, ownerId)
          assert.equal(input.name, '图片')
          assert.equal(input.ext, 'png')
          assert.equal(Buffer.from(await readFile(input.path)).toString('hex'), '010203')
          staged++
          return { attach_id: `staged-${staged}`, name: input.name, ext: input.ext, mime: input.mime, size: 3, kind: 'image', duration: null, qq_face: null, img_width: 1, img_height: 1 }
        },
      }, { query: async () => ({ rows: [] }) } as never)
    const registry = createAgentToolRegistry({ core: {} as never, sendFile: resources.toolForRun(async () => leaseCurrent),
      authorize: async (current, name) => current.ownerId === ownerId && name === 'send_item' })
    const scope = { identity, roundId: 'round', signal: new AbortController().signal, resolution: null,
      execute: async () => { throw new Error('不允许执行宿主 Shell') } }

    const file = await registry.tools.dispatch({ id: 'file', name: 'send_item', input: { path: '/personal/report.txt' } }, scope)
    assert.equal(file.kind, 'completed')
    if (file.kind === 'completed') {
      assert.equal(file.successful, true, JSON.stringify(file))
      assert.deepEqual(file.artifact, { file_path: '/personal/report.txt', name: 'report', ext: 'txt', size_bytes: 4 })
    }

    const escaped = await registry.tools.dispatch({ id: 'unsafe', name: 'send_item', input: { path: '/personal/../outside.txt' } }, scope)
    assert.equal(escaped.kind, 'completed')
    if (escaped.kind === 'completed') {
      assert.equal(escaped.successful, false)
      assert.equal((escaped.value as { error?: unknown }).error, '文件不存在或不可访问')
    }

    const stale = await registry.tools.dispatch({ id: 'stale', name: 'send_item', input: { url: 'https://images.example/safe.png' } }, scope)
    assert.equal(stale.kind, 'completed')
    if (stale.kind === 'completed') assert.equal(stale.successful, false)
    assert.equal(staged, 0)

    leaseCurrent = true
    const current = await registry.tools.dispatch({ id: 'current', name: 'send_item', input: { url: 'https://images.example/safe.png' } }, scope)
    assert.equal(current.kind, 'completed', JSON.stringify({ current, staged }))
    if (current.kind === 'completed') {
      assert.equal(current.successful, true)
      assert.deepEqual(current.artifact, { attach_id: 'staged-1', name: '图片', ext: 'png', size_bytes: 3,
        kind: 'image', img_width: 1, img_height: 1 })
    }
    assert.equal(staged, 1)
  } finally { await rm(root, { recursive: true, force: true }) }
})
