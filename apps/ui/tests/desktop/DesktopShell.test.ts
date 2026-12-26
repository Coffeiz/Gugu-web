// @vitest-environment jsdom
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n'
import { mailAccessKey } from '@/api/mail'
import { desktopMailAccess } from '@desktop/mail/access'
import { scheduleAccessKey } from '@/services/scheduleAccess'
import { mindAccessKey } from '@/services/mindAccess'
import { desktopScheduleAccess } from '@desktop/schedules/access'
import { desktopMindAccess } from '@desktop/mind/access'
import { setUserTimezone } from '@/utils/userTimezone'
import { localDayKey } from '@/utils/dateAttribution'
import { initializeDesktopTheme } from '@/composables/core/useTheme'
import { installEnterDirective } from '@/directives/enter'
import { projectAccessKey, type ProjectAccess } from '@/api/projects'
import { localPreferencesAccessKey } from '@/services/localPreferencesAccess'
import { desktopPreferencesAccess } from '@desktop/account/preferencesAccess'
import { projectBoardMethods } from '@gugu/desktop-contracts'
import { desktopProjectAccess } from '@desktop/projects/access'
import ProjectWindow from '@desktop/projects/ProjectWindow.vue'
import { useProjectStore } from '@/stores/projects'
import { localPtyAccessKey } from '@/views/Terminals/localPtyAccess'
import DesktopShell from '@desktop/shell/index.vue'

vi.mock('@desktop/shell/components/DesktopGuguChat.vue', () => ({ default: { render: () => null } }))
vi.mock('@/views/Terminals/components/InteractivePtyTerminal.vue', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({
    props: { terminalId: String },
    setup: props => () => h('div', { 'data-test-pty': props.terminalId }),
  }) }
})

const pendingKey = 'gugu.desktop.pending-operation'
const operationId = '00000000-0000-4000-8000-000000000001'
const ok = <T>(result: T) => ({ ok: true, result })

beforeEach(() => {
  i18n.global.locale.value = 'zh-CN'
  setUserTimezone('UTC')
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})

async function mountShell(section: 'home' | 'contacts' | 'projects' | 'calendar' | 'notes' | 'canvases' | 'terminals', bridge: Record<string, unknown> | null, list?: ProjectAccess['list']) {
  vi.stubGlobal('guguDesktop', bridge && {
    appearance: async () => ok({ theme: 'light', palette: 'neutral', defaultView: section }),
    onboarding: async () => ok(null),
    calendar: async () => ok([]),
    mail: async () => ok([]),
    undoPreview: async () => ok({}),
    sandboxStatus: async () => ok({ supported: false, methods: [], checkAvailable: false }),
    ...bridge,
    appearance: async (...args: unknown[]) => {
      const result = bridge?.appearance ? await (bridge.appearance as (...args: unknown[]) => Promise<{ ok: boolean; result: Record<string, unknown> }>)(...args) : ok({ theme: 'light', palette: 'neutral', defaultView: section })
      return { ...result, result: { locale: 'zh-CN', timezone: 'UTC', ...result.result } }
    },
  })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', name: 'home', components: {} }, { path: '/dev', name: 'dev-workbench', components: {} }, { path: '/contacts', name: 'contacts', components: {} }, { path: '/projects', name: 'projects', components: {} }, { path: '/calendar', name: 'calendar', components: {} }, { path: '/notes', name: 'notes', components: {} }, { path: '/canvases', name: 'canvases', components: {} }, { path: '/terminals', name: 'terminals', components: {} }, { path: '/notifications', name: 'notifications', components: {} }] })
  await router.push({ name: section })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(DesktopShell).use(createPinia()).use(router).use(i18n)
    .provide(projectAccessKey, list ? { ...desktopProjectAccess, list } : desktopProjectAccess)
    .provide(localPreferencesAccessKey, desktopPreferencesAccess)
    .provide(mailAccessKey, desktopMailAccess)
    .provide(scheduleAccessKey, desktopScheduleAccess)
    .provide(mindAccessKey, desktopMindAccess)
    .provide(localPtyAccessKey, () => { throw new Error('测试不启动本地终端') })
  installEnterDirective(app)
  app.mount(host)

  return {
    host, router,
    cleanup() {
      app.unmount()
      host.remove()
      localStorage.removeItem(pendingKey)
      vi.unstubAllGlobals()
    },
  }
}

