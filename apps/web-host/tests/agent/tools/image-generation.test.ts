import { createAgentToolRegistry } from '../../../src/modules/agent/tools/registry.js'
import assert from 'node:assert/strict'
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { ProviderHttpRequest } from '@gugu/model-gateway/providers'
import { createSearchToolsTool, createToolRegistry } from '@gugu/core/tools'
import { createConfiguredByokEnvelope } from '../../../src/modules/byok/crypto.js'
import { createImagePresetStore } from '../../../src/modules/agent/tools/image-presets.js'
import { createWebAgentToolConfirmation } from '../../../src/modules/agent/tools/confirm.js'
import { createWebAgentShell } from '../../../src/modules/agent/tools/shell/sandbox.js'
import { bindWebImageGeneration } from '../../../src/modules/agent/tools/image-generation.js'

test('WebHost 生图优先使用启用的个人凭据，否则使用服务器默认预设，越权参考图不提交', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-web-image-generation-'))
  try {
    const configurationPath = join(root, 'config.json')
    const env = { CREDENTIALS_MASTER_KEY: 'synthetic-image-generation-master-key' }
    const encrypted = await createConfiguredByokEnvelope(env).encrypt('synthetic-key')
    const identity = { ownerId: '12345678-1234-4321-8123-123456789012', sessionId: '1', runId: 'synthetic-run' }
    const lease = {
      identity, token: 'synthetic-lease', fence: 1, mode: 'start' as const, cancelRequested: false,
      input: { v: 2 as const, source: 'web' as const, userMessageId: 1, origin: null, locale: 'zh-CN' as const, accessVersion: 'a'.repeat(64) },
    }
    const requests: ProviderHttpRequest[] = []
    let personalCredential = true
    let personalProvider = { provider: 'minimax', model: 'MiniMax-H3-Image', api_format: 'minimax-image', base_url: 'https://api.minimax.io' }
    let activeRun = false
    let selectedDispatch = true
    let credentialReads = 0
    let mountClosed = false
    const absent = { receipts: true, async operationWithTransaction(_a: unknown, _b: unknown, _c: unknown, _d: unknown, work: () => Promise<unknown>) { return { result: await work() } } }
    const bind = (input: Parameters<typeof bindWebImageGeneration>[0]['lease']['input'] = lease.input, verifiedImOwner = true, manual?: ReturnType<typeof createWebAgentToolConfirmation>) => bindWebImageGeneration({
      verifiedImOwner,
      configurationPath, env, storageRoot: root, lease: { ...lease, input },
      authorizeConfiguration: async () => selectedDispatch, authorize: async () => activeRun, automatic: async () => !manual,
      core: absent as Parameters<typeof bindWebImageGeneration>[0]['core'],
      pool: {
        async query(sql: string, args: unknown[]) {
          if (sql.includes('user_model_presets')) return { rows: [] }
          if (sql.includes('user_provider_credentials')) {
            credentialReads++
            assert.deepEqual(args, [identity.ownerId])
            return { rows: personalCredential ? [{ id: '1', ...personalProvider, encrypted_value: encrypted.ciphertext, nonce: encrypted.nonce,
              encrypted_data_key: encrypted.encryptedDataKey, key_version: encrypted.keyVersion }] : [] }
          }
          assert.match(sql, /chat_attachments/u)
          assert.equal(args[1], 1)
          return { rows: [] }
        },
      } as unknown as Parameters<typeof bindWebImageGeneration>[0]['pool'],
      async withTransport(_signal, run) {
        return run({ async request(input) {
          requests.push(input)
          return { status: 403, headers: {}, body: (async function* () {})(), cancel() {} }
        } })
      },
      confirmation: manual ?? {} as Parameters<typeof bindWebImageGeneration>[0]['confirmation'],
      async mount() {
        const descriptor = await open(root, 'r')
        return { sandboxCwd: '/workspace', sandboxMounts: [
          { descriptor: descriptor.fd, target: '/workspace', readonly: true },
        ], async close() { mountClosed = true; await descriptor.close() } }
      },
      async download() { throw new Error('跨会话附件不可读取') },
    })
    await writeFile(configurationPath, '{}')
    const tool = await bind()
    assert.ok(tool)
    const available = createToolRegistry({ tools: [tool], authorize: async () => activeRun })
    const tools = createToolRegistry({ tools: [tool, createSearchToolsTool(available.capabilities)], authorize: async () => activeRun }).tools
    const scope = { identity, roundId: '1', signal: new AbortController().signal, resolution: null,
      async execute(): Promise<never> { throw new Error('未启用额外执行能力') } }
    assert.deepEqual(await available.capabilities(identity), [])
    const beforeActivation = await tools.dispatch({ id: 'early', name: 'generate_image', input: { prompt: '画一只鸟' } }, scope)
    assert.equal(beforeActivation.kind === 'completed' && beforeActivation.successful, false)
    assert.equal(requests.length, 0)
    activeRun = true
    const discovered = await tools.dispatch({ id: 'search-image', name: 'search_tools', input: { names: ['generate_image'] } }, scope)
    assert.equal(discovered.kind, 'completed')
    if (discovered.kind === 'completed') assert.deepEqual(
      (discovered.value as { results: { name: string }[]; rejected: string[] }).results.map(item => item.name), ['generate_image'],
    )
    for (const source of [{ path: '/unmounted/图.png' }, { attach_id: 'a'.repeat(16) }]) {
      const result = await tools.dispatch({ id: 'denied', name: 'generate_image', input: {
        prompt: '修改颜色', reference_images: [source],
      } }, scope)
      assert.equal(result.kind === 'completed' && !result.successful && result.executed === false, true)
    }
    assert.equal(mountClosed, true)
    assert.equal(requests.length, 0)

    const id = 'b0f17294-c7b9-4837-8208-84985d3f6021'
    const preset = {
      id, provider: 'minimax', model: 'MiniMax-H3-Image', base_url: 'https://api.minimax.cn', name: '国内预设',
      credential: await createConfiguredByokEnvelope(env).encrypt('synthetic-admin-key'),
    }
    await writeFile(configurationPath, JSON.stringify({ image_generation_presets: { active_id: id, items: [preset] } }))
    for (const [index, expected] of [
      ['https://api.minimax.io', 'Bearer synthetic-key'],
      ['https://api.minimax.cn', 'Bearer synthetic-admin-key'],
    ].entries()) {
      personalCredential = index === 0
      const selected = await bind()
      assert.ok(selected)
      const registry = createToolRegistry({ tools: [selected], authorize: async () => true })
      await registry.tools.dispatch({ id: 'selected-' + index, name: 'generate_image', input: { prompt: '画一只鸟' } }, scope)
      assert.equal(requests[index]?.url, expected[0] + '/v1/images/generations')
      assert.equal(requests[index]?.headers?.Authorization, expected[1])
    }
    personalCredential = true
    await writeFile(configurationPath, JSON.stringify({
      byok: { enabled: false }, image_generation_presets: { active_id: id, items: [preset] },
    }))
    const previousReads = credentialReads
    const serverOnly = await bind()
    assert.ok(serverOnly)
    const serverOnlyTools = createToolRegistry({ tools: [serverOnly], authorize: async () => true }).tools
    await serverOnlyTools.dispatch({ id: 'server-only', name: 'generate_image', input: { prompt: '画一只鸟' } }, scope)
    assert.equal(credentialReads, previousReads)
    assert.equal(requests.at(-1)?.headers?.Authorization, 'Bearer synthetic-admin-key')
    const im = { platform: 'qq', botId: '1', chatType: 'c2c', chatId: null, platformUserId: 'synthetic-owner' } as const
    const privateLease = { ...lease.input, v: 3, source: 'im', im } as const
    const privateTool = await bind(privateLease)
    assert.ok(privateTool)
    const privateTools = createToolRegistry({ tools: [privateTool], authorize: async () => true }).tools
    await privateTools.dispatch({ id: 'private-im', name: 'generate_image', input: { prompt: '画一只鸟' } }, scope)
    assert.equal(requests.at(-1)?.headers?.Authorization, 'Bearer synthetic-admin-key')
    const groupLease = { ...privateLease, im: { ...im, chatType: 'group', chatId: '1' } } as const
    assert.equal(await bind(groupLease, false), undefined)
    const groupTool = await bind(groupLease)
    assert.ok(groupTool)
    const groupTools = createToolRegistry({ tools: [groupTool], authorize: async () => true }).tools
    const count = requests.length
    await groupTools.dispatch({ id: 'group-im', name: 'generate_image', input: { prompt: '画一只鸟' } }, scope)
    assert.equal(requests.length, count + 1)
    assert.equal(requests.at(-1)?.headers?.Authorization, 'Bearer synthetic-admin-key')
    activeRun = false
    await groupTools.dispatch({ id: 'revoked', name: 'generate_image', input: { prompt: '画一只鸟' } }, scope)
    assert.equal(requests.length, count + 1)
    activeRun = true
    // 走真实确认门，防止个人目录或生图缺少目标标识而在落库前被拒绝。
    for (const action of ['shell', 'generate_image']) {
      let saved: import('../../../src/modules/agent/interactions/prompts.js').TrustedPromptIntent | undefined
      const confirmation = createWebAgentToolConfirmation({
        lease: { ...lease, input: groupLease }, action, imOwnerAuthorized: true,
        pool: { async connect() { return { async query() {}, release() {} } } } as never,
        intents: {
          async saveIntent(_tx: unknown, _identity: unknown, _request: unknown, intent: typeof saved) { saved = intent },
          async loadOperation() { return saved?.kind === 'confirmation' ? saved.operation : null },
        } as never,
        async authorize() { return 'synthetic-epoch' },
        async authorizeInTransaction() { return 'synthetic-epoch' },
        async describe(_binding, snapshot) { return { summary: snapshot.displaySummary! } },
      })
      const tool = action === 'generate_image' ? await bind(groupLease, true, confirmation) : createWebAgentShell({
        rootfs: '/synthetic', confirmation,
        async read() { return { workspaceId: null, workspaceTarget: 'personal', facts: {
          adminEnabled: true, userEnabled: true, sandboxEnabled: true, sandboxReady: true, sessionOwned: true,
          workspaceValid: true, filesystemAuthorizationAvailable: true, fullUserSandboxWrite: false,
          adminDangerousEnabled: true, userDangerousEnabled: true,
        } } },
        async mounts() { throw new Error('确认前不得挂载') },
        async claim() { throw new Error('确认前不得消费') },
      })
      assert.ok(tool)
      const registry = createAgentToolRegistry({ core: absent as never, ...(action === 'shell' ? { shell: tool } : { imageGeneration: tool }), authorize: async () => true })
      const result = await registry.tools.dispatch({ name: action, id: 'manual-' + action,
        input: action === 'shell' ? { command: 'touch example' } : { prompt: '画一只鸟' } }, scope)
      assert.equal(result.kind, 'waiting', action)
      assert.ok(saved)
      assert.equal(requests.length, count + 1)
    }
    const ark = { provider: 'volcengine', base_url: 'https://ark.cn-beijing.volces.com', model: 'doubao-seedream-5-5-261028' }
    const presetStore = createImagePresetStore(configurationPath, env)
    const created = await presetStore.save({ ...ark, base_url: ark.base_url + '/api/v3', api_key: 'synthetic-ark-admin-key' })
    const arkPreset = created.items.find(item => item.provider === 'volcengine')
    assert.ok(arkPreset)
    assert.equal(arkPreset.base_url, ark.base_url)
    assert.equal(JSON.stringify(created).includes('synthetic-ark-admin-key'), false)
    const probe = await presetStore.probeInput({ ...ark, preset_id: arkPreset.id, api_key: '' })
    assert.equal(probe.apiFormat, 'ark-image')
    await presetStore.activate(arkPreset.id)

    async function dispatchArk(key: string, callId: string, input: typeof lease.input | typeof privateLease | typeof groupLease) {
      const tool = await bind(input)
      assert.ok(tool)
      const registry = createToolRegistry({ tools: [tool], authorize: async () => true })
      const result = await registry.tools.dispatch({
        id: callId, name: 'generate_image', input: { prompt: '画一只鸟', background: 'transparent' },
      }, scope)
      assert.equal(result.kind, 'completed')
      if (result.kind === 'completed') assert.partialDeepStrictEqual(result.value, {
        code: 'image_access_denied', error: '火山方舟鉴权或授权失败，请检查 API Key 和模型权限',
      })
      assert.equal(requests.at(-1)?.url, ark.base_url + '/api/v3/images/generations')
      assert.equal(requests.at(-1)?.headers?.Authorization, 'Bearer ' + key)
    }

    const sessions = [lease.input, privateLease, groupLease] as const
    for (const [index, input] of sessions.entries()) {
      if (input.source === 'im') assert.equal(await bind(input, false), undefined)
      await dispatchArk('synthetic-ark-admin-key', 'ark-admin-' + index, input)
    }
    personalProvider = { ...ark, api_format: 'ark-image' }
    await writeFile(configurationPath, JSON.stringify({ image_generation_presets: { active_id: id, items: [preset] } }))
    for (const [index, input] of sessions.entries()) await dispatchArk('synthetic-key', 'ark-personal-' + index, input)

    selectedDispatch = false
    assert.equal(await bind(privateLease), undefined)
    selectedDispatch = true
    personalCredential = false
    await writeFile(configurationPath, JSON.stringify({ image_generation_presets: { active_id: null, items: [preset] } }))
    assert.equal(await bind(), undefined)
  } finally { await rm(root, { recursive: true, force: true }) }
})
