import { createApp, defineComponent, h, nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n'
import PathFiles from '@/views/Files/components/PathFiles.vue'
import { pathFileAccessKey, type PathFileAccess } from '@/services/pathFileAccess'
import { pathFilesApi } from '@/services/api'
import { provideRuntime } from '@/interaction/runtime/vue'
import { runtime } from '@/interaction/runtime'
import { fileLibraryStateKeys } from '@/utils/fileLibraryState'

vi.mock('@/components/common/file-browser/RuntimeFileCard.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('@/components/common/file-browser/RuntimeFolderCard.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('@/components/common/file-browser/FileBrowserContextMenu.vue', () => ({ default: {
  props: ['show'], setup: (props, { slots }) => () => props.show ? h('div', { class: 'test-context' }, slots.default?.()) : null,
} }))
vi.mock('@/views/Files/components/ArchiveOperationDialog.vue', () => ({ default: defineComponent({
  props: ['show', 'mode'], emits: ['submit'], setup: (props, { emit }) => () => props.show
    ? h('button', { class: `submit-${props.mode}`, onClick: () => emit('submit', { name: '合成归档' }) }, '提交') : null,
}) }))

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

describe('路径文件右键归档操作', () => {
  async function renderMenu(name: string, kind: 'file' | 'directory', capabilities = true) {
    const entry = { name, kind, relativePath: name, size: 12, modifiedAt: '', identity: '1.2.3' }
    const compressArchive = vi.fn(async () => ({ relativePath: '合成归档.zip' }))
    const extractArchive = vi.fn(async () => ({ relativePath: '合成归档', skipped: 0 }))
    const access: PathFileAccess = { ...pathFilesApi, entries: async () => [entry], watchDirectoryUrl: undefined,
      ...(capabilities ? { compressArchive, extractArchive } : { compressArchive: undefined, extractArchive: undefined }) }
    const host = document.createElement('div')
    document.body.append(host)
    const app = createApp({ setup() { provideRuntime(runtime); return () => h(PathFiles, {
      directoryId: 'personal', relativePath: '资料', runtimeSurfaceId: 'archive-test', viewMode: 'grid', sortKey: 'name', sortDir: 'asc', reload: 0,
    }) } }).use(i18n).provide(pathFileAccessKey, access)
    app.mount(host)
    cleanup = () => { app.unmount(); host.remove() }
    const card = await vi.waitFor(() => {
      const element = host.querySelector<HTMLElement>('[data-path-file], [data-path-folder]')
      expect(element).not.toBeNull(); return element!
    })
    card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    await nextTick()
    return { host, card, compressArchive, extractArchive }
  }

  it.each(['data.csv-0123456789abcdef.gz', '普通.GZ', '合成.tar-0123456789abcdef.gz', '合成.tar.gz', '合成.zip'])('单击 %s 等待确认后才解压', async name => {
    const { host, card, extractArchive } = await renderMenu(name, 'file')
    card.click()
    await nextTick()
    expect(extractArchive).not.toHaveBeenCalled()
    host.querySelector<HTMLButtonElement>('.submit-extract')!.click()
    await vi.waitFor(() => expect(extractArchive).toHaveBeenCalledWith({ directoryId: 'personal', relativePath: name }, '合成归档'))
  })

  it.each([['数据.csv.gz', 'file'], ['合成.zip', 'file'], ['合成.tar.gz', 'file']] as const)('压缩包 %s 提供解压并提交路径', async (name, kind) => {
    const { host, extractArchive } = await renderMenu(name, kind)
    const button = [...host.querySelectorAll<HTMLButtonElement>('.test-context button')].find(item => item.textContent?.includes(i18n.global.t('filesViewUi.extractTo')))
    expect(button).toBeDefined(); button!.click(); await nextTick()
    host.querySelector<HTMLButtonElement>('.submit-extract')!.click()
    await vi.waitFor(() => expect(extractArchive).toHaveBeenCalledWith({ directoryId: 'personal', relativePath: name }, '合成归档'))
  })

  it.each([['合成.txt', 'file'], ['合成目录', 'directory'], ['合成.zip', 'file']] as const)('%s 可压缩且不会提供独立后缀入口', async (name, kind) => {
    const { host, compressArchive } = await renderMenu(name, kind)
    const button = [...host.querySelectorAll<HTMLButtonElement>('.test-context button')].find(item => item.textContent?.trim() === i18n.global.t('filesUi.compress'))
    expect(button).toBeDefined(); button!.click(); await nextTick()
    host.querySelector<HTMLButtonElement>('.submit-compress')!.click()
    await vi.waitFor(() => expect(compressArchive).toHaveBeenCalledWith({ directoryId: 'personal', relativePath: name }, [name], '合成归档'))
    expect(host.querySelector('[data-testid="context-change-extension"]')).toBeNull()
  })

  it.each(['合成.zip', '合成.txt'])('宿主未提供归档能力时隐藏 %s 的归档操作', async name => {
    const { host } = await renderMenu(name, 'file', false)
    const menu = host.querySelector('.test-context')!
    expect(menu.textContent).not.toContain(i18n.global.t('filesUi.compress'))
    expect(menu.textContent).not.toContain(i18n.global.t('filesViewUi.extractTo'))
  })
})

it('目录订阅触发刷新时仍能显示首次返回的文件', async () => {
  const initial = Promise.withResolvers<Awaited<ReturnType<PathFileAccess['entries']>>>()
  const refreshed = Promise.withResolvers<Awaited<ReturnType<PathFileAccess['entries']>>>()
  const entries = vi.fn<PathFileAccess['entries']>()
    .mockReturnValueOnce(initial.promise).mockReturnValue(refreshed.promise)
  const fetch = vi.spyOn(window, 'fetch').mockResolvedValue(new Response(null, { status: 204 }))
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ setup() {
    provideRuntime(runtime)
    return () => h(PathFiles, {
      directoryId: 'personal', relativePath: '资料', runtimeSurfaceId: 'initial-files-test',
      viewMode: 'grid', sortKey: 'name', sortDir: 'asc', reload: 0,
    })
  } }).use(i18n).provide(pathFileAccessKey, {
    ...pathFilesApi, entries, watchDirectoryUrl: () => '/test-directory-watch',
  } satisfies PathFileAccess)
  cleanup = () => { app.unmount(); host.remove(); fetch.mockRestore() }
  app.mount(host)
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled())
  window.dispatchEvent(new Event('focus'))
  initial.resolve([{ name: '首屏.txt', kind: 'file', relativePath: '首屏.txt', size: 1, modifiedAt: '' }])
  await vi.waitFor(() => expect(host.querySelector('[data-path-file="首屏.txt"]')).not.toBeNull())
  refreshed.resolve([{ name: '刷新.txt', kind: 'file', relativePath: '刷新.txt', size: 1, modifiedAt: '' }])
  await vi.waitFor(() => expect(host.querySelector('[data-path-file="刷新.txt"]')).not.toBeNull())
})