async function clickButton(container: ParentNode, label: string) {
  const button = await vi.waitFor(() => {
    const matched = Array.from(container.querySelectorAll('button')).find(candidate => (candidate.getAttribute('aria-label') ?? candidate.textContent?.trim()) === label)
    expect(matched?.disabled).toBe(false)
    return matched!
  })
  button.click()
}

it('启动时偏好读取失败仍进入项目页，同时显示错误', async () => {
  const { host, router, cleanup } = await mountShell('home', {
    appearance: async () => { throw new Error('预览服务未就绪') },
    clients: async () => ok([]),
  }, async () => [])
  try {
    await vi.waitFor(() => {
      expect(router.currentRoute.value.name).toBe('projects')
      expect(host.querySelector('.desktop-error')?.textContent).toContain('预览服务未就绪')
    })
  } finally {
    cleanup()
  }
})

it('离开终端页再返回时，保留所有终端、当前选择和终端视图实例', async () => {
  const { host, router, cleanup } = await mountShell('terminals', { clients: async () => ok([]) })
  const rows = () => [...host.querySelectorAll<HTMLButtonElement>('.terminal-item')]
  const ptys = () => [...host.querySelectorAll('[data-test-pty]')]
  try {
    const add = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>('.terminal-add')
      expect(button?.disabled).toBe(false)
      return button!
    })
    add.click()
    add.click()
    await nextTick()
    expect(rows()).toHaveLength(3)
    rows()[1]!.click()
    await nextTick()
    const previousRows = rows()
    const previousPtys = ptys()
    expect(previousPtys).toHaveLength(3)
    expect(previousRows[1]?.getAttribute('aria-pressed')).toBe('true')

    await router.push({ name: 'contacts' })
    await nextTick()
    expect(rows()).toHaveLength(0)
    await router.push({ name: 'terminals' })
    await nextTick()

    expect(rows()).toHaveLength(3)
    expect(rows()[1]?.getAttribute('aria-pressed')).toBe('true')
    expect(ptys()).toHaveLength(3)
    ptys().forEach((pty, index) => expect(pty).toBe(previousPtys[index]))
  } finally {
    cleanup()
  }
})

it.each([{ available: true }, { available: false }])('桌面启动恢复待确认操作，收据已存在 $available', async ({ available }) => {
  const persistedReceipt = { method: 'projects.create', result: { id: 1 } }
  const receipt = vi.fn(async (_id: string) => ok(available ? persistedReceipt : null))
  const clients = vi.fn(async () => ok([]))
  const list = vi.fn(async () => [])
  localStorage.setItem(pendingKey, operationId)
  const { host, cleanup } = await mountShell('home', { receipt, clients }, list)

  try {
    if (!available) {
      await vi.waitFor(() => expect(host.textContent).toContain('暂未找到操作收据'))
      await vi.waitFor(() => expect(clients).toHaveBeenCalledTimes(1))
      expect(receipt).toHaveBeenCalledExactlyOnceWith(operationId)
      expect(localStorage.getItem(pendingKey)).toBe(operationId)

      receipt.mockResolvedValueOnce(ok(persistedReceipt))
      const retry = [...host.querySelectorAll('button')].find(button => button.textContent?.includes('查询待确认操作'))
      expect(retry?.disabled).toBe(false)
      retry?.click()
    }

    await vi.waitFor(() => expect(host.textContent).toContain('已查询到操作收据，本地数据已刷新'))
    expect(receipt.mock.calls).toEqual(available ? [[operationId]] : [[operationId], [operationId]])
    await vi.waitFor(() => expect(clients).toHaveBeenCalledTimes(2))
    expect(list).toHaveBeenCalledTimes(2)
    expect(localStorage.getItem(pendingKey)).toBeNull()
    expect(host.textContent).not.toContain('查询待确认操作')
  } finally {
    cleanup()
  }
})


