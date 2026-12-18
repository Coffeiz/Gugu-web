import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareVersions, feedUrl, parseDeltaState, parseManifest, releaseChannel, updatePercent } from '../src/index.ts'

test('正式版高于同版本候选版，序号按数值比较', () => {
  const versions = ['2.0.0-beta.2', '2.0.0-beta.10', '2.0.0-rc.1', '2.0.0', '2.1.0-beta.0']
  assert.deepEqual([...versions].reverse().sort(compareVersions), versions)
  assert.equal(releaseChannel('2.0.0-rc.1'), 'beta')
  assert.throws(() => releaseChannel('2.0.0-beta.01'))
})

test('更新根地址保留子目录并限制协议、凭据和平台', () => {
  assert.equal(feedUrl('https://example.org/app/', 'darwin-arm64'), 'https://example.org/app/stable/darwin-arm64/')
  assert.throws(() => feedUrl('http://example.org', 'win32-x64'))
  assert.throws(() => feedUrl('https://user@example.org', 'win32-x64'))
  assert.throws(() => feedUrl('https://example.org', '../test'))
})

test('归档清单必须包含同版本镜像和签名，拒绝重复与跨渠道制品', () => {
  const files = ['gugu-web-v2.0.0.tar', 'gugu-web-v2.0.0.tar.sigstore.json'].map(name => ({ name, size: 10, sha256: 'a'.repeat(64) }))
  const manifest = { schema: 1, version: '2.0.0', channel: 'stable', files }
  assert.deepEqual(parseManifest(manifest), manifest)
  assert.throws(() => parseManifest({ ...manifest, files: files.slice(1) }))
  assert.throws(() => parseManifest({ ...manifest, files: files.concat(files) }))
  assert.throws(() => parseManifest({ ...manifest, version: '2.0.1' }))
  assert.throws(() => parseManifest({ ...manifest, channel: 'beta' }))
})

test('管理端只接收有效的任务状态和字段', () => {
  const state = { id: 'b'.repeat(64), size: 100, bytes: 20, phase: 'ready' }
  assert.deepEqual(parseDeltaState({ ...state, extra: true }), state)
  assert.throws(() => parseDeltaState({ ...state, size: 0 }))
  assert.throws(() => parseDeltaState({ ...state, phase: 'other' }))
  assert.deepEqual([-1, 2.7, 104].map(updatePercent), [0, 3, 100])
})

test('双架构归档必须成对提供签名，不能混用旧归档', () => {
  const files = ['amd64', 'arm64'].flatMap(arch => {
    const name = 'gugu-web-v2.0.0-linux-' + arch + '.tar'
    return [name, name + '.sigstore.json'].map(name => ({ name, size: 10, sha256: 'a'.repeat(64) }))
  })
  const manifest = { schema: 1, version: '2.0.0', channel: 'stable', files }
  assert.deepEqual(parseManifest(manifest), manifest)
  for (const missing of files) assert.throws(() => parseManifest({ ...manifest, files: files.filter(file => file !== missing) }))
  assert.throws(() => parseManifest({ ...manifest, files: [...files, { ...files[0], name: 'gugu-web-v2.0.0.tar' }] }))
})
