// @vitest-environment jsdom
import { createApp, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import RemoteAccountPane from '../../src/desktop/account/index.vue'

const remote = vi.hoisted(() => ({ capabilities: async () => ({ registration: 'closed' }), status: vi.fn(), profile: vi.fn(), cachedStatus: () => undefined }))
vi.mock('@desktop/bridge/bridge', () => ({
  desktopRemoteAccount: remote, hasRemoteAccountBridge: () => true, hasRemoteRegistrationBridge: () => false,
  desktopLoginAccountKey: () => null, callDesktopBridge: vi.fn(),
}))
// 面板会导入共享 Toast（内部读取 i18n 实例），这里只替换文案读取，不加载真实语言包。
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key } } }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/common/profile/ProfileMembershipCredits.vue', () => ({ default: { template: '<div>会员积分</div>' } }))

it.each([false, true])('个人资料可编辑昵称，按账号显示服务器或会员信息（托管=%s）', async managed => {
  const user = { id: 'synthetic-id', username: '小北', email: 'user@example.test', createdAt: '2026-01-01', displayName: '旧昵称' }
  const account = { state: 'connected', origin: 'https://gugu.example.test', user, ...(managed && { provider: 'managed' }) }
  remote.status.mockResolvedValue(account)
  remote.profile.mockResolvedValue({ ...account, user: { ...user, displayName: '新昵称' } })
  const root = document.createElement('div')
  const app = createApp(RemoteAccountPane)
  app.config.globalProperties.$t = (key: string) => key
  app.mount(root)
  try {
    await vi.waitFor(() => expect(root.textContent).toContain(user.username))
    for (const field of [user.email, user.id, user.createdAt]) expect(root.textContent).toContain(field)
    expect(root.textContent?.includes(account.origin)).toBe(!managed)
    expect(root.textContent?.includes('会员积分')).toBe(managed)
    const input = root.querySelector('input[autocomplete="nickname"]') as HTMLInputElement
    expect(input.value).toBe(user.displayName)
    input.value = ' 新昵称 '
    input.dispatchEvent(new Event('input'))
    await nextTick()
    input.form!.dispatchEvent(new Event('submit', { cancelable: true }))
    await vi.waitFor(() => expect(root.textContent).toContain('sharedUi.saveSuccess'))
    expect(remote.profile).toHaveBeenLastCalledWith({
      action: 'save-profile', origin: account.origin, accountId: user.id, displayName: '新昵称',
    })
    expect(input.value).toBe('新昵称')
  } finally {
    app.unmount()
  }
})