it('联系人取消编辑不写入，保存邮箱后重读本地列表', async () => {
  let rows = [{ id: 4, name: '旧联系人' }]
  const clients = vi.fn(async () => ok(rows))
  const renameClient = vi.fn(async (id: number, fields: { name: string; email?: string }) => {
    rows = [{ id, ...fields }]
    return ok(rows[0])
  })
  const { host, cleanup } = await mountShell('contacts', { clients, renameClient })
  try {
    const contacts = await vi.waitFor(() => {
      const pane = host.querySelector('#desktop-clients')
      expect(pane).not.toBeNull()
      return pane!
    })
    await clickButton(contacts, '编辑联系人')
    await clickButton(contacts, '取消')
    expect(renameClient).not.toHaveBeenCalled()
    expect(contacts.textContent).toContain('旧联系人')

    await clickButton(contacts, '编辑联系人')
    const input = await vi.waitFor(() => {
      const field = contacts.querySelector<HTMLInputElement>('input[aria-label="联系人名称"]')
      expect(field).not.toBeNull()
      return field!
    })
    input.value = '新联系人'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const email = contacts.querySelector<HTMLInputElement>('input[type="email"]')!
    email.value = 'north@example.test'
    email.dispatchEvent(new Event('input', { bubbles: true }))
    input.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

    await vi.waitFor(() => expect(contacts.textContent).toContain('新联系人'))
    expect(renameClient).toHaveBeenCalledExactlyOnceWith(4, expect.objectContaining({ name: '新联系人', email: 'north@example.test' }))
    expect(contacts.textContent).toContain('north@example.test')
    expect(clients).toHaveBeenCalledTimes(2)
  } finally {
    cleanup()
  }
})

it('联系人删除取消时不写入，确认后删除并重读本地列表', async () => {
  let rows = [{ id: 7, name: '待删除联系人' }]
  const clients = vi.fn(async () => ok(rows))
  const deleteClient = vi.fn(async () => {
    rows = []
    return ok(null)
  })
  const { host, cleanup } = await mountShell('contacts', { clients, deleteClient })
  try {
    const contacts = await vi.waitFor(() => {
      const pane = host.querySelector('#desktop-clients')
      expect(pane).not.toBeNull()
      return pane!
    })
    await clickButton(contacts, '删除联系人')
    const cancel = await vi.waitFor(() => {
      const dialog = document.querySelector('.confirm-dialog.is-danger')
      expect(dialog?.textContent).toContain('待删除联系人')
      return dialog!.querySelector<HTMLButtonElement>('.confirm-dialog-cancel')!
    })
    cancel.click()
    expect(deleteClient).not.toHaveBeenCalled()
    expect(contacts.textContent).toContain('待删除联系人')

    await vi.waitFor(() => expect(cancel.isConnected).toBe(false))
    await clickButton(contacts, '删除联系人')
    const confirmation = await vi.waitFor(() => {
      const dialog = document.querySelector('.confirm-dialog.is-danger')
      expect(dialog).not.toBeNull()
      return dialog!
    })
    await clickButton(confirmation, '删除联系人')

    await vi.waitFor(() => expect(contacts.textContent).toContain('暂无联系人'))
    expect(deleteClient).toHaveBeenCalledExactlyOnceWith(7)
    expect(clients).toHaveBeenCalledTimes(2)
  } finally {
    cleanup()
  }
})


