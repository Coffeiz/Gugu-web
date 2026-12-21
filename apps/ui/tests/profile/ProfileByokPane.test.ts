// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import ProfileByokPane from '@/components/common/profile/ProfileByokPane.vue'
import { hostModelsKey } from '@/components/common/profile/hostModels'
import { i18n } from '@/i18n'

vi.mock('@/services/api', () => ({ byokApi: {} }))

const model = { id: 1, capability: 'speech_to_text', provider: 'deepseek', model: 'synthetic-asr' }
const state = (selected: boolean, enabled = !selected) => ({
  items: [{ ...model, enabled }], cloudVoice: { selected },
})
const deviceApi = { capabilities: vi.fn(), list: vi.fn(), selectCloudVoice: vi.fn(), selectCloudImage: vi.fn(), update: vi.fn(), create: vi.fn(), testPreview: vi.fn(), modelsPreview: vi.fn() }

let app: ReturnType<typeof createApp>
let root: HTMLDivElement

async function mountPane(capability?: string) {
  root = document.createElement('div')
  document.body.appendChild(root)
  app = createApp(ProfileByokPane, { deviceApi, capability })
  app.use(i18n)
  app.mount(root)
  await vi.waitFor(() => expect(root.textContent).toContain(capability === 'llm' ? 'MiniMax-M4' : model.model))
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
  deviceApi.modelsPreview.mockReset()
})

afterEach(() => {
  app?.unmount()
  root?.remove()
})

