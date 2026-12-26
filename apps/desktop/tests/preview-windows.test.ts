import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDesktopFileService } from '../src/main/modules/files/service.js'
import { desktopPreviewBounds } from '../src/main/platform/preview-window-bounds.js'
import { beforeEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  windows: [] as Array<{ options: unknown; loaded?: string; visible: boolean; focusCount: number; sender?: unknown }>,
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
}))

vi.mock('electron', () => ({
  BrowserWindow: class {
    readonly row = { options: {}, visible: false, focusCount: 0 } as typeof state.windows[number]
    readonly webContents = { send: vi.fn() }
    private readonly listeners = new Map<string, () => void>()
    private fullscreen = false
    private pinned = false
    destroyed = false
    constructor(options: unknown) {
      this.row.options = options
      this.row.sender = this.webContents
      state.windows.push(this.row)
    }
    isDestroyed() { return this.destroyed }
    isMinimized() { return false }
    isVisible() { return this.row.visible }
    restore() {}
    focus() { this.row.focusCount++ }
    once() {}
    on(event: string, listener: () => void) { this.listeners.set(event, listener) }
    isFullScreen() { return this.fullscreen }
    isAlwaysOnTop() { return this.pinned }
    setFullScreen(enabled: boolean) {
      this.fullscreen = enabled
      this.listeners.get(enabled ? 'enter-full-screen' : 'leave-full-screen')?.()
    }
    setAlwaysOnTop(enabled: boolean) {
      this.pinned = enabled
      this.listeners.get('always-on-top-changed')?.()
    }
    async loadURL(url: string) { this.row.loaded = url }
    show() { this.row.visible = true }
    destroy() { this.destroyed = true }
  },
  ipcMain: { handle(channel: string, handler: (...args: unknown[]) => unknown) { state.handlers.set(channel, handler) } },
  screen: {
    getCursorScreenPoint: () => ({ x: -500, y: 250 }),
    getDisplayNearestPoint: () => ({ workArea: { x: -900, y: 40, width: 900, height: 760 } }),
  },
}))

vi.mock('../src/main/platform/windows.js', () => ({
  desktopWindowMaterial: () => ({}), secureWindow: vi.fn(),
  presentDesktopSecondaryWindow: async (window: { loadURL(url: string): Promise<void>; show(): void }, url: string) => {
    await window.loadURL(url)
    window.show()
  },
  trustedCaller: (event: { sender: unknown }, windows: Array<{ webContents: unknown }>) =>
    windows.some(window => window.webContents === event.sender),
  windowOptions: () => ({ webPreferences: {} }),
}))

import { secureWindow } from '../src/main/platform/windows.js'
import { registerPreviewWindows } from '../src/main/platform/preview-windows.js'
import { previewWindowChannels } from '@gugu/desktop-contracts'

beforeEach(() => { state.windows.length = 0; state.handlers.clear() })

it('Agent 可复用现有预览窗口并在重复调用时聚焦同一文件', async () => {
  const openExternalLink = vi.fn()
  const reference = vi.fn(async () => null)
  const preview = registerPreviewWindows({ mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html',
    preload: '/synthetic/preload.cjs', openExternalLink, trustsProject: () => false, reference, reveal: async () => {} })
  const file = { workspaceFile: { directoryId: 'personal' as const, relativePath: '资料/预览.png', identity: '1.2.3' },
    displayName: '预览.png', ext: 'png', mimeType: 'image/png', sizeBytes: 8 }

  await expect(preview.open(file)).resolves.toBeNull()
  expect(secureWindow).toHaveBeenCalledWith(expect.objectContaining({ webContents: state.windows[0]?.sender }), openExternalLink)
  expect(reference).toHaveBeenCalledWith({ action: 'reference', directoryId: 'personal', path: '资料/预览.png' })
  expect(state.windows).toHaveLength(1)
  expect(state.windows[0]?.loaded).toBe('gugu-desktop://app/desktop.html?filePreview=1#preview-boot')
  expect(state.windows[0]?.visible).toBe(true)

  await expect(preview.open(file)).resolves.toBeNull()
  expect(state.windows).toHaveLength(1)
  expect(state.windows[0]?.focusCount).toBe(1)
})