it.each([{ uncertain: false }, { uncertain: true }])('桌面项目创建经过本机桥，结果未确认 $uncertain', async ({ uncertain }) => {
  const project = { id: 41, name: '合成桌面项目', status: 'pending', version: 1, stages: [] }
  let rows: typeof project[] = []
  const projectBoard = vi.fn(async () => ok({ items: rows, nextOffset: null }))
  const createBoardProject = vi.fn(async () => {
    if (uncertain) return { ok: false, error: { code: 'unknown_result', message: '结果未确认，请查询操作收据', operationId } }
    rows = [project]
    return ok(project)
  })
  const { host, router, cleanup } = await mountShell('projects', {
    ...Object.fromEntries(projectBoardMethods.map(method => [method, async () => ok(null)])),
    clients: async () => ok([]), projectBoard, createBoardProject,
  })
  try {
    await vi.waitFor(() => expect(projectBoard).toHaveBeenCalledWith('active', 0))
    await clickButton(host.querySelector('[aria-label="项目工具栏"]')!, i18n.global.t('common.actions.createProject'))
    const input = await vi.waitFor(() => {
      const field = document.querySelector<HTMLInputElement>('.header-name-input')
      expect(field).not.toBeNull()
      return field!
    })
    input.value = project.name
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await clickButton(document, i18n.global.t('projects.create'))

    await vi.waitFor(() => expect(createBoardProject).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: project.name }), expect.any(String),
    ))
    if (uncertain) {
      await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain(operationId))
      expect(input.value).toBe(project.name)
      expect(input.isConnected).toBe(true)
      expect(localStorage.getItem(pendingKey)).toBe(operationId)
      expect(host.textContent).toContain('查询待确认操作')
      expect(host.textContent).not.toContain(project.name)
    } else {
      await vi.waitFor(() => expect(host.textContent).toContain(project.name))
      expect(localStorage.getItem(pendingKey)).toBeNull()
      await clickButton(host, i18n.global.t('navigation.devWorkbench'))
      await clickButton(host, '刷新本地数据')
      await vi.waitFor(() => expect(projectBoard).toHaveBeenCalledTimes(2))
      await router.push({ name: 'projects' })
      await vi.waitFor(() => expect(host.textContent).toContain(project.name))
    }
    expect(createBoardProject).toHaveBeenCalledTimes(1)
  } finally {
    cleanup()
  }
})


it('桌面外观跟随系统配色模式，配色经本机桥保存后可在重启时恢复', async () => {
  const theme = document.documentElement
  const previousTheme = { theme: theme.dataset.theme, family: theme.dataset.family, palette: theme.dataset.palette }
  const previousScheme = theme.style.colorScheme
  const paletteKey = 'gugu-palette'
  const previousPalette = localStorage.getItem(paletteKey)
  let saved = { theme: 'light', palette: 'neutral', defaultView: 'home' }
  const guide = { enabled: true, current_step: 'style', completed_steps: ['locale'], dismissed: false, completed_at: null }
  const updateAppearance = vi.fn(async (patch: Partial<typeof saved>) => {
    saved = { ...saved, ...patch }
    return ok(saved)
  })
  const readOnboarding = vi.fn(async () => ok({ guide }))
  const bridge = {
    clients: async () => ok([]),
    appearance: async () => ok(saved),
    updateAppearance,
    onboarding: readOnboarding,
  }
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} })))
  initializeDesktopTheme()
  const first = await mountShell('home', bridge, async () => [])
  try {
    await vi.waitFor(() => expect(first.router.currentRoute.value.name).toBe('projects'))
    await vi.waitFor(() => expect(readOnboarding).toHaveBeenCalledOnce())
    await clickButton(first.host, i18n.global.t('navigation.devWorkbench'))
    await vi.waitFor(() => expect(first.host.textContent).toContain('引导进行中：style · 已完成 1 步。'))
    expect(theme.dataset.theme).toBe('dark')
    expect(theme.dataset.family).toBe('mono')

    await clickButton(first.host, '打开偏好设置')
    await clickButton(document, i18n.global.t('preferences.paletteNames.blue'))
    await vi.waitFor(() => expect(updateAppearance).toHaveBeenCalledExactlyOnceWith({ palette: 'blue' }))
    expect(theme.dataset.palette).toBe('blue')
  } finally {
    first.cleanup()
  }

  try {
    // 冷启动读取本机桥上的配置，覆盖临时渲染器中的其它配色。
    localStorage.setItem(paletteKey, 'red')
    const restarted = await mountShell('home', bridge, async () => [])
    try {
      await vi.waitFor(() => expect(restarted.router.currentRoute.value.name, restarted.host.textContent ?? '').toBe('projects'))
      expect(theme.dataset.palette).toBe('blue')
      expect(localStorage.getItem(paletteKey)).toBe('blue')
      expect(updateAppearance).toHaveBeenCalledTimes(1)
    } finally {
      restarted.cleanup()
    }
  } finally {
    for (const [key, value] of Object.entries(previousTheme)) {
      if (value === undefined) delete theme.dataset[key]
      else theme.dataset[key] = value
    }
    theme.style.colorScheme = previousScheme
    if (previousPalette === null) localStorage.removeItem(paletteKey)
    else localStorage.setItem(paletteKey, previousPalette)
  }
})