it.each(['desktop', 'web', 'project'] as const)('%s 列表快速连点原地展开收起，仅文件库记忆展开状态', async (surface) => {
  const rememberExpansion = surface === 'project' ? undefined : surface
  sessionStorage.removeItem(fileLibraryStateKeys.expanded)
  const folder = (relativePath: string) => ({
    name: relativePath.split('/').at(-1)!, relativePath, kind: 'directory' as const, size: 0, modifiedAt: '',
  })
  const entries = vi.fn<PathFileAccess['entries']>(async (_id, path) => {
    if (path === '资料') return [folder('资料/甲')]
    if (path === '资料/甲') return [folder('资料/甲/乙')]
    if (path === '资料/甲/乙') return [{ ...folder('资料/甲/乙/文件.txt'), kind: 'file' }]
    return [folder('其他/甲')]
  })
  const host = document.createElement('div')
  document.body.append(host)
  const openDirectory = vi.fn()
  const select = vi.fn()
  function mount(path: string) {
    const app = createApp({ setup() { provideRuntime(runtime); return () => h(PathFiles, {
      directoryId: surface === 'project' ? 'desktop:workspace' : 'personal', relativePath: path, rememberExpansion,
      runtimeSurfaceId: 'remember-tree', onOpenDirectory: openDirectory, onSelect: select,
      viewMode: 'list', sortKey: 'name', sortDir: 'asc', reload: 0,
    }) } }).use(i18n).provide(pathFileAccessKey, { ...pathFilesApi, entries, watchDirectoryUrl: undefined })
    app.mount(host)
    return app
  }
  let app = mount('资料')
  const toggle = vi.spyOn(runtime, 'runGroupToggle').mockImplementation(async options => { options.mutate() })
  vi.stubGlobal('CSS', { ...globalThis.CSS, escape: (value: string) => value })
  try {
    for (const path of ['资料/甲', '资料/甲/乙']) {
      const button = await vi.waitFor(() => {
        const row = host.querySelector<HTMLButtonElement>(`[data-path-folder="${path}"] button[aria-expanded]`)
        expect(row).not.toBeNull()
        return row!
      })
      const row = host.querySelector<HTMLElement>(`[data-path-folder="${path}"]`)!
      const name = row.querySelector<HTMLButtonElement>('.lr-filename')!
      if (path === '资料/甲') {
        name.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }))
        expect(select).toHaveBeenCalledOnce()
        expect(toggle).not.toHaveBeenCalled()
        row.click()
      } else name.click()
      await vi.waitFor(() => expect(button.getAttribute('aria-expanded')).toBe('true'))
    }
    expect(toggle).toHaveBeenCalledTimes(2)
    expect(openDirectory).not.toHaveBeenCalled()
    const nested = host.querySelector<HTMLElement>('[data-path-folder="资料/甲/乙"]')!
    nested.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click()
    await vi.waitFor(() => expect(nested.querySelector('[aria-expanded="false"]')).not.toBeNull())
    const name = nested.querySelector<HTMLButtonElement>('.lr-filename')!
    for (const detail of [1, 2]) name.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
    await vi.waitFor(() => expect(nested.querySelector('[aria-expanded="false"]:not([aria-busy])')).not.toBeNull())
    expect(openDirectory).not.toHaveBeenCalled()
    // 在展开已生效、动画尚未结束时再次点击。
    toggle.mockImplementationOnce(async options => {
      options.mutate()
      name.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }))
    })
    name.click()
    await vi.waitFor(() => expect(toggle).toHaveBeenCalledTimes(5))
    await vi.waitFor(() => expect(nested.querySelector('[aria-expanded="false"]:not([aria-busy])')).not.toBeNull())
    name.click()
    await vi.waitFor(() => expect(nested.querySelector('[aria-expanded="true"]')).not.toBeNull())
    expect(openDirectory).not.toHaveBeenCalled()
    app.unmount()
    app = mount('其他')
    await vi.waitFor(() => expect(host.querySelector('[data-path-folder="其他/甲"] button[aria-expanded="false"]')).not.toBeNull())
    app.unmount()
    app = mount('资料')
    const restored = rememberExpansion ? '[data-path-file="资料/甲/乙/文件.txt"]' : '[data-path-folder="资料/甲"] [aria-expanded="false"]'
    await vi.waitFor(() => expect(host.querySelector(restored)).not.toBeNull())
  } finally {
    toggle.mockRestore()
    vi.unstubAllGlobals()
    app.unmount()
    host.remove()
    sessionStorage.removeItem(fileLibraryStateKeys.expanded)
  }
})
