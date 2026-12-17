import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { checkRelease } from './version.ts'

const { version } = checkRelease('.')
const exe = `gugu-desktop-${version}-win-x64.exe`
const dmg = `gugu-desktop-${version}-mac-arm64.dmg`
const zip = `gugu-desktop-${version}-mac-arm64.zip`

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'gugu-assets-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const input = join(root, 'input')
  const output = join(root, 'output')
  mkdirSync(input)
  mkdirSync(output)
  function archive(platform: string, files: string[]) {
    const source = join(root, platform)
    mkdirSync(source)
    for (const file of files) writeFileSync(join(source, file), platform)
    mkdirSync(join(source, 'unpacked'))
    writeFileSync(join(source, 'unpacked', 'gugu-desktop-debug.exe'), '排除')
    const path = join(input, 'desktop-electron-' + platform + '.tar')
    execFileSync('tar', ['-cf', path, '-C', source, '.'])
    return { path, source }
  }
  const run = () => spawnSync(process.execPath, ['scripts/release/desktop-assets.ts', input, output], { encoding: 'utf8' })
  return { archive, run, output }
}

test('按当前产品版本收集两端的顶层安装包及可选 blockmap，排除解包目录和调试文件', t => {
  const { archive, run, output } = fixture(t)
  archive('Windows-X64', [exe, 'builder-debug.yml'])
  archive('macOS-ARM64', [dmg, zip, dmg + '.blockmap', zip + '.blockmap'])
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(readdirSync(output).sort(), [exe, dmg, zip, dmg + '.blockmap', zip + '.blockmap'].sort())
  assert.equal(readFileSync(join(output, exe), 'utf8'), 'Windows-X64')
})

for (const [label, platform, files] of [
  ['缺少 macOS 归档', '', []],
  ['两份 Windows 归档', 'Windows-ARM64', [exe]],
  ['macOS 归档混入 Windows 安装包', 'macOS-ARM64', [dmg, zip, exe]],
  ['混入其他版本安装包', 'macOS-ARM64', [dmg, zip, dmg.replace(version, version + '.1')]],
  ['安装包架构不符', 'macOS-ARM64', [dmg.replace('arm64', 'x64'), zip]],
  ['缺少 macOS 压缩包', 'macOS-ARM64', [dmg]],
] as const) {
  test(label + '时拒绝发布且不留下部分制品', t => {
    const { archive, run, output } = fixture(t)
    archive('Windows-X64', [exe])
    if (platform) archive(platform, [...files])
    assert.notEqual(run().status, 0)
    assert.deepEqual(readdirSync(output), [])
  })
}

test('目标目录已有同名制品时禁止覆盖', t => {
  const { archive, run, output } = fixture(t)
  archive('Windows-X64', [exe])
  archive('macOS-ARM64', [dmg, zip])
  writeFileSync(join(output, zip), '已有制品')
  assert.notEqual(run().status, 0)
  assert.deepEqual(readdirSync(output), [zip])
  assert.equal(readFileSync(join(output, zip), 'utf8'), '已有制品')
})

test('同一归档内同名文件重复出现时拒绝发布', t => {
  const { archive, run, output } = fixture(t)
  const { path, source } = archive('Windows-X64', [exe])
  execFileSync('tar', ['-rf', path, '-C', source, exe])
  archive('macOS-ARM64', [dmg, zip])
  assert.notEqual(run().status, 0)
  assert.deepEqual(readdirSync(output), [])
})
