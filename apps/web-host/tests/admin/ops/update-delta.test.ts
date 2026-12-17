import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pack, restore } from '../../../scripts/update/delta.js'

test('差分还原逐字节一致，错误基线、清单和损坏补丁不能进入导入步骤', async t => {
  try { execFileSync('zstd', ['--version']) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return t.skip('测试环境未安装 zstd')
    throw error
  }
  const dir = await mkdtemp(join(tmpdir(), 'delta-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const base = join(dir, 'base.tar'), target = join(dir, 'target.tar'), patch = join(dir, 'delta.zst')
  const bytes = randomBytes(256 * 1024)
  const updated = Buffer.concat([bytes, Buffer.from('新版')])
  await writeFile(base, bytes)
  await writeFile(target, updated)
  const pin = await pack(base, target, patch)
  assert.ok((await readFile(patch)).length < bytes.length)
  assert.deepEqual(await restore(base, patch, pin, file => readFile(file)), updated)
  let imports = 0
  const consume = async () => { imports++ }
  await assert.rejects(restore(target, patch, pin, consume))
  await assert.rejects(restore(base, patch, '0'.repeat(64), consume))
  await writeFile(patch, Buffer.from('损坏'))
  await assert.rejects(restore(base, patch, pin, consume))
  assert.equal(imports, 0)
})
