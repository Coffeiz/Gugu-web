import { createApp, h } from 'vue'
import { expect, it, vi } from 'vitest'
import type { DesktopAgentModelCommand, DesktopAgentModelList } from '@gugu/core/desktop'
import { i18n } from '@/i18n'
import { byokApi } from '@/services/api'
import ConfirmDialog from '@/components/common/overlays/ConfirmDialog.vue'
import BaseModal from '@/components/common/overlays/BaseModal.vue'
import ProfileByokPane from '@/components/common/profile/ProfileByokPane.vue'
import DesktopAgentModel from '../../src/desktop/account/DesktopAgentModel.vue'

it.each(['Web', '桌面', '新手引导'] as const)('%s 添加模型在独立弹窗中打开和取消', async surface => {
  vi.spyOn(byokApi, 'list').mockResolvedValue({ enabled: true, items: [] })
  const create = vi.spyOn(byokApi, 'create')
  const closeParent = vi.fn()
  const invoke = vi.fn(async (_command: DesktopAgentModelCommand) => ({ ok: true, result: { defaultId: null, items: [] } }))
  if (surface === '桌面') vi.stubGlobal('guguDesktop', { agentModel: invoke })
  const host = document.createElement('div')
  document.body.append(host)
  const onboarding = surface === '新手引导'
  const app = createApp({ render: () => h(BaseModal, { show: true, onClose: closeParent },
    () => surface === '桌面' ? h(DesktopAgentModel) : h(ProfileByokPane, { onboarding, compact: onboarding, capability: 'llm' })) }).use(i18n)
  app.mount(host)
  try {
    const add = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>('.byok-group-heading button')
      expect(button).toBeInstanceOf(HTMLButtonElement)
      return button!
    })
    add.click()
    const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]')
    await vi.waitFor(() => expect(dialog()?.querySelector('input[type="password"]')).toBeInstanceOf(HTMLInputElement))
    expect(host.contains(dialog())).toBe(false)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await vi.waitFor(() => expect(dialog()).toBeNull())
    expect(closeParent).not.toHaveBeenCalled()
    expect(create).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'put' }))
  } finally {
    app.unmount()
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it.each(['Web', '桌面本机', '桌面云端', '桌面连接 WebHost'] as const)('%s 在通用模型区用同一个下拉框切换默认模型', async surface => {
  const preset = { provider: 'openai', apiFormat: 'openai', baseUrl: 'https://example.test/v1' }
  const localModels: DesktopAgentModelList = { defaultId: 'local-a', items: [
    { ...preset, id: 'local-a', model: '模型 A' },
    { ...preset, id: 'local-b', model: '模型 B' },
  ] }
  const cloudModels = { defaultId: 'local-a', items: [
    { id: 'local-a', model: '模型 A' }, { id: 'cloud_b', model: '模型 B' },
  ] }
  const mixedModels = { defaultId: 'web_12345678901234567890_preset_first', items: [
    { id: 'web_12345678901234567890_preset_first', model: '模型 A' }, ...localModels.items,
  ] }
  let webDefault = 1
  const selectWeb = vi.spyOn(byokApi, 'selectLlm').mockImplementation(async id => { webDefault = id ?? 0 })
  vi.spyOn(byokApi, 'list').mockImplementation(async () => ({ enabled: true, items: localModels.items.map((item, index) => ({
    ...item, id: index + 1, capability: 'llm', has_value: true, enabled: webDefault === index + 1,
  })) }))
  const invoke = vi.fn(async (command: DesktopAgentModelCommand) => {
    if (command.action === 'chat_select') cloudModels.defaultId = command.id
    if (command.action === 'chat_select') mixedModels.defaultId = command.id
    if (command.action === 'chat_list' && surface === '桌面连接 WebHost') return { ok: true, result: structuredClone(mixedModels) }
    if (command.action === 'set_default') localModels.defaultId = command.id
    const catalog = command.action === 'chat_list' && surface === '桌面云端' ? cloudModels : localModels
    return { ok: true, result: structuredClone(catalog) }
  })
  if (surface !== 'Web') vi.stubGlobal('guguDesktop', { agentModel: invoke })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => surface === 'Web' ? h(ProfileByokPane) : h(DesktopAgentModel) }).use(i18n)
  app.mount(host)
  try {
    const trigger = () => host.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.global.t('profileByokUi.defaultModel')}"]`)
    await vi.waitFor(() => expect(trigger()?.textContent).toContain('模型 A'))
    trigger()!.click()
    const option = () => [...document.querySelectorAll('.select-popup-host .popup-menu-item')]
      .find(item => item.textContent?.trim() === '模型 B')
    await vi.waitFor(() => expect(option()).toBeDefined())
    option()!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    ;(option() as HTMLButtonElement).click()
    await vi.waitFor(() => expect(trigger()?.textContent).toContain('模型 B'))
    if (surface === 'Web') expect(selectWeb).toHaveBeenCalledExactlyOnceWith(2)
    else if (surface === '桌面连接 WebHost') expect(invoke).toHaveBeenCalledWith({ action: 'chat_select', id: 'local-b' })
    else expect(invoke).toHaveBeenCalledWith(surface === '桌面云端'
      ? { action: 'chat_select', id: 'cloud_b' } : { action: 'set_default', id: 'local-b' })
  } finally {
    app.unmount()
    host.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

it('取消删除时保留模型，确认时只删除选中的条目', async () => {
  const preset = { provider: 'openai', apiFormat: 'openai', baseUrl: 'https://example.test/v1' }
  const state: DesktopAgentModelList = {
    defaultId: 'first',
    items: [
      { ...preset, model: 'first-model', id: 'first' },
      { ...preset, model: 'second-model', id: 'second' },
    ],
  }
  const invoke = vi.fn(async (command: DesktopAgentModelCommand) => {
    if (command.action === 'delete') state.items = state.items.filter(item => item.id !== command.id)
    return { ok: true, result: structuredClone(state) }
  })
  vi.stubGlobal('guguDesktop', { agentModel: invoke })

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => [h(DesktopAgentModel), h(ConfirmDialog)] }).use(i18n)
  app.mount(host)
  try {
    const removeSecond = () => host.querySelectorAll<HTMLButtonElement>('.byok-card .pm-danger-btn')[1]?.click()
    await vi.waitFor(() => expect(host.querySelectorAll('.byok-card')).toHaveLength(2))
    removeSecond()
    await vi.waitFor(() => {
      expect(host.querySelector('.confirm-dialog')?.textContent).toContain('second-model')
    })
    host.querySelector<HTMLButtonElement>('.confirm-dialog-cancel')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('.confirm-dialog')).toBeNull()
      expect(host.querySelectorAll<HTMLButtonElement>('.byok-card .pm-danger-btn')[1]?.disabled).toBe(false)
    })
    expect(invoke).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'delete' }))

    removeSecond()
    await vi.waitFor(() => expect(host.querySelector('.confirm-dialog-confirm')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.confirm-dialog-confirm')!.click()
    await vi.waitFor(() => expect(host.querySelectorAll('.byok-card')).toHaveLength(1))
    expect(host.querySelector('.byok-card')?.textContent).toContain('first-model')
    expect(invoke).toHaveBeenCalledWith({ action: 'delete', id: 'second' })
  } finally {
    app.unmount()
    host.remove()
    vi.unstubAllGlobals()
  }
})