it('在当前屏幕上按文档类型打开竖版和横版窗口，并保持窗口完全可见', async () => {
  const preview = registerPreviewWindows({ mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html',
    preload: '/synthetic/preload.cjs', trustsProject: () => false, reference: async () => null, reveal: async () => {} })
  await preview.open({ workspaceFile: { directoryId: 'personal', relativePath: '说明.md' },
    displayName: '说明', ext: 'md' })
  await preview.openExternal({ displayName: '数据', ext: 'xlsx' }, async () => new Response(null), async () => {})
  await preview.openExternal({ displayName: '幻灯片', ext: 'pptx' }, async () => new Response(null), async () => {})
  expect(state.windows.map(({ options }) => options)).toEqual([
    expect.objectContaining({ width: 608, height: 760, x: -754, y: 40 }),
    expect.objectContaining({ width: 900, height: 550, x: -900, y: 145 }),
    expect.objectContaining({ width: 900, height: 558, x: -900, y: 141 }),
  ])
})

it('仅预览窗口可切换自己的全屏和置顶状态，并收到系统状态更新', async () => {
  const preview = registerPreviewWindows({ mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html',
    preload: '/synthetic/preload.cjs', trustsProject: () => false, reference: async () => null, reveal: async () => {} })
  for (const displayName of ['说明', '另一份说明']) {
    await preview.openExternal({ displayName, ext: 'md' }, async () => new Response(null), async () => {})
  }
  const control = state.handlers.get(previewWindowChannels.state)!
  const sender = state.windows[0]!.sender as { send: ReturnType<typeof vi.fn> }
  const event = { sender }
  await expect(control({ sender: {} }, 'pin', true)).resolves.toMatchObject({ ok: false })
  await expect(control(event, 'invalid', true)).resolves.toMatchObject({ ok: false, error: { code: 'invalid_request' } })
  await expect(control(event, 'fullscreen', true)).resolves.toEqual({ ok: true, result: { fullscreen: true, pinned: false } })
  await expect(control(event, 'pin', true)).resolves.toEqual({ ok: true, result: { fullscreen: true, pinned: true } })
  await expect(control(event, 'fullscreen', false)).resolves.toEqual({ ok: true, result: { fullscreen: false, pinned: true } })
  await expect(control(event, 'pin', false)).resolves.toEqual({ ok: true, result: { fullscreen: false, pinned: false } })
  expect(sender.send.mock.calls).toEqual([
    [previewWindowChannels.stateChanged, { fullscreen: true, pinned: false }],
    [previewWindowChannels.stateChanged, { fullscreen: true, pinned: true }],
    [previewWindowChannels.stateChanged, { fullscreen: false, pinned: true }],
    [previewWindowChannels.stateChanged, { fullscreen: false, pinned: false }],
  ])
  await expect(control({ sender: state.windows[1]!.sender }, 'read')).resolves.toEqual({
    ok: true, result: { fullscreen: false, pinned: false },
  })
})

it('预览窗口只能在文件管理器中定位自身绑定的文件', async () => {
  const revealWorkspace = vi.fn(async () => {})
  const revealExternal = vi.fn(async () => {})
  const preview = registerPreviewWindows({ mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html',
    preload: '/synthetic/preload.cjs', trustsProject: () => false, reference: async () => null, reveal: revealWorkspace })
  const target = { directoryId: 'personal' as const, relativePath: '资料/说明.md', identity: '1.2.3' }
  await preview.open({ workspaceFile: target, displayName: '说明', ext: 'md' })
  await preview.openExternal({ displayName: '库外资料', ext: 'md' }, async () => new Response(null), revealExternal)
  const reveal = state.handlers.get(previewWindowChannels.reveal)!
  await expect(reveal({ sender: {} })).resolves.toMatchObject({ ok: false })
  await expect(reveal({ sender: state.windows[0]!.sender }, '另一个文件')).resolves.toEqual({ ok: true, result: null })
  expect(revealWorkspace).toHaveBeenCalledExactlyOnceWith(target)
  expect(revealExternal).not.toHaveBeenCalled()
  await expect(reveal({ sender: state.windows[1]!.sender })).resolves.toEqual({ ok: true, result: null })
  expect(revealExternal).toHaveBeenCalledOnce()
})

