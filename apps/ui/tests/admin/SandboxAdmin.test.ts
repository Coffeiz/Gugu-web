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
    runtime_supported: true, runtime_methods: ['bubblewrap'], readiness_checked: true,
    state: 'ready', message: 'MXC Bubblewrap 执行环境已就绪', network_profile: 'none',
    egress_proxy_configured: false, egress_proxy_url: '', egress_network_ready: false,
    egress_config_error: null, egress_available: false, egress_enabled: false, ...overrides,
  }
  stores.admin.authFetch.mockImplementation(async (url: string) => ({ ok: true, json: async () => url.endsWith('/network') ? { configured: { mode: 'offline', privateAccess: 'specified', rules: [] }, ready: false, effectiveMode: 'offline' } : status }))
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

it.each([{}, { execution_backend: 'bubblewrap' as const }])('断网 Bubblewrap 显示实际执行后端并隐藏代理操作', async (backend) => {
  const { host } = await renderSandbox(backend)
  expect(host.querySelector('h3')?.textContent).toBe('Bubblewrap 执行环境已就绪')
  expect(host.textContent).toContain('Shell 沙盒开关')
  expect(host.textContent).toContain('当前执行保持断网')
  expect(host.textContent).not.toContain('MXC')
  expect(host.querySelector('input[type="url"]')).toBeNull()
  expect(host.querySelector('[aria-label="切换临时公网访问"]')).toBeNull()
})

it('直连后端未就绪仍可读取配置策略，实际状态保持断网', async () => {
  const { host } = await renderSandbox({ execution_backend: 'bubblewrap', runtime_methods: [],
    runtime_supported: false, state: 'runtime_unavailable', message: '沙盒未就绪', network_profile: 'none' })
  await vi.waitFor(() => expect(host.textContent).toContain('当前执行保持断网'))
  expect(stores.admin.authFetch).toHaveBeenCalledWith('/api/v1/admin/sandbox/network')
  expect(host.querySelector('input[type="url"]')).toBeNull()
})

it('支持受控出站的后端继续提供代理表单和开关', async () => {
  const { host } = await renderSandbox({ egress_network_ready: true, egress_available: true })
  expect(host.querySelector('input[type="url"]')).not.toBeNull()
  expect(host.querySelector('[aria-label="切换临时公网访问"]')).not.toBeNull()
})

it('交互终端探测失败时保留命令状态并展开隔离检查', async () => {
  const { host } = await renderSandbox({ execution_backend: 'bubblewrap', pty_ready: false,
    runtime_checks: { shell: true, pty: false, memory: true } })
  expect(host.querySelector('details')?.open).toBe(true)
  expect(host.textContent).toContain('部分可用')
  expect(host.textContent).toContain('交互式终端（PTY）')
  expect(host.textContent).toContain('Shell 命令')
})
