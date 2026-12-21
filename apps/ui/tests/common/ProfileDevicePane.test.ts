import { createApp, h } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import ProfileDevicePane from '@/components/common/profile/ProfileDevicePane.vue'
import { i18n } from '@/i18n'

const deviceId = '8bbfd042-135b-42a6-ada1-3ff31ddaf388'
const mounted: Array<() => void> = []

function render(loadDevices?: InstanceType<typeof ProfileDevicePane>['$props']['loadDevices']) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({
    render: () => h(ProfileDevicePane, { loadDevices }),
  })
  app.use(i18n)
  app.mount(host)
  mounted.push(() => { app.unmount(); host.remove() })
  return host
}

afterEach(() => {
  mounted.splice(0).forEach(unmount => unmount())
  vi.unstubAllGlobals()
})

it('展示同账号的桌面端和浏览器，并在切换账号后清掉旧列表', async () => {
  const last_seen_at = '2026-12-06T07:21:00.000Z'
  const loadDevices = vi.fn().mockResolvedValueOnce({
    total: 2, page: 1, page_size: 50,
    items: [
      { client: 'desktop', device_id: deviceId, platform: 'darwin', current: true, last_seen_at },
      { client: 'web', device_id: null, current: false, last_seen_at },
    ],
  }).mockResolvedValueOnce({ localDevice: { device_id: deviceId, platform: 'darwin' } })
  const host = render(loadDevices)

  await vi.waitFor(() => expect(host.querySelectorAll('li')).toHaveLength(2))
  expect(host.querySelector('li code')?.textContent).toBe(deviceId)
  expect(host.querySelector('li')?.textContent).toContain('macOS')
  expect(host.querySelectorAll('li .device-current')).toHaveLength(1)
  expect(host.querySelectorAll('time')).toHaveLength(2)

  window.dispatchEvent(new Event('gugu-chat-models-changed'))
  await vi.waitFor(() => expect(host.querySelectorAll('li')).toHaveLength(1))
  expect(host.querySelector('li code')?.textContent).toBe(deviceId)
  expect(host.querySelector('time')).toBeNull()
})

it('Web 页面从设备接口读取列表，翻页后显示该页的设备', async () => {
  const last_seen_at = '2026-12-06T07:21:00.000Z'
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({
      total: 51, page: 1, page_size: 50,
      items: [{ client: 'web', device_id: null, current: true, last_seen_at }],
    }))
    .mockResolvedValueOnce(Response.json({
      total: 51, page: 2, page_size: 50,
      items: [{ client: 'desktop', device_id: deviceId, platform: 'darwin', current: false, last_seen_at }],
    }))
  vi.stubGlobal('fetch', fetch)
  const host = render()

  await vi.waitFor(() => expect(host.querySelector('footer')?.textContent).toContain('1 / 2'))
  expect(host.querySelector('.device-current')).not.toBeNull()
  host.querySelector<HTMLButtonElement>('footer button:last-child')?.click()
  await vi.waitFor(() => expect(host.querySelector('footer')?.textContent).toContain('2 / 2'))
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/auth/online-devices?page=1', '/api/v1/auth/online-devices?page=2',
  ])
  expect(host.querySelector('li code')?.textContent).toBe(deviceId)
  expect(host.querySelector('.device-current')).toBeNull()
})
