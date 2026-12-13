import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n'
import ProfilePreferencesPane from '@/components/common/profile/ProfilePreferencesPane.vue'
import { localPreferencesAccessKey } from '@/services/localPreferencesAccess'
import { desktopPreferencesAccess } from '@desktop/account/preferencesAccess'

const cleanups: Array<() => void> = []
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); vi.unstubAllGlobals() })

it('通用设置默认保持网关在线，关闭后通过本机接口保存并在重挂载时恢复', async () => {
  let keepGatewayOnline: boolean | undefined
  const appearance = vi.fn(async () => ({ ok: true, result: { keepGatewayOnline, locale: 'zh-CN' } }))
  const updateAppearance = vi.fn(async (patch: { keepGatewayOnline: boolean }) => {
    keepGatewayOnline = patch.keepGatewayOnline
    return { ok: true, result: { keepGatewayOnline } }
  })
  vi.stubGlobal('guguDesktop', { appearance, updateAppearance })
  i18n.global.locale.value = 'zh-CN'
  function mount() {
    const root = document.createElement('div')
    document.body.append(root)
    const app = createApp(ProfilePreferencesPane).use(createPinia()).use(i18n)
      .provide(localPreferencesAccessKey, desktopPreferencesAccess)
    app.mount(root)
    const cleanup = () => { app.unmount(); root.remove() }
    cleanups.push(cleanup)
    return { root, cleanup }
  }
  const first = mount()
  const toggle = (root: HTMLElement) => root.querySelector<HTMLButtonElement>(`[aria-label="${i18n.global.t('profileImUi.keepGatewayOnline')}"]`)!
  await vi.waitFor(() => expect(toggle(first.root)?.disabled).toBe(false))
  expect(toggle(first.root).getAttribute('aria-pressed')).toBe('true')
  toggle(first.root).click()
  await vi.waitFor(() => expect(updateAppearance).toHaveBeenCalledExactlyOnceWith({ keepGatewayOnline: false }))
  first.cleanup(); cleanups.pop()
  const second = mount()
  await vi.waitFor(() => expect(toggle(second.root)?.getAttribute('aria-pressed')).toBe('false'))
  expect(appearance).toHaveBeenCalledTimes(2)
})