it('独立 Markdown 窗口在同一工作区打开跨目录链接，并拒绝越界与未授权调用', async () => {
  const reference = vi.fn(async () => null)
  const directoryId = 'personal'
  const directory = (name: string, relativePath: string) =>
    ({ name, relativePath, kind: 'directory' as const, size: 0, mimeType: null })
  const listDirectory = vi.fn(async (_directoryId: string, path: string) => {
    if (path === '') return [directory('docs', 'docs')]
    if (path === 'docs') return [directory('architecture', 'docs/architecture')]
    if (path === 'packages/charts') return ['a.png', 'b.png'].map(name => ({
      name, relativePath: `packages/charts/${name}`, kind: 'file' as const, size: 10, mimeType: 'image/png',
    }))
    if (path === 'packages') return [directory('charts', 'packages/charts')]
    if (path === 'docs/architecture') return [{
      name: 'account-api.md', relativePath: 'docs/architecture/account-api.md',
      kind: 'file' as const, size: 10, mimeType: 'text/markdown',
    }]
    return []
  })
  const preview = registerPreviewWindows({
    mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html',
    preload: '/synthetic/preload.cjs', trustsProject: async () => false,
    reference, listDirectory, reveal: async () => {},
  })
  await preview.open({ workspaceFile: { directoryId, relativePath: 'packages/auth/README.md', identity: '1.2.3' },
    displayName: 'README.md', ext: 'md' })
  const open = state.handlers.get(previewWindowChannels.open)!
  const read = state.handlers.get(previewWindowChannels.read)!
  const sender = state.windows[0]!.sender
  const link = { relativeHref: '../../docs/architecture/account-api.md' }
  await expect(open({ sender: {} }, link)).resolves.toMatchObject({ ok: false })
  await expect(open({ sender }, { relativeHref: '../../../private.md' })).resolves.toMatchObject({ ok: false })
  expect(listDirectory).not.toHaveBeenCalled()
  await expect(open({ sender }, link)).resolves.toEqual({ ok: true, result: null })
  expect(reference).toHaveBeenCalledWith({
    action: 'reference', directoryId, path: 'packages/auth/README.md', identity: '1.2.3',
  })
  expect(listDirectory.mock.calls.map(([id]) => id)).toEqual([directoryId, directoryId, directoryId])
  await expect(read({ sender: state.windows[1]!.sender })).resolves.toMatchObject({
    ok: true, result: { workspaceFile: { directoryId, relativePath: 'docs/architecture/account-api.md' } },
  })

  listDirectory.mockClear()
  const resolveImages = state.handlers.get(previewWindowChannels.resolveImages)!
  const paths = ['../charts/a.png', '../charts/b.png', '../../../private.png', link.relativeHref]
  await expect(resolveImages({ sender: {} }, paths)).resolves.toMatchObject({ ok: false })
  await expect(resolveImages({ sender }, paths)).resolves.toEqual({ ok: true, result: [
    { path: paths[0], name: 'a.png', relativePath: 'packages/charts/a.png' },
    { path: paths[1], name: 'b.png', relativePath: 'packages/charts/b.png' },
  ] })
  expect(listDirectory.mock.calls.filter(([, path]) => path === 'packages/charts')).toHaveLength(1)

  for (const ext of ['html', 'htm', 'txt']) {
    await preview.open({ workspaceFile: { directoryId, relativePath: `packages/auth/index.${ext}` },
      displayName: `index.${ext}`, ext })
    const result = await resolveImages({ sender: state.windows.at(-1)!.sender }, paths)
    if (ext === 'txt') expect(result).toMatchObject({ ok: false })
    else expect(result).toEqual({ ok: true, result: [
      { path: paths[0], name: 'a.png', relativePath: 'packages/charts/a.png' },
      { path: paths[1], name: 'b.png', relativePath: 'packages/charts/b.png' },
    ] })
  }

})

