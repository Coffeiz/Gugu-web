import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pinSandboxDirectory } from '../../src/modules/sandbox/directory.js'

test('终端目录句柄固定目录并拒绝符号链接', { skip: process.platform !== 'linux' }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'gugu-pin-'))
  const owner = '00000000-0000-4000-8000-000000000014'
  try {
    await assert.rejects(pinSandboxDirectory(root, owner, `${owner}/../outside`, true))
    await assert.rejects(pinSandboxDirectory(root, owner, `${owner.slice(0, -1)}5/workspace`, true))
    await assert.rejects(pinSandboxDirectory(root, '-'.repeat(36), '-'.repeat(36), true))
    await mkdir(path.join(root, owner, 'workspace', 'one'), { recursive: true })
    await writeFile(path.join(root, owner, 'workspace', 'one', 'file'), 'old')
    const pinned = await pinSandboxDirectory(root, owner, `${owner}/workspace/one`)
    try {
      await rename(path.join(root, owner, 'workspace', 'one'), path.join(root, owner, 'workspace', 'moved'))
      await symlink('/tmp', path.join(root, owner, 'workspace', 'one'))
      assert.equal(await readFile(`/proc/self/fd/${pinned.fd}/file`, 'utf8'), 'old')
      await assert.rejects(pinSandboxDirectory(root, owner, `${owner}/workspace/one`))
      await assert.rejects(pinSandboxDirectory(root, owner, `${owner}/workspace/one/new`, true))
    } finally { await pinned.close() }
  } finally { await rm(root, { recursive: true, force: true }) }
})