describe('切换模型配置', () => {
  it('生图和语音的云端选择互不影响', async () => {
    deviceApi.list.mockResolvedValueOnce({ ...state(true), cloudImage: { selected: false } })
      .mockResolvedValueOnce({ ...state(true), cloudImage: { selected: true } })
    await mountPane()
    const image = root.querySelectorAll('.byok-cloud')[1]!
    expect(image.textContent).toContain('扣除积分')
    expect(root.textContent).not.toContain('未配置生图模型')
    button(image, '启用').click()
    await vi.waitFor(() => expect(image.textContent).toContain('已启用'))
    expect(deviceApi.selectCloudImage).toHaveBeenCalledOnce()
    expect(deviceApi.selectCloudVoice).not.toHaveBeenCalled()
  })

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

it('生图表单切换到火山方舟时清空前一供应商的密钥，并保存 Seedream 接入点', async () => {
  deviceApi.create.mockResolvedValue({ id: 2 })
  await mountPane()
  const section = Array.from(root.querySelectorAll('.byok-group')).find(node =>
    node.querySelector('.byok-empty')?.textContent?.includes('未配置生图模型'))!
  section.querySelector<HTMLButtonElement>('.pm-style-chip')!.click()
  await nextTick()
  const dialog = Array.from(document.querySelectorAll('[role="dialog"]')).at(-1)!
  const key = dialog.querySelector<HTMLInputElement>('input[type=password]')!
  key.value = 'synthetic-minimax-key'
  key.dispatchEvent(new Event('input', { bubbles: true }))
  button(dialog, 'MiniMax').click()
  await vi.waitFor(() => expect(button(document.body, '火山方舟')).toBeDefined())
  button(document.body, '火山方舟').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  await nextTick()
  expect(key.value).toBe('')
  const modelField = dialog.querySelector<HTMLInputElement>('input[aria-label^="模型 ID"]')!
  expect(modelField.value).toBe('doubao-seedream-5-5-261028')
  modelField.value = 'ep-synthetic-123'
  modelField.dispatchEvent(new Event('input', { bubbles: true }))
  key.value = 'synthetic-ark-key'
  key.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  button(dialog, '保存配置').click()
  await vi.waitFor(() => expect(deviceApi.create).toHaveBeenCalledWith(expect.objectContaining({
    capability: 'image_generation', provider: 'volcengine', api_format: 'ark-image',
    model: 'ep-synthetic-123', base_url: 'https://ark.cn-beijing.volces.com', value: 'synthetic-ark-key',
  })))
})


it('方舟表单只通过获取列表选择 API 返回的模型', async () => {
  const listed = 'doubao-seedream-5-0-flash-260915'
  deviceApi.modelsPreview.mockResolvedValue({ models: [listed, 'doubao-seedream-4-5-251128'] })
  await mountPane()
  const section = Array.from(root.querySelectorAll('.byok-group')).find(node =>
    node.querySelector('.byok-empty')?.textContent?.includes('未配置生图模型'))!
  section.querySelector<HTMLButtonElement>('.pm-style-chip')!.click()
  await nextTick()
  const dialog = Array.from(document.querySelectorAll('[role="dialog"]')).at(-1)!
  button(dialog, 'MiniMax').click()
  const openPicker = () => Array.from(document.querySelectorAll('.provider-option'))
    .findLast(node => node.textContent?.trim() === '火山方舟')
  await vi.waitFor(() => expect(openPicker()).toBeDefined())
  openPicker()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  await nextTick()
  expect(dialog.querySelectorAll('.image-generation-destination .select-popup-trigger')).toHaveLength(1)
  expect(dialog.textContent).not.toContain('Doubao-Seedream-5.5')
  const key = dialog.querySelector<HTMLInputElement>('input[type=password]')!
  key.value = 'synthetic-ark-key'
  key.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  const input = dialog.querySelector<HTMLInputElement>('input[aria-label^="模型 ID"]')!
  const picker = input.closest('.model-picker')!
  const fetch = button(picker, '获取列表')
  expect(fetch.classList.contains('model-fetch-btn')).toBe(true)
  fetch.click()
  await vi.waitFor(() => expect(deviceApi.modelsPreview).toHaveBeenCalledWith(expect.objectContaining({
    provider: 'volcengine', api_format: 'ark-image', api_key: 'synthetic-ark-key',
  })))
  const list = document.getElementById(input.getAttribute('aria-controls')!)!
  await vi.waitFor(() => expect(list.textContent).toContain('Doubao-Seedream-5.0-flash'))
  expect(button(list, 'Doubao-Seedream-4.5 · doubao-seedream-4-5-251128 · 官方已下线').disabled).toBe(true)
  expect(list.textContent).not.toContain('Doubao-Seedream-5.5')
  button(list, `Doubao-Seedream-5.0-flash · ${listed}`).click()
  await nextTick()
  expect(dialog.querySelector<HTMLInputElement>('input[aria-label^="模型 ID"]')?.value).toBe(listed)
})

it.each([true, false])('个人模型配置只保留纯开关，支持强度档位=%s', async hasLevels => {
  deviceApi.list.mockResolvedValue({ items: [model, {
    id: 2, capability: 'llm', provider: 'minimax', model: 'MiniMax-M4', api_format: 'anthropic',
    base_url: '', enabled: true, thinking: null, reasoning_effort: null,
  }] })
  deviceApi.capabilities.mockResolvedValue({
    selectable_api_formats: ['anthropic'], default_api_format: 'anthropic',
    reasoning_modes: ['disabled', 'adaptive'], supports_adaptive_thinking: true,
    reasoning_efforts: hasLevels ? ['low', 'high'] : [],
  })
  await mountPane('llm')
  const card = [...root.querySelectorAll('.byok-card')].find(item => item.textContent?.includes('MiniMax-M4'))!
  button(card, '编辑').click()
  await vi.waitFor(() => expect(deviceApi.capabilities).toHaveBeenCalled())
  await nextTick()
  expect(root.querySelector('.byok-editor')?.textContent?.includes(i18n.global.t('profileByokUi.thinkingIntensity'))).toBe(!hasLevels)
})

it('打开模型菜单使用离线供应项，手动获取成功后只显示账号模型', async () => {
  deviceApi.list.mockResolvedValue({ items: [{
    id: 2, capability: 'llm', provider: 'minimax', model: 'MiniMax-M4', api_format: 'anthropic',
    base_url: '', enabled: true, thinking: null, reasoning_effort: null,
  }] })
  deviceApi.capabilities.mockResolvedValue({
    provider: 'minimax', selectable_api_formats: ['anthropic'], default_api_format: 'anthropic',
    provider_models: ['MiniMax-M4', 'DeepSeek-Flash'],
  })
  deviceApi.modelsPreview.mockRejectedValueOnce(new Error('目录不可用')).mockResolvedValueOnce({ models: ['account-only'] })
  await mountPane('llm')
  button(root.querySelector('.byok-card')!, '编辑').click()
  await vi.waitFor(() => expect(deviceApi.capabilities).toHaveBeenCalled())
  await nextTick()
  const picker = root.querySelector('.byok-editor .model-picker')!
  const input = picker.querySelector('input')!
  input.focus()
  const options = () => [...document.querySelectorAll('[role=option]')].map(item => item.textContent)
  await vi.waitFor(() => expect(options()).toContain('DeepSeek-Flash'))
  expect(deviceApi.modelsPreview).not.toHaveBeenCalled()
  button(picker, '获取列表').click()
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toContain('目录不可用'))
  expect(options()).toContain('DeepSeek-Flash')
  button(picker, '获取列表').click()
  await vi.waitFor(() => expect(options()).toContain('account-only'))
  expect(options()).not.toContain('DeepSeek-Flash')
})

it('已连接服务器的桌面用户可在语音和生图下拉框选择预设，并保留本机模型', async () => {
  root = document.createElement('div')
  document.body.appendChild(root)
  deviceApi.list.mockResolvedValue({ enabled: true, items: [{ ...model, enabled: true, has_value: true }] })
  const select = vi.fn(async () => {})
  app = createApp(ProfileByokPane, { deviceApi })
  app.provide(hostModelsKey, {
    list: async kind => ({
      defaultId: null, items: [{ id: 'preset:demo', provider: model.provider, model: kind === 'speech_to_text' ? model.model : '服务器-' + kind }, { id: 'preset:second', provider: model.provider, model: '备用模型' }],
    }),
    select,
  })
  app.use(i18n).mount(root)
  await vi.waitFor(() => expect(root.querySelectorAll('.byok-default-model')).toHaveLength(2))
  for (const [index, kind] of ['speech_to_text', 'image_generation'].entries()) {
    const trigger = root.querySelectorAll('.byok-default-model')[index]!.querySelector('button')!
    await vi.waitFor(() => expect(trigger.disabled).toBe(false))
    trigger.click()
    await nextTick()
    const menu = await vi.waitFor(() => {
      const popup = document.querySelector('.popup-menu-host:not(.menu-pop-leave-active)')
      expect(popup?.textContent).toContain('服务器提供')
      return popup!
    })
    if (kind === 'speech_to_text') {
      expect(trigger.textContent).toContain('本机配置')
      expect(menu.textContent).toContain('本机配置')
      expect(menu.textContent).not.toContain('#2')
      expect(menu.querySelectorAll('button')).toHaveLength(3)
    }
    button(menu, kind === 'speech_to_text' ? model.model : '服务器-' + kind).click()
    await vi.waitFor(() => expect(select).toHaveBeenCalledWith(kind, 'preset:demo'))
    expect(root.textContent).toContain(model.model)
  }
})

it('单个服务器语音或生图预设复用云模型卡片，未启用时可以直接启用', async () => {
  root = document.createElement('div')
  document.body.appendChild(root)
  const select = vi.fn(async () => {})
  app = createApp(ProfileByokPane, { deviceApi })
  app.provide(hostModelsKey, {
    list: async kind => ({
      defaultId: kind === 'speech_to_text' ? 'preset:demo' : null,
      items: [{ id: 'preset:demo', provider: 'minimax', model: '服务器-' + kind }],
    }),
    select,
  })
  deviceApi.list.mockResolvedValue({ enabled: true, items: [], cloudVoice: { selected: true } })
  app.use(i18n).mount(root)
  await vi.waitFor(() => expect(root.querySelectorAll('.byok-cloud')).toHaveLength(2))
  expect(root.querySelector('.byok-default-model')).toBeNull()
  const [voice, image] = root.querySelectorAll('.byok-cloud')
  expect(voice!.textContent).toContain('已启用')
  expect(image!.textContent).toContain('服务器-image_generation')
  button(image!, '启用').click()
  await vi.waitFor(() => expect(select).toHaveBeenCalledWith('image_generation', 'preset:demo'))
})

it('桌面连接 WebHost 时区分同名管理员预设与账号个人模型，不误标为本机', async () => {
  root = document.createElement('div')
  document.body.appendChild(root)
  const prefix = 'web_0123456789abcdef0123_'
  const items = ['preset_demo', '12'].map(id => ({ id: prefix + id, provider: 'minimax', model: '同名模型' }))
  app = createApp(ProfileByokPane, { deviceApi, capability: 'llm', defaultModelCatalog: { items, defaultId: prefix + '12' } })
  app.use(i18n).mount(root)
  await vi.waitFor(() => expect(root.querySelector('.byok-empty')).not.toBeNull())
  const trigger = await vi.waitFor(() => button(root, '同名模型 · WebHost · 个人配置'))
  trigger.click()
  await nextTick()
  const menu = document.querySelector('.popup-menu-host')!
  expect(menu.textContent).toContain('WebHost · 管理员预设')
  expect(menu.textContent).toContain('WebHost · 个人配置')
  expect(menu.textContent).not.toMatch(/本机配置|#2/)
})