it('聊天附件由主窗口打开独立预览，重复打开聚焦，内容令牌支持 Range', async () => {
  const sender = {}
  const attachmentId = 'a'.repeat(32)
  const pending = Promise.withResolvers<{ displayName: string; ext: string; mime: string; data: Uint8Array }>()
  const readAttachment = vi.fn(() => pending.promise)
  const preview = registerPreviewWindows({
    mainWindow: () => ({ webContents: sender }) as never,
    uiUrl: 'gugu-desktop://app/desktop.html', preload: '/synthetic/preload.cjs',
    trustsProject: async () => true, reference: async () => null, reveal: async () => {}, readAttachment,
  })
  const open = state.handlers.get(previewWindowChannels.open)!
  const read = state.handlers.get(previewWindowChannels.read)!
  const reveal = state.handlers.get(previewWindowChannels.reveal)!
  await expect(open({ sender: {} }, { attachmentId })).resolves.toMatchObject({ ok: false })
  await expect(open({ sender }, { attachmentId: '../文件' })).resolves.toMatchObject({ ok: false })
  expect(readAttachment).not.toHaveBeenCalled()

  await expect(open({ sender }, { attachmentId })).resolves.toMatchObject({ ok: true })
  expect(state.windows[0]?.visible).toBe(true)
  pending.resolve({ displayName: '聊天图片', ext: 'png', mime: 'image/png', data: Uint8Array.of(1, 2, 3) })
  expect(state.windows[0]?.loaded).toContain('filePreview=1')
  expect(readAttachment).toHaveBeenCalledExactlyOnceWith(attachmentId)
  const event = { sender: state.windows[0]!.sender }
  const reply = await read(event) as { result: { contentUrl: string; canReveal: boolean } }
  expect(reply.result.canReveal).toBe(false)
  await expect(reveal(event)).resolves.toMatchObject({ ok: false })
  const token = new URL(reply.result.contentUrl).pathname.split('/').at(-1)!
  const content = await preview.content(token, 'bytes=1-2')
  expect(content.status).toBe(206)
  expect(content.headers.get('Content-Range')).toBe('bytes 1-2/3')
  expect(Array.from(new Uint8Array(await content.arrayBuffer()))).toEqual([2, 3])

  await expect(open({ sender }, { attachmentId })).resolves.toMatchObject({ ok: true })
  expect(readAttachment).toHaveBeenCalledTimes(1)
  expect(state.windows).toHaveLength(1)
  expect(state.windows[0]?.focusCount).toBe(1)
})

it('聊天里的文件库路径解析到与文件库相同的独立预览窗口', async () => {
  const sender = {}
  const file = { workspaceFile: { directoryId: 'personal' as const, relativePath: '说明.md' }, displayName: '说明', ext: 'md' }
  const resolveLibraryPath = vi.fn(async () => ({ preview: file }))
  const preview = registerPreviewWindows({
    mainWindow: () => ({ webContents: sender }) as never,
    uiUrl: 'gugu-desktop://app/desktop.html', preload: '/synthetic/preload.cjs',
    trustsProject: async () => false, reference: async () => null, reveal: async () => {}, resolveLibraryPath,
  })
  const open = state.handlers.get(previewWindowChannels.open)!
  await expect(open({ sender }, { libraryPath: '/外部目录/说明.md' })).resolves.toMatchObject({ ok: false })
  expect(resolveLibraryPath).not.toHaveBeenCalled()
  await expect(open({ sender }, { libraryPath: '/personal/说明.md' })).resolves.toMatchObject({ ok: true })
  expect(resolveLibraryPath).toHaveBeenCalledExactlyOnceWith('/personal/说明.md')
  await preview.open(file)
  expect(state.windows).toHaveLength(1)
  expect(state.windows[0]?.focusCount).toBe(1)
})