it('在模型卡片检测三种媒体并保留未知能力的原设置', async () => {
  const item = { id: 'first', provider: 'openai', apiFormat: 'openai', baseUrl: 'https://example.test/v1', model: 'test-model', audio: true }
  const invoke = vi.fn(async (command: DesktopAgentModelCommand) => {
    if (command.action === 'probe') {
      const supported = command.dim === 'audio' ? null : command.dim === 'image'
      return { ok: true, result: { dim: command.dim, supported, detail: '' } }
    }
    const entry = command.action === 'put' ? { ...item, ...command.preset } : item
    return { ok: true, result: { items: [entry], defaultId: item.id } }
  })
  vi.stubGlobal('guguDesktop', { agentModel: invoke })
  const host = document.createElement('div')
  const app = createApp({ render: () => h(DesktopAgentModel) }).use(i18n)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.byok-card')).not.toBeNull())
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('.byok-card-actions button')]
    buttons.find(button => button.textContent === i18n.global.t('profileByokUi.probe'))!.click()
    await vi.waitFor(() => {
      expect(invoke.mock.calls.filter(([command]) => command.action === 'probe').map(([command]) => 'dim' in command && command.dim))
        .toEqual(['image', 'video', 'audio'])
      expect(invoke).toHaveBeenCalledWith({
        action: 'put', id: item.id, preset: expect.objectContaining({ apiKey: '', image: true, audio: true, video: false }),
      })
      expect(host.querySelectorAll('.byok-capability-tag')).toHaveLength(2)
    })
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
  }
})
