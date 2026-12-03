import assert from 'node:assert/strict'
import { mkdtemp, realpath, mkdir, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { Pool } from 'pg'
import { createConfiguredWebAgentProviderBinding } from '../../src/modules/agent/llm/configured.js'
import { encryptByokEnvelope } from '../../src/modules/byok/crypto.js'
import { readAgentPrompt } from '@gugu/core/agent/context/prompts'

function pool(): Pick<Pool, 'connect'> {
  const client = { async query() { return { rows: [], rowCount: 0 } }, release() {} }
  return { async connect() { return client } } as unknown as Pick<Pool, 'connect'>
}

test('configured Web provider derives an opaque scope from synthetic Host config and prompt files', async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'configured-web-provider-'))
  const promptRoot = join(directory, 'prompts')
  const configPath = join(directory, 'missing-config.override.json')
  const identity = { ownerId: 'synthetic-owner', sessionId: '23', runId: 'synthetic-run' }
  try {
    await mkdir(promptRoot)
    for (const name of ['default.md', 'persona.md', 'skills.md', 'policy.md', 'compress_conv.md']) await writeFile(join(promptRoot, name), `synthetic ${name}`)
    const common = {
      pool: pool(), configPath, versionSecret: 'synthetic-version-secret', promptRoot,
      permissionIdentity: 'web-agent-rag-read-v1:search_conversations,search_memory',
      contextPolicy: () => ({ loadOwnerContext: true, memoryEnabled: true }),
      defaultLimit6h: 0,
    }
    const first = await createConfiguredWebAgentProviderBinding({
      ...common,
      environment: { BYOK__ENABLED: 'false', AI__MODEL: 'synthetic-model-a', AI__CONTEXT_TOKENS: '8192', CREDENTIALS_MASTER_KEY_FILE: join(directory, 'missing.key') },
    })
    const versionA = await first.accessVersion(identity)
    assert.match(versionA, /^[a-f0-9]{64}$/)
    assert.doesNotMatch(versionA, /synthetic-owner|synthetic-model-a|synthetic-version-secret/)
    const runBinding = await first.bindRun(identity, 'en-US')
    assert.equal(runBinding.selection.contextScopeKey, versionA)
    assert.equal(runBinding.selection.contextWindow, 8192)
    assert.equal(runBinding.selection.modelIdentity.length > 0, true)
    assert.equal(runBinding.selection.locale, 'en-US')
    assert.equal(runBinding.selection.contextPolicy.loadOwnerContext, true)
    assert.equal(runBinding.compactionInstruction, 'synthetic compress_conv.md')
    assert.deepEqual(runBinding.usageConfig, { defaultLimit6h: 0, byokEnabled: false, localDeployment: false,
      model: 'synthetic-model-a', provider: 'qwen', isByok: false })
    runBinding.release()

    await unlink(join(promptRoot, 'compress_conv.md'))
    const changed = await createConfiguredWebAgentProviderBinding({
      ...common,
      environment: { BYOK__ENABLED: 'false', AI__MODEL: 'synthetic-model-b', CREDENTIALS_MASTER_KEY_FILE: join(directory, 'missing.key') },
    })
    assert.notEqual(await changed.accessVersion(identity), versionA)
    const fallbackBinding = await changed.bindRun(identity, 'en-US')
    assert.equal(fallbackBinding.compactionInstruction, readAgentPrompt('compress_conv.md').trim())
    fallbackBinding.release()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('configured Web provider runs the platform model when BYOK is enabled but no user credential is bound', async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'configured-web-provider-no-master-'))
  const promptRoot = join(directory, 'prompts')
  const identity = { ownerId: 'synthetic-owner', sessionId: '24', runId: 'synthetic-no-master-run' }
  try {
    await mkdir(promptRoot)
    for (const name of ['default.md', 'persona.md', 'skills.md', 'policy.md']) await writeFile(join(promptRoot, name), `synthetic ${name}`)
    const provider = await createConfiguredWebAgentProviderBinding({
      pool: pool(), configPath: join(directory, 'missing-config.override.json'), versionSecret: 'synthetic-version-secret', promptRoot,
      environment: { AI__MODEL: 'synthetic-platform-model' },
      permissionIdentity: 'web-agent-rag-read-v1:search_conversations,search_memory',
      contextPolicy: () => ({ loadOwnerContext: true, memoryEnabled: true }),
      defaultLimit6h: null,
    })

    const version = await provider.accessVersion(identity)
    assert.match(version, /^[a-f0-9]{64}$/)
    const runBinding = await provider.bindRun(identity, 'zh-CN')
    assert.deepEqual(runBinding.usageConfig, { defaultLimit6h: null, byokEnabled: true, localDeployment: false,
      model: 'synthetic-platform-model', provider: 'qwen', isByok: false })
    runBinding.release()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('Host 启动后保存首条 BYOK 凭据即可显式绑定该模型', async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'configured-web-provider-first-key-'))
  const keyFile = join(directory, 'master.key')
  const masterKey = 'synthetic-first-master-key'
  const identity = { ownerId: 'synthetic-owner', sessionId: '25', runId: 'synthetic-first-key' }
  try {
    const envelope = encryptByokEnvelope('synthetic-api-key', masterKey, 1)
    const credential = {
      id: 1, revision: '1', provider: 'minimax', api_format: 'anthropic',
      base_url: 'https://provider.example.test', model: 'synthetic-flash',
      encrypted_value: envelope.ciphertext, nonce: envelope.nonce,
      encrypted_data_key: envelope.encryptedDataKey, key_version: envelope.keyVersion,
    }
    const client = {
      async query(query: string) {
        return { rows: query.includes('FROM user_provider_credentials') ? [credential] : [] }
      },
      release() {},
    }
    const provider = await createConfiguredWebAgentProviderBinding({
      pool: { async connect() { return client } } as unknown as Pick<Pool, 'connect'>,
      configPath: join(directory, 'config.override.json'),
      promptRoot: directory,
      versionSecret: 'synthetic-version-secret',
      environment: { CREDENTIALS_MASTER_KEY_FILE: keyFile },
      permissionIdentity: 'synthetic-permissions',
      contextPolicy: () => ({ loadOwnerContext: true, memoryEnabled: true }),
      defaultLimit6h: null,
    })
    await writeFile(keyFile, masterKey, { mode: 0o600 })
    const pinned = await provider.pin(identity, 1)
    const bound = await provider.bindRun(identity, 'zh-CN', { identity, ...pinned })
    try {
      assert.equal(bound.usageConfig.model, 'synthetic-flash')
      assert.equal(bound.usageConfig.isByok, true)
    } finally { bound.release() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})