it('受信任的聊天面板能预览附件和文件库卡片', async () => {
  const sender = {}
  const readAttachment = vi.fn(async () => ({
    displayName: '图片', ext: 'png', mime: 'image/png', data: Uint8Array.of(1),
  }))
  const resolveLibraryPath = vi.fn(async () => ({
    preview: { workspaceFile: { directoryId: 'personal' as const, relativePath: '说明.md' }, displayName: '说明', ext: 'md' },
  }))
  registerPreviewWindows({
    mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html', preload: '/synthetic/preload.cjs',
    trustsChatPanel: event => event.sender === sender, trustsProject: async () => false,
    reference: async () => null, reveal: async () => {}, readAttachment, resolveLibraryPath,
  })
  const open = state.handlers.get(previewWindowChannels.open)!
  const requests = [{ attachmentId: 'a'.repeat(32) }, { libraryPath: '/personal/说明.md' }]
  for (const request of requests) {
    await expect(open({ sender: {} }, request)).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
    await expect(open({ sender }, request)).resolves.toMatchObject({ ok: true })
  }
  expect(readAttachment).toHaveBeenCalledOnce()
  expect(resolveLibraryPath).toHaveBeenCalledOnce()
  expect(state.windows).toHaveLength(2)
})

it('文件校验延迟时先展示预览窗口，通过后才返回文件元数据和开放文件操作', async () => {
  const verification = Promise.withResolvers<null>()
  const file = { workspaceFile: { directoryId: 'personal' as const, relativePath: '说明.md' }, displayName: '说明', ext: 'md' }
  const preview = registerPreviewWindows({
    mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html', preload: '/synthetic/preload.cjs',
    trustsProject: async () => false, reference: () => verification.promise, reveal: async () => {},
  })
  const opening = preview.open(file)
  await vi.waitFor(() => expect(state.windows[0]?.visible).toBe(true))
  const event = { sender: state.windows[0]!.sender } as never
  expect(preview.trustsSelection(event)).toBe(false)
  const read = vi.fn()
  const reading = Promise.resolve(state.handlers.get(previewWindowChannels.read)!(event)).then(read)
  await opening
  expect(read).not.toHaveBeenCalled()
  verification.resolve(null)
  await reading
  expect(read).toHaveBeenCalledWith({ ok: true, result: file })
  expect(preview.trustsSelection(event)).toBe(true)
})

it('原生预览尺寸跨文件格式复用并限制在当前屏幕内', () => {
  const area = { x: 100, y: 20, width: 800, height: 660 }
  const lastSize = { width: 920, height: 510 }
  for (const ext of ['png', 'pdf', 'xlsx'])
    expect(desktopPreviewBounds({ ext }, area, lastSize)).toMatchObject({ x: 100, y: 95, width: 800, height: 510 })
})

it('独立预览窗只切换同目录的图片，定位操作跟随当前图片', async () => {
  const reference = vi.fn(async () => {})
  const reveal = vi.fn(async () => {})
  const listDirectory = vi.fn(async () => [
    { name: '2.png', relativePath: 'album/2.png', kind: 'file' as const, mimeType: 'image/png', size: 10 },
    { name: '1.png', relativePath: 'album/1.png', kind: 'file' as const, mimeType: 'image/png', size: 10 },
    { name: 'notes.txt', relativePath: 'album/notes.txt', kind: 'file' as const, mimeType: 'text/plain', size: 10 },
  ])
  const preview = registerPreviewWindows({
    mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html',
    preload: '/synthetic/preload.cjs', trustsProject: async () => false, listDirectory, reference, reveal,
  })
  await preview.open({ workspaceFile: { directoryId: 'personal', relativePath: 'album/1.png' }, displayName: '1', ext: 'png' })
  const event = { sender: state.windows[0]!.sender }
  const siblings = state.handlers.get(previewWindowChannels.siblings)!
  const read = state.handlers.get(previewWindowChannels.read)!
  await expect(siblings({ sender: {} })).resolves.toMatchObject({ ok: false })
  await expect(siblings(event)).resolves.toMatchObject({ ok: true, result: [
    { workspaceFile: { relativePath: 'album/1.png' } },
    { workspaceFile: { relativePath: 'album/2.png' } },
  ] })
  expect(listDirectory).toHaveBeenCalledWith('personal', 'album')
  await expect(read(event, 'private.png')).resolves.toMatchObject({ ok: false })
  await expect(read(event, 'album/notes.txt')).resolves.toMatchObject({ ok: false })
  await expect(read(event, 'album/2.png')).resolves.toMatchObject({
    ok: true, result: { workspaceFile: { relativePath: 'album/2.png' } },
  })
  expect(reference).toHaveBeenCalledWith(expect.objectContaining({ directoryId: 'personal', path: 'album/2.png' }))
  await state.handlers.get(previewWindowChannels.reveal)!(event)
  expect(reveal).toHaveBeenCalledWith({ directoryId: 'personal', relativePath: 'album/2.png' })
})

