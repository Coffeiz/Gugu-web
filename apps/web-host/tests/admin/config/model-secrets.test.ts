import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bindModelSecrets } from '../../../src/adapters/config/model-secrets.js'
import { readConfigOverride, updateConfigOverride, type ConfigOverrideLock } from '../../../src/adapters/config/config-override-file.js'
import { createLlmStrategyFileMutator } from '../../../src/modules/admin/llm-strategy.js'

const lock: ConfigOverrideLock = { withExclusive: (_, work) => work() }
const key = { CREDENTIALS_MASTER_KEY: 'synthetic-test-master' }

test('保存预设时迁移旧密钥，备份可以恢复，配置和备份均不含模型明文', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'model-secrets-'))
  const path = join(dir, 'config.json')
  const release = bindModelSecrets(path, key)
  t.after(() => { release(); rmSync(dir, { recursive: true, force: true }) })
  const previous = {
    db: { name: 'synthetic-db' }, agent: { enabled: true },
    ai: { api_key: 'sample-private-old' },
    ai_presets: { items: [{ id: 'one', api_key: 'sample-private-a' }, { id: 'two', api_key: 'sample-private-b' }] },
    voice_presets: { items: [{ id: 'voice', api_key: 'sample-private-c' }] },
    embedding: { api_key: 'sample-private-d' },
  }
  writeFileSync(path, JSON.stringify(previous))
  assert.deepEqual(readConfigOverride(path), previous)
  await createLlmStrategyFileMutator(path)(draft => {
    draft.ai = { api_key: 'sample-private-new' }
  })
  const backup = join(dir, readdirSync(dir).find(name => name.endsWith('.bak'))!)
  for (const file of [path, backup]) assert.doesNotMatch(readFileSync(file, 'utf8'), /sample-private|synthetic-test-master/)
  const restore = bindModelSecrets(backup, key)
  try { assert.deepEqual(readConfigOverride(backup), previous) } finally { restore() }
  await updateConfigOverride(path, { agent: { enabled: false } }, lock)
  assert.deepEqual(readConfigOverride(path), { ...previous, ai: { api_key: 'sample-private-new' }, agent: { enabled: false } })
  assert.equal(readdirSync(dir).filter(name => name.endsWith('.bak')).length, 1)
})

test('错误主密钥、密文串换均阻断覆盖，保留上一版本密钥时可正常换钥', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'model-secrets-'))
  const path = join(dir, 'config.json')
  let release = bindModelSecrets(path, key)
  t.after(() => { release(); rmSync(dir, { recursive: true, force: true }) })
  const previous = { ai_presets: { items: [{ id: 'one', api_key: 'sample-private' }] } }
  await updateConfigOverride(path, previous, lock, { allowCreate: true })
  const saved = readFileSync(path, 'utf8')
  release()
  const next = { CREDENTIALS_MASTER_KEY: 'synthetic-next', CREDENTIALS_MASTER_KEY_VERSION: '2' }
  release = bindModelSecrets(path, next)
  await assert.rejects(updateConfigOverride(path, { agent: {} }, lock), /拒绝/)
  assert.equal(readFileSync(path, 'utf8'), saved)
  release()
  release = bindModelSecrets(path, { ...next, CREDENTIALS_MASTER_KEY_PREVIOUS: key.CREDENTIALS_MASTER_KEY })
  await updateConfigOverride(path, { ai: { model: 'synthetic' } }, lock)
  release()
  release = bindModelSecrets(path, next)
  assert.deepEqual(readConfigOverride(path), { ...previous, ai: { model: 'synthetic' } })
  writeFileSync(path, readFileSync(path, 'utf8').replace('"one"', '"two"'))
  assert.throws(() => readConfigOverride(path), /拒绝/)
})