it('普通浏览器没有桌面桥时显示错误并结束启动忙碌状态', async () => {
  const { host, cleanup } = await mountShell('home', null, async () => [])
  try {
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toContain('请在咕咕桌面应用中打开'))
    await clickButton(host, i18n.global.t('navigation.devWorkbench'))
    await vi.waitFor(() => expect(host.textContent).toContain('无法读取引导状态'))
  } finally {
    cleanup()
  }
})

it('桌面日历使用读取的版本编辑，删除确认后可按快捷键撤销和重做', async () => {
  const original = { id: 12, title: '原活动', date: localDayKey(new Date()), version: 1, time: null, endTime: null, description: null }
  let rows = [original]
  let history: 'none' | 'deleted' | 'undone' = 'none'
  const calendar = vi.fn(async () => ok(rows))
  const updateCalendarEvent = vi.fn(async (_id: number, fields: { title: string; version: number }) => {
    const updated = { ...original, title: fields.title, version: fields.version + 1 }
    rows = [updated]
    return ok(updated)
  })
  const deleteCalendarEvent = vi.fn(async () => { rows = []; history = 'deleted'; return ok(null) })
  const undoApply = vi.fn(async () => {
    rows = [{ ...original, title: '更新活动', version: 3 }]
    history = 'undone'
    return ok({})
  })
  const undoRedo = vi.fn(async () => { rows = []; history = 'none'; return ok({}) })
  const { host, cleanup } = await mountShell('calendar', {
    calendar, updateCalendarEvent, deleteCalendarEvent, undoApply, undoRedo,
    clients: async () => ok([]),
    notes: async () => ok([]),
    scheduleTask: async (command: { action: string }) => ok(command.action === 'channels' ? { channels: ['web'] } : { tasks: [], nextBefore: null }),
    undoPreview: async () => ok({
      undo: history === 'deleted' ? { operation_id: 'delete-event', can_undo: true } : null,
      redo: history === 'undone' ? { operation_id: 'delete-event', can_redo: true } : null,
    }),
  }, async () => [])
  const event = () => host.querySelector<HTMLElement>('.sidebar-event[data-event-id="12"]')
  const shortcut = (shiftKey = false) => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey }))
  try {
    await vi.waitFor(() => expect(event()?.textContent ?? '', host.textContent ?? '').toContain(original.title))
    event()!.click()
    const name = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>('.event-form-body .popup-input')
      expect(input?.value).toBe(original.title)
      return input!
    })
    name.value = '更新活动'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    await clickButton(document.querySelector('.event-form-body')!, i18n.global.t('common.actions.save'))
    await vi.waitFor(() => expect(event()?.textContent).toContain('更新活动'))
    expect(updateCalendarEvent).toHaveBeenCalledExactlyOnceWith(12, expect.objectContaining({
      version: 1, title: '更新活动', date: original.date,
    }))

    event()!.querySelector<HTMLButtonElement>('.ev-del-btn')!.click()
    const cancel = await vi.waitFor(() => {
      const button = document.querySelector<HTMLButtonElement>('.confirm-dialog-cancel')
      expect(button).not.toBeNull()
      return button!
    })
    cancel.click()
    await vi.waitFor(() => expect(cancel.isConnected).toBe(false))
    expect(deleteCalendarEvent).not.toHaveBeenCalled()
    expect(event()?.textContent).toContain('更新活动')
    event()!.querySelector<HTMLButtonElement>('.ev-del-btn')!.click()
    await clickButton(document, i18n.global.t('calendar.deleteEvent'))
    await vi.waitFor(() => expect(event()).toBeNull())
    expect(deleteCalendarEvent).toHaveBeenCalledExactlyOnceWith(12, 2)
    await vi.waitFor(() => expect(document.querySelector('.confirm-dialog, .bm-overlay')).toBeNull())

    shortcut()
    await vi.waitFor(() => expect(event()?.textContent).toContain('更新活动'))
    expect(undoApply).toHaveBeenCalledExactlyOnceWith('desktop-calendar', 'delete-event', expect.any(String))
    shortcut(true)
    await vi.waitFor(() => expect(event()).toBeNull())
    expect(undoRedo).toHaveBeenCalledExactlyOnceWith('desktop-calendar', 'delete-event', expect.any(String))
    expect(calendar).toHaveBeenCalledTimes(3)
  } finally {
    cleanup()
  }
})