it('会话预览按序号切换附件与文件库图片，拒绝列表外路径', async () => {
  const image = { displayName: '示例', ext: 'png', workspaceFile: { directoryId: 'personal' as const, relativePath: '示例.png' } }
  const reveal = vi.fn(async () => {})
  const main = { sender: {} }
  registerPreviewWindows({
    mainWindow: () => undefined, trustsChatPanel: event => event.sender === main.sender,
    uiUrl: 'gugu-desktop://app/desktop.html', preload: '/synthetic/preload.cjs',
    trustsProject: async () => false, reference: async () => {}, reveal,
    resolveLibraryPath: async () => ({ preview: image }),
    readAttachment: async () => ({ displayName: '附件', ext: 'jpg', mime: 'image/jpeg', data: new Uint8Array([1]) }),
  })
  const open = state.handlers.get(previewWindowChannels.open)!
  const request = { gallery: [{ attachmentId: 'a'.repeat(32) }, { libraryPath: '/personal/示例.png' }], index: 0 }
  await expect(open({ sender: {} }, request)).resolves.toMatchObject({ ok: false })
  await expect(open(main, request)).resolves.toMatchObject({ ok: true })
  const event = { sender: state.windows[0]!.sender }
  const read = state.handlers.get(previewWindowChannels.read)!
  await expect(read(event)).resolves.toMatchObject({ ok: true, result: { gallerySize: 2, galleryIndex: 0, canReveal: false } })
  await expect(read(event, 1)).resolves.toMatchObject({ ok: true, result: { galleryIndex: 1, workspaceFile: image.workspaceFile } })
  await state.handlers.get(previewWindowChannels.reveal)!(event)
  expect(reveal).toHaveBeenCalledWith(image.workspaceFile)
  await expect(read(event, 2)).resolves.toMatchObject({ ok: false })
  await expect(read(event, '其他.png')).resolves.toMatchObject({ ok: false })
  await expect(read(event, 0)).resolves.toMatchObject({ ok: true, result: { canReveal: false } })
})

it('独立 README 窗口通过桌面文件服务解析并读取多层目录中的 SVG', async () => {
  const root = await mkdtemp(join(tmpdir(), 'preview-svg-'))
  try {
    const path = 'apps/ui/public/brand/logo-colored.svg'
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>'
    await mkdir(join(root, 'personal/apps/ui/public/brand'), { recursive: true })
    await writeFile(join(root, 'personal/README.md'), `<img src="${path}" width="180">`)
    await writeFile(join(root, 'personal', path), svg)
    const files = createDesktopFileService(root)
    const preview = registerPreviewWindows({
      mainWindow: () => undefined, uiUrl: 'gugu-desktop://app/desktop.html',
      preload: '/synthetic/preload.cjs', trustsProject: async () => false, reveal: async () => {},
      reference: command => files.execute(command),
      listDirectory: (directoryId, path) => files.execute({ action: 'list', directoryId, path }) as
        ReturnType<NonNullable<Parameters<typeof registerPreviewWindows>[0]['listDirectory']>>,
    })
    await preview.open({ workspaceFile: { directoryId: 'personal', relativePath: 'README.md' },
      displayName: 'README.md', ext: 'md' })
    const resolveImages = state.handlers.get(previewWindowChannels.resolveImages)!
    await state.handlers.get(previewWindowChannels.read)!({ sender: state.windows[0]!.sender })
    await expect(resolveImages({ sender: state.windows[0]!.sender }, [path, 'README.md'])).resolves.toEqual({
      ok: true, result: [{ path, name: 'logo-colored.svg', relativePath: path }],
    })
    const response = await files.content(new URL(`gugu-desktop://app/__local-files/content?directoryId=personal&path=${path}`), null)
    expect(response.headers.get('Content-Type')).toBe('image/svg+xml')
    expect(await response.text()).toBe(svg)
  } finally { await rm(root, { recursive: true, force: true }) }
})
