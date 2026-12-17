import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'

test('release collects installers from both verified platforms and excludes unpacked applications', () => {
  const root = mkdtempSync(join(tmpdir(), 'gugu-assets-test-'))
  const input = join(root, 'input')
  const source = join(root, 'source')
  const output = join(root, 'output')
  mkdirSync(input); mkdirSync(source)
  try {
    writeFileSync(join(source, 'gugu-desktop-2.0.0-win-x64.exe'), 'installer')
    writeFileSync(join(source, 'gugu-desktop-2.0.0-mac-arm64.dmg'), 'installer')
    mkdirSync(join(source, 'win-unpacked'))
    writeFileSync(join(source, 'win-unpacked', 'debug.exe'), 'excluded')
    for (const platform of ['Windows', 'macOS'])
      execFileSync('tar', ['-cf', join(input, 'desktop-electron-' + platform + '-X64.tar'), '-C', source, '.'])
    const run = () => spawnSync(process.execPath, ['scripts/release/desktop-assets.ts', input, output], { encoding: 'utf8' })
    assert.equal(run().status, 0)
    assert.deepEqual(readdirSync(output).sort(), ['gugu-desktop-2.0.0-mac-arm64.dmg', 'gugu-desktop-2.0.0-win-x64.exe'])
    rmSync(join(input, 'desktop-electron-Windows-X64.tar'))
    assert.notEqual(run().status, 0)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
