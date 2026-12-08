// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import ProfileByokPane from '@/components/common/profile/ProfileByokPane.vue'
import { i18n } from '@/i18n'

vi.mock('@/services/api', () => ({ byokApi: {} }))

const model = { id: 1, capability: 'speech_to_text', provider: 'deepseek', model: 'synthetic-asr' }
const state = (selected: boolean, enabled = !selected) => ({
  items: [{ ...model, enabled }], cloudVoice: { selected },
})
const deviceApi = { list: vi.fn(), selectCloudVoice: vi.fn(), update: vi.fn() }

let app: ReturnType<typeof createApp>
let root: HTMLDivElement

async function mountPane() {
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(ProfileByokPane, { deviceApi })
  app.use(i18n)
  app.mount(root)
  await vi.waitFor(() => expect(root.textContent).toContain(model.model))
}

function button(container: ParentNode, label: string) {
  const match = Array.from(container.querySelectorAll('button'))
    .find(entry => entry.textContent?.trim() === label)
  if (!match) throw new Error(`未找到按钮：${label}`)
  return match
}

beforeEach(() => {
  i18n.global.locale.value = 'zh-CN'
  deviceApi.list.mockReset().mockResolvedValue(state(false))
  deviceApi.selectCloudVoice.mockReset().mockResolvedValue(undefined)
  deviceApi.update.mockReset()
})

afterEach(() => {
  app?.unmount()
  root?.remove()
})

describe('切换模型配置', () => {
  it('启用咕咕云后在列表刷新期间保留卡片，刷新成功后显示新状态', async () => {
    const refreshed = Promise.withResolvers<ReturnType<typeof state>>()
    deviceApi.list.mockResolvedValueOnce(state(false)).mockReturnValueOnce(refreshed.promise)
    await mountPane()
    const cloud = root.querySelector('.byok-cloud')!
    button(cloud, '启用').click()
    await vi.waitFor(() => expect(deviceApi.list).toHaveBeenCalledTimes(2))
    expect(root.querySelector('.byok-cloud')).toBe(cloud)
    expect(root.textContent).toContain(model.model)
    expect(button(cloud, '启用').disabled).toBe(true)

    refreshed.resolve(state(true))
    await vi.waitFor(() => expect(cloud.textContent).toContain('已启用'))
    expect(root.querySelector('.byok-cloud')).toBe(cloud)
    expect(button(root, '启用').disabled).toBe(false)
  })

  it('点击自定义模型的启用和停用按钮时发送对应操作并更新按钮名称', async () => {
    deviceApi.list.mockResolvedValueOnce(state(true))
    deviceApi.update.mockResolvedValueOnce({ ...model, enabled: true }).mockResolvedValueOnce({ ...model, enabled: false })
    await mountPane()
    button(root, '启用').click()
    await vi.waitFor(() => expect(deviceApi.update).toHaveBeenCalledWith(model.id, { enabled: true }))
    await nextTick()
    button(root, '停用').click()
    await vi.waitFor(() => expect(deviceApi.update).toHaveBeenLastCalledWith(model.id, { enabled: false }))
    await vi.waitFor(() => expect(button(root.querySelector('.byok-card-grid')!, '启用').disabled).toBe(false))
  })

  it('切换后列表刷新失败时显示错误并保留已有卡片', async () => {
    deviceApi.list.mockResolvedValueOnce(state(false)).mockRejectedValueOnce(new Error('暂时无法获取模型列表'))
    await mountPane()
    const cloud = root.querySelector('.byok-cloud')!
    button(cloud, '启用').click()

    await vi.waitFor(() => expect(root.querySelector('[role="alert"]')?.textContent).toBe('暂时无法获取模型列表'))
    expect(root.querySelector('.byok-cloud')).toBe(cloud)
    expect(root.textContent).toContain(model.model)
  })
})
