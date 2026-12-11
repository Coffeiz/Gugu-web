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
const deviceApi = { list: vi.fn(), selectCloudVoice: vi.fn(), update: vi.fn(), create: vi.fn(), testPreview: vi.fn() }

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
  deviceApi.create.mockReset()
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


it('生图固定为 H3，按所选地区测试和保存，并排在向量模型之前', async () => {
  deviceApi.create.mockResolvedValue({ id: 2 })
  await mountPane()
  const section = Array.from(root.querySelectorAll('.byok-group')).find(node =>
    node.querySelector('.byok-empty')?.textContent?.includes('未配置生图模型'))
  expect(section).toBeDefined()
  const embedding = Array.from(root.querySelectorAll('.byok-group')).find(node =>
    node.querySelector('.byok-empty')?.textContent?.includes('Embedding'))
  expect(embedding).toBeDefined()
  expect(section!.compareDocumentPosition(embedding!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  section!.querySelector<HTMLButtonElement>('.pm-style-chip')!.click()
  await nextTick()
  const dialog = document.querySelector('[role="dialog"]')!
  expect(dialog.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe('MiniMax-H3-Image')
  const keyField = dialog.querySelector('input[type=password]')!
  const modelField = dialog.querySelector('input[readonly]')!
  expect(keyField.compareDocumentPosition(modelField) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(dialog.querySelector('.provider-trigger')?.textContent).toContain('MiniMax')
  button(dialog, 'https://api.minimax.cn').click()
  await vi.waitFor(() => expect(button(document.body, 'https://api.minimax.io')).toBeDefined())
  button(document.body, 'https://api.minimax.io').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  expect(dialog.querySelector('.model-fetch-btn')).toBeNull()
  deviceApi.testPreview.mockResolvedValueOnce({ ok: true, message: 'MiniMax 凭据验证通过' })
  const input = dialog.querySelector<HTMLInputElement>('input[type=password]')!
  input.value = 'synthetic-key'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  button(dialog, '测试').click()
  await vi.waitFor(() => expect(deviceApi.testPreview).toHaveBeenCalledWith(expect.objectContaining({
    capability: 'image_generation', provider: 'minimax', api_format: 'minimax-image', base_url: 'https://api.minimax.io',
  })))
  await vi.waitFor(() => expect(dialog.textContent).toContain('MiniMax 凭据验证通过'))
  button(dialog, '保存配置').click()
  await vi.waitFor(() => expect(deviceApi.create).toHaveBeenCalledWith(expect.objectContaining({
    capability: 'image_generation', provider: 'minimax', api_format: 'minimax-image',
    model: 'MiniMax-H3-Image', base_url: 'https://api.minimax.io', value: 'synthetic-key',
  })))
})

it('已保存的 ASR 和生图模型在编辑时不显示联网搜索', async () => {
  deviceApi.list.mockResolvedValue({ items: [
    { ...model, provider: 'deepseek', api_format: 'deepseek-asr', enabled: true },
    { id: 2, capability: 'image_generation', provider: 'minimax', api_format: 'minimax-image',
      base_url: 'https://api.minimax.cn', model: 'MiniMax-H3-Image', enabled: true },
  ] })
  await mountPane()
  const sections = Array.from(root.querySelectorAll('.byok-card')).filter(card =>
    card.textContent?.includes(model.model) || card.textContent?.includes('MiniMax-H3-Image'))
  expect(sections).toHaveLength(2)
  for (const section of sections) {
    button(section, '编辑').click()
    await nextTick()
    const editor = section.parentElement?.querySelector('.byok-editor')
    expect(editor).not.toBeNull()
    expect(editor?.textContent).not.toContain('联网搜索')
  }
})