it('独立项目窗口可在主题偏好未返回时编辑，取消重命名不写入，保存使用本机读取版本', async () => {
  let row = { id: 3, name: '旧项目', version: 2, status: 'pending', stages: [], archived: false }
  const projectDetails = vi.fn(async () => ok(row))
  const updateBoardProject = vi.fn(async (_id: number, version: number, fields: { name: string }) => {
    row = { ...row, ...fields, version: version + 1 }
    return ok(row)
  })
  vi.stubGlobal('guguDesktop', {
    ...Object.fromEntries(projectBoardMethods.map(method => [method, async () => ok(null)])),
    projectDetails, updateBoardProject,
    appearance: () => new Promise(() => {}),
  })
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })))
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', name: 'project-window', components: {} }] })
  await router.push('/')
  const pinia = createPinia()
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(ProjectWindow, { projectId: 3 }).use(pinia).use(router).use(i18n)
    .provide(projectAccessKey, desktopProjectAccess)
    .provide(localPreferencesAccessKey, desktopPreferencesAccess)
  installEnterDirective(app)
  app.mount(host)

  try {
    const input = await vi.waitFor(() => {
      const field = document.querySelector<HTMLInputElement>('.header-name-input')
      expect(field?.value, host.querySelector('[role=alert]')?.textContent ?? '等待项目名称').toBe('旧项目')
      return field!
    })
    const edit = (value: string) => {
      input.focus()
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    edit('取消的项目名')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    input.blur()
    expect(input.value).toBe('旧项目')
    expect(updateBoardProject).not.toHaveBeenCalled()

    edit('新项目')
    input.blur()
    await vi.waitFor(() => expect(updateBoardProject).toHaveBeenCalledExactlyOnceWith(3, 2, { name: '新项目' }))
    const projects = useProjectStore(pinia)
    await vi.waitFor(() => expect(projects.modalProject).toMatchObject({ name: '新项目', version: 3 }))
    await projects.loadModalProject(3)
    expect(projectDetails).toHaveBeenCalledTimes(2)
    expect(input.value).toBe('新项目')
  } finally {
    app.unmount()
    host.remove()
    vi.unstubAllGlobals()
  }
})

it('桌面笔记和画布从本地历史撤销与重做，编辑区按键不发出业务请求', async () => {
  const undoPreview = vi.fn(async (context: string) => ok(context === 'desktop-mind'
    ? { undo: { operation_id: '撤销项', can_undo: true }, redo: { operation_id: '重做项', can_redo: true } }
    : {}))
  const undoApply = vi.fn(async () => ok({}))
  const undoRedo = vi.fn(async () => ok({}))
  const clients = vi.fn(async () => ok([]))
  const { host, router, cleanup } = await mountShell('notes', { clients, undoPreview, undoApply, undoRedo }, async () => [])
  try {
    await vi.waitFor(() => expect(clients, host.textContent ?? '').toHaveBeenCalled())
    await nextTick()
    expect(undoPreview).toHaveBeenCalledWith('desktop-calendar')
    const editor = host.appendChild(document.createElement('div'))
    editor.setAttribute('contenteditable', 'true')
    const child = editor.appendChild(document.createElement('span'))
    const shortcut = (key: string) => new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })
    expect(child.dispatchEvent(shortcut('z'))).toBe(true)
    expect(undoPreview).not.toHaveBeenCalledWith('desktop-mind')

    expect(host.dispatchEvent(shortcut('z'))).toBe(false)
    await vi.waitFor(() => expect(undoApply).toHaveBeenCalledExactlyOnceWith('desktop-mind', '撤销项', expect.any(String)))
    await router.push({ name: 'canvases' })
    expect(host.dispatchEvent(shortcut('y'))).toBe(false)
    await vi.waitFor(() => expect(undoRedo).toHaveBeenCalledExactlyOnceWith('desktop-mind', '重做项', expect.any(String)))
  } finally {
    cleanup()
  }
})

