import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { messages } from '@/i18n/messages'
import SandboxAdmin from '@web/views/Admin/Sandbox/index.vue'
import type { SandboxStatus } from '@web/views/Admin/Sandbox/sandbox-status'

const stores = vi.hoisted(() => ({
  admin: { authFetch: vi.fn() },
  config: { fetchConfig: vi.fn(), saveConfig: vi.fn(), saveError: '',
    cfg: { agent: { shell_system_enabled: false }, storage: { backend: 'local' }, sandbox: {
      full_user_sandbox_authorization_enabled: true, terminal_mode: 'auto',
      ephemeral_quota_bytes: 1024 * 1024 * 1024, persistent_quota_bytes: 512 * 1024 * 1024,
    } } },
}))
vi.mock('@/stores/admin', () => ({ useAdminStore: () => stores.admin }))
vi.mock('@/stores/config', () => ({ useConfigStore: () => stores.config }))

let cleanup: (() => void) | undefined
beforeEach(() => vi.clearAllMocks())
afterEach(() => cleanup?.())

async function renderSandbox(overrides: Partial<SandboxStatus>) {
  const status: SandboxStatus = {
    enabled: true, shell_enabled: true, shell_dangerous_enabled: false, sandbox_ready: true,
    runtime_supported: true, execution_backend: 'bubblewrap', pty_ready: true, readiness_checked: true,
    state: 'ready', message: 'Bubblewrap 执行环境已就绪', network_profile: 'none',
    egress_proxy_configured: false, egress_proxy_url: '', egress_network_ready: false,
    egress_config_error: null, egress_available: false, egress_enabled: false, ...overrides,
  }
  stores.admin.authFetch.mockImplementation(async () => ({ ok: true, json: async () => status }))
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(SandboxAdmin)
  app.use(createI18n({ legacy: false, locale: 'zh-CN', messages }))
  app.mount(host)
  cleanup = () => { app.unmount(); host.remove(); cleanup = undefined }
  await vi.waitFor(() => expect(stores.admin.authFetch).toHaveBeenCalled())
  await nextTick()
  await nextTick()
  return { host, status }
}

async function selectProfile(host: HTMLElement, label: string) {
  host.querySelector<HTMLButtonElement>('[aria-label="网络策略"]')!.click()
  await nextTick()
  const option = Array.from(document.querySelectorAll('button')).find(button => button.textContent?.trim() === label)
  option!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
}

it('断网 Bubblewrap 显示实际执行后端并隐藏代理操作', async () => {
  const { host } = await renderSandbox({})
  expect(host.querySelector('h3')?.textContent).toBe('Bubblewrap 执行环境已就绪')
  expect(host.textContent).toContain('Shell 沙盒开关')
  expect(host.textContent).toContain('当前执行保持断网')
  expect(host.textContent).not.toContain('MXC')
  expect(host.querySelector('input[type="url"]')).toBeNull()
  expect(host.querySelector('[aria-label="切换沙盒代理联网"]')).toBeNull()
})

it('隔离通道未就绪时保持断网', async () => {
  const { host } = await renderSandbox({ execution_backend: 'bubblewrap', pty_ready: false,
    runtime_supported: false, state: 'runtime_unavailable', message: '沙盒未就绪', network_profile: 'none' })
  await vi.waitFor(() => expect(host.textContent).toContain('当前执行保持断网'))
  expect(stores.admin.authFetch).not.toHaveBeenCalledWith('/api/v1/admin/sandbox/network')
  expect(host.querySelector('input[type="url"]')).toBeNull()
})

it('无需先填写代理即可开启受控联网', async () => {
  const { host } = await renderSandbox({ execution_backend: 'bubblewrap', egress_network_ready: true, egress_available: true })
  expect(host.querySelector('input[type="url"]')).not.toBeNull()
  expect(host.textContent).toContain('内置代理')
  await selectProfile(host, '受控联网')
  expect(stores.config.saveConfig).toHaveBeenCalledWith({ sandbox: { network_profile: 'egress' } })
})

it('代理配置失效仍可关闭已开启的联网策略', async () => {
  const { host } = await renderSandbox({ execution_backend: 'bubblewrap', network_profile: 'egress',
    egress_network_ready: true, egress_available: false, state: 'egress_unready' })
  await selectProfile(host, '断网')
  expect(stores.config.saveConfig).toHaveBeenCalledWith({ sandbox: { network_profile: 'none' } })
})

it('交互终端探测失败时保留命令状态并展开隔离检查', async () => {
  const { host } = await renderSandbox({ execution_backend: 'bubblewrap', pty_ready: false,
    runtime_checks: { shell: true, pty: false, stdio: true, memory: true } })
  expect(host.querySelector('details')?.open).toBe(true)
  expect(host.textContent).toContain('部分可用')
  expect(host.textContent).toContain('交互式终端（PTY）')
  expect(host.textContent).toContain('Shell 命令')
  expect(host.textContent).toContain('MCP 标准流（Node.js、Python）')
})
