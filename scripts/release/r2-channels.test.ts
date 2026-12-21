import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { archiveKeys, planRetention } from './r2-channels.ts'

test('按版本号独立保留正式版和预发布版，补发旧版本不挤掉新版本', () => {
  const keys = ['1.0.1', '1.0.2', '1.0.3', '1.0.4', '1.0.5', '1.0.10',
    '2.0.0-beta.2', '2.0.0-beta.10', '2.0.0-rc.1', '2.0.0-rc.2', '3.0.0-alpha.1']
    .map(version => `releases/v${version}/manifest.json`)
  keys.push('releases/v9.0.0/file.tar', 'other/v9.0.0/manifest.json', keys[0]!)
  const { indexes, expired } = planRetention(keys, 'v1.0.1')
  assert.deepEqual(indexes, [
    { schema: 1, channel: 'stable', versions: ['1.0.10', '1.0.5', '1.0.4', '1.0.3', '1.0.2'] },
    { schema: 1, channel: 'beta', versions: ['2.0.0-rc.2', '2.0.0-rc.1', '2.0.0-beta.10'] },
  ])
  assert.deepEqual(expired, ['1.0.1', '2.0.0-beta.2'])
  assert.throws(() => planRetention(keys, 'v9.0.0'))
  assert.deepEqual(planRetention(keys.slice(0, 5), 'v1.0.1').expired, [])
})

test('仅删除对应版本的合法附件，最后删除清单', () => {
  const tar = 'gugu-web-v1.0.1.tar'
  const files = [tar, tar + '.sigstore.json'].map(name => ({ name, size: 10, sha256: 'a'.repeat(64) }))
  const manifest = { schema: 1, version: '1.0.1', channel: 'stable', files }
  assert.deepEqual(archiveKeys('1.0.1', manifest),
    [tar, tar + '.sigstore.json', 'manifest.json'].map(name => 'releases/v1.0.1/' + name))
  assert.throws(() => archiveKeys('1.0.10', manifest))
  files.push({ ...files[0]!, name: '../v1.0.10/manifest.json' })
  assert.throws(() => archiveKeys('1.0.1', manifest))
})

test('新发版只保存双架构索引摘要，不接受镜像归档或缺失的摘要', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'release-platforms-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  for (const dir of ['.', 'apps/desktop', 'apps/web-host', 'apps/ui']) {
    mkdirSync(join(cwd, dir), { recursive: true })
    writeFileSync(join(cwd, dir, 'package.json'), JSON.stringify({ version: '2.0.0', releaseTarget: 'web-host' }))
  }
  writeFileSync(join(cwd, 'metadata.json'), JSON.stringify({ publishedAt: '2026-01-01T00:00:00Z', body: '测试' }))
  const publish = (directory: string, names: string[], digest = 'sha256:' + 'a'.repeat(64)) => {
    mkdirSync(join(cwd, directory))
    for (const name of names) writeFileSync(join(cwd, directory, name), '测试')
    return spawnSync(process.execPath, [join(import.meta.dirname, 'r2-manifest.ts'), 'v2.0.0', directory,
      'manifest.json', 'metadata.json'], { cwd, encoding: 'utf8', env: { ...process.env, IMAGE_DIGEST: digest } })
  }
  const pair = (tar: string) => [tar, tar + '.sigstore.json']
  const files = [...pair('gugu-web-v2.0.0-linux-amd64.tar'), ...pair('gugu-web-v2.0.0-linux-arm64.tar')]
  assert.equal(publish('legacy', pair('gugu-web-v2.0.0.tar')).status, 1)
  assert.equal(publish('both', files).status, 1)
  assert.equal(publish('missing', [], '').status, 1)
  const result = publish('index', [])
  assert.equal(result.status, 0, result.stderr)
  const manifest = JSON.parse(readFileSync(join(cwd, 'manifest.json'), 'utf8'))
  assert.deepEqual(manifest.image.platforms, ['linux/amd64', 'linux/arm64'])
  assert.deepEqual(archiveKeys('2.0.0', manifest), ['releases/v2.0.0/manifest.json'])
  assert.throws(() => archiveKeys('2.0.0', { ...manifest, image: { ...manifest.image, ghcr: 'example.org/untrusted' } }))
})
