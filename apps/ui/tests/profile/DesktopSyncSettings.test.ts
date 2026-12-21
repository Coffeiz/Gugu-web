// @vitest-environment jsdom
import { createApp } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import DesktopSyncSettings from '../../src/desktop/account/DesktopSyncSettings.vue'

const requests = vi.hoisted(() => ({ appearance: vi.fn(), status: vi.fn(), projectSync: vi.fn(), memorySync: vi.fn(), cachedStatus: () => ({ state: 'disconnected' }), cachedSyncStatus: async () => ({ state: 'disconnected' }), recentSyncStatus: () => undefined }))
vi.mock('@desktop/bridge/bridge', () => ({ desktopData: { appearance: requests.appearance }, desktopRemoteAccount: requests, hasRemoteAccountBridge: () => true }))
vi.mock('@/composables/core/useAppToast', () => ({ errorMessage: String, showAppError: vi.fn() }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

const account = {
  state: 'connected', origin: 'https://gugu.example.test', user: { id: 'synthetic-account' },
  projectSync: { bound: true, initialized: true, automatic: true }, enterpriseProjects: true,
}
let cleanup: () => void
afterEach(() => {
  cleanup?.()
  vi.resetAllMocks()
})

function render() {
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(DesktopSyncSettings)
  app.config.globalProperties.$t = (key: string) => key
  app.mount(root)
  cleanup = () => { app.unmount(); root.remove() }
  return root
}

it('记忆开关独立于已开启的数据同步，可在当前账号关闭后重新启用', async () => {
  requests.status.mockResolvedValue({ ...account, memorySyncEnabled: true })
  requests.memorySync.mockImplementation(async ({ enabled }) => ({ ...account, memorySyncEnabled: enabled }))
  const root = render()
  const toggle = () => root.querySelector<HTMLButtonElement>('button[aria-label="pageUi.memorySync"]')
  await vi.waitFor(() => expect(toggle()?.getAttribute('aria-pressed')).toBe('true'))
  expect(root.textContent).toContain('pageUi.projectSyncEnabled')
  toggle()?.click()
  await vi.waitFor(() => expect(toggle()?.getAttribute('aria-pressed')).toBe('false'))
  toggle()?.click()
  await vi.waitFor(() => expect(toggle()?.getAttribute('aria-pressed')).toBe('true'))
  expect(requests.memorySync.mock.calls).toEqual([
    [{ origin: account.origin, accountId: account.user.id, action: 'set-memory-sync', enabled: false }],
    [{ origin: account.origin, accountId: account.user.id, action: 'set-memory-sync', enabled: true }],
  ])
  expect(requests.projectSync).not.toHaveBeenCalled()
})

it('服务器未声明记忆同步时，数据同步操作仍存在', async () => {
  requests.status.mockResolvedValue(account)
  const root = render()
  await vi.waitFor(() => expect(root.textContent).toContain('pageUi.projectSyncEnabled'))
  expect(root.querySelector('button[aria-label="pageUi.memorySync"]')).toBeNull()
})

it.each([
  ['本地', { state: 'signed-out' }, 'pageUi.syncSignIn'],
  ['自建服务器', account, 'pageUi.projectSyncEnabled'],
  ['离线', { state: 'offline', origin: account.origin }, 'pageUi.retry'],
] as const)('%s 用户保留同步入口且不加载使用统计', async (_, state, expected) => {
  requests.status.mockResolvedValue(state)
  const root = render()
  await vi.waitFor(() => expect(root.textContent).toContain(expected))
  expect(root.textContent).not.toContain('pageUi.shareUsageStatistics')
  expect(requests.appearance).not.toHaveBeenCalled()
})

it('官方云账号显示设备的使用统计设置', async () => {
  requests.status.mockResolvedValue({ ...account, provider: 'managed' })
  requests.appearance.mockResolvedValue({ shareUsageStatistics: true })
  const root = render()
  await vi.waitFor(() => expect(root.querySelector('button[aria-label="pageUi.shareUsageStatistics"]')?.getAttribute('aria-pressed')).toBe('true'))
  expect(root.textContent).toContain('pageUi.projectSyncEnabled')
})
