import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepare, renderNotes } from './changesets.ts'
import { checkRelease } from './version.ts'
import { archive, releaseNotes } from './changelog.ts'
import { exitPre } from '@changesets/pre'

const summary = '- Fixes | Fix login. | 修复登录。'
const date = '2026-12-14'

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'gugu-changesets-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const read = (file: string) => readFileSync(join(root, file), 'utf8')
  const write = (file: string, body: string) => writeFileSync(join(root, file), body)
  const change = (id: string, releases: string, body = summary) =>
    write('.changeset/' + id + '.md', '---\n' + releases + '\n---\n\n' + body + '\n')
  mkdirSync(join(root, '.changeset'))
  cpSync(new URL('../../.changeset/config.json', import.meta.url), join(root, '.changeset/config.json'))
  write('pnpm-workspace.yaml', 'packages: ["apps/*"]\n')
  write('CHANGELOG.md', '# Changelog\n\n## [Unreleased]\n')
  const manifest = (dir: string, name: string) => {
    mkdirSync(join(root, dir), { recursive: true })
    write(dir + '/package.json', JSON.stringify({ name, private: true, version: '2.0.0-beta.1', releaseTarget: 'both' }))
  }
  manifest('.', 'test-workspace')
  manifest('apps/desktop', '@gugu/desktop')
  manifest('apps/web-host', '@gugu/web-host')
  manifest('apps/ui', '@gugu/ui')
  write('.changeset/pre.json', '{"mode":"pre","tag":"beta"}')
  return { root, change, read, write }
}

test('拒绝缺译、空分类、占位和不对应的平台标记', () => {
  for (const body of ['', '- Fixes | Login', '- Fixes | None | 暂无', '- Fixes | [Desktop] Login | 登录', '- Other | Login | 登录']) {
    assert.throws(() => renderNotes([{ id: 'sample', summary: body }]))
  }
})

test('fixed 组统一预发布和正式版，根包、发布目标和归档一致', async t => {
  const { root, change, read, write } = workspace(t)
  const legacy = '## [1.7.12] - 2026-12-14\n\n旧版修复\n\n## [1.7.10] - 2026-11-11\n\n旧版记录\n'
  write('CHANGELOG.md', read('CHANGELOG.md') + '\n' + legacy)
  change('login', '"@gugu/desktop": patch')
  const preview = await prepare(root, 'desktop', false, date)
  assert.match(preview, /2\.0\.0-beta\.2/)
  assert.ok(read('.changeset/login.md'))
  assert.equal(await prepare(root, 'desktop', true, date), preview)
  assert.equal(checkRelease(root, 'v2.0.0-beta.2').publishWeb, false)
  assert.throws(() => checkRelease(root, 'v2.0.0'), /标签/)
  assert.ok(read('.changeset/pre/login.md'))
  assert.equal(await prepare(root), '')
  await exitPre(root)
  await prepare(root, 'both', true, date)
  assert.equal(checkRelease(root, 'v2.0.0').publishWeb, true)
  assert.equal(existsSync(join(root, '.changeset/pre/login.md')), false)
  const text = read('CHANGELOG.md')
  assert.ok(text.endsWith(legacy))
  const body = releaseNotes(text, '2.0.0')
  assert.equal(body, releaseNotes(text, '2.0.0-beta.2'))
  assert.throws(() => archive(text, '2.0.0', date, body))
  assert.throws(() => releaseNotes(text, '2.0.1'))
  await assert.rejects(prepare(root, 'both', true), /没有待/)
})

test('非法发布目标、非产品包和版本漂移不写入', async t => {
  const { root, change, read, write } = workspace(t)
  change('login', '"@gugu/desktop": patch')
  await assert.rejects(prepare(root, 'bad', true), /发布目标/)
  change('other', 'unknown: patch')
  await assert.rejects(prepare(root, 'desktop', true), /发布应用/)
  assert.equal(checkRelease(root).version, '2.0.0-beta.1')
  write('apps/desktop/package.json', read('apps/desktop/package.json').replace('2.0.0-beta.1', '1.0.0'))
  assert.throws(() => checkRelease(root), /不一致/)
})
