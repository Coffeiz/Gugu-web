import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createTerminalShellExecution } from '../../src/modules/terminals/shell/command.js'
import { createTerminalRuntimeSettingsReader } from '../../src/modules/terminals/settings.js'
import { createSandboxRuntimeUpdater, createSandboxEgressConfigUpdater } from '../../src/modules/admin/sandbox.js'

for (const network of ['none', 'egress'] as const) test(`停用沙盒或撤销代理中止运行中的命令（${network}）`, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-shell-revoke-'))
  const path = join(directory, 'config.override.json')
  await writeFile(path, JSON.stringify({ agent: { shell_enabled: true, shell_dangerous_enabled: false }, sandbox: { enabled: true, network_profile: network, egress_proxy_url: 'http://127.0.0.1:3128' } }))
  const readSettings = createTerminalRuntimeSettingsReader(path, {}, async () => ({ supported: true, proxyEnforcement: true }))
  let markStarted!: () => void
  let aborted = false
  const started = new Promise<void>(resolve => { markStarted = resolve })
  const execution = createTerminalShellExecution({
    async read() {
      const settings = await readSettings()
      return {
        sessionId: null, workspaceId: null, networkProfile: settings.networkProfile, egressProxyUrl: settings.egressProxyUrl,
        facts: {
          adminEnabled: settings.shellEnabled, adminDangerousEnabled: settings.shellDangerousEnabled,
          sandboxEnabled: settings.sandboxEnabled, sandboxReady: settings.sandboxReady,
          sessionOwned: true, workspaceValid: true, filesystemAuthorizationAvailable: true,
          userEnabled: true, userDangerousEnabled: false, fullUserSandboxWrite: false,
        },
      }
    },
    async redeem() { return true },
    async confirm() { return { allowed: true } },
    async run(_owner, _terminal, _id, _input, _snapshot, _confirmed, signal) {
      markStarted()
      return await new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => { aborted = true; reject(new Error('stopped')) }, { once: true })
      })
    },
  }, 5)

  try {
    const pending = execution('owner-a', 'terminal-a', 'request-a', {
      command: 'pwd', cwd: '.', timeout: 30, maxOutputChars: 100, network,
    }, new AbortController().signal)
    await started
    if (network === 'none') await createSandboxRuntimeUpdater(path)(false)
    else await createSandboxEgressConfigUpdater(path)('')
    const result = await pending
    assert.equal(aborted, true)
    assert.equal(result.stderr, 'Shell 权限已变更，命令已中止')
  } finally { await rm(directory, { recursive: true, force: true }) }
})