it('首次引导稍后再说也按当前语言播种，写入后才读取工作台', async () => {
  const guide = { enabled: true, current_step: 'locale', completed_steps: [], dismissed: false, completed_at: null, should_show: true }
  const clients = vi.fn(async () => ok([]))
  const onboarding = vi.fn(async (patch?: Record<string, unknown>) => ok({
    guide: { ...guide, ...patch, should_show: !patch?.dismissed }, seed: { pending: !patch },
  }))
  const { cleanup } = await mountShell('home', { clients, onboarding }, async () => [])
  try {
    await clickButton(document, i18n.global.t('onboardingUi.later'))
    await vi.waitFor(() => expect(onboarding).toHaveBeenCalledWith(expect.objectContaining({ exampleLocale: 'zh-CN', dismissed: true }), undefined))
    await vi.waitFor(() => expect(clients).toHaveBeenCalledOnce())
    expect(clients.mock.invocationCallOrder[0]).toBeGreaterThan(onboarding.mock.invocationCallOrder[1]!)
  } finally { cleanup() }
})

it('收到系统站内通知点击事件后打开通知中心页面', async () => {
  const { router, cleanup } = await mountShell('home', { clients: async () => ok([]) }, async () => [])
  try {
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('projects'))
    window.dispatchEvent(new Event('gugu:open-notifications'))
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('notifications'))
  } finally { cleanup() }
})

it('开发面板可以播种，取消清理不发送请求，确认后才清理', async () => {
  const onboarding = vi.fn(async () => ok({ guide: { enabled: false }, seed: { removed: 4 } }))
  const { host, cleanup } = await mountShell('home', { clients: async () => ok([]), onboarding }, async () => [])
  try {
    await clickButton(host, i18n.global.t('navigation.devWorkbench'))
    await clickButton(host, '播种示例')
    await vi.waitFor(() => expect(host.textContent).toContain('已创建示例'))
    expect(onboarding).toHaveBeenCalledWith({ exampleAction: 'seed', exampleLocale: 'zh-CN' }, undefined)
    await clickButton(host, '清理示例')
    const cancel = await vi.waitFor(() => {
      const button = document.querySelector<HTMLButtonElement>('.confirm-dialog-cancel')
      expect(button).toBeTruthy()
      return button!
    })
    cancel.click()
    await vi.waitFor(() => expect(document.querySelector('.confirm-dialog')).toBeNull())
    expect(onboarding).not.toHaveBeenCalledWith(expect.objectContaining({ exampleAction: 'clear' }), undefined)
    await clickButton(host, '清理示例')
    await vi.waitFor(() => expect(document.querySelector('.confirm-dialog')).toBeTruthy())
    await clickButton(document.querySelector('.confirm-dialog')!, '清理示例')
    await vi.waitFor(() => expect(host.textContent).toContain('已清理 4 条示例'))
  } finally { cleanup() }
})

it('桌面项目看板用 Cmd+Z 撤销删除并可重做', async () => {
  const undoPreview = vi.fn(async (context: string) => ok(context === 'desktop-projects'
    ? { undo: { operation_id: '撤销项', can_undo: true }, redo: { operation_id: '重做项', can_redo: true } }
    : {}))
  const undoApply = vi.fn(async () => ok({}))
  const undoRedo = vi.fn(async () => ok({}))
  const clients = vi.fn(async () => ok([]))
  const { host, cleanup } = await mountShell('projects', { clients, undoPreview, undoApply, undoRedo }, async () => [])
  try {
    await vi.waitFor(() => expect(clients).toHaveBeenCalled())
    await nextTick()
    // 前序用例遗留的确认弹层会挡住全局快捷键，先清掉再模拟按键。
    document.querySelectorAll('.confirm-dialog, .bm-overlay').forEach(node => node.remove())
    const shortcut = (key: string) => new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })
    expect(host.dispatchEvent(shortcut('z'))).toBe(false)
    await vi.waitFor(() => expect(undoApply).toHaveBeenCalledExactlyOnceWith('desktop-projects', '撤销项', expect.any(String)))
    expect(host.dispatchEvent(shortcut('y'))).toBe(false)
    await vi.waitFor(() => expect(undoRedo).toHaveBeenCalledExactlyOnceWith('desktop-projects', '重做项', expect.any(String)))
  } finally { cleanup() }
})
