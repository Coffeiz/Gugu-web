// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'
import { createPinia } from 'pinia'
import { i18n } from '@/i18n'
import { filesApi, pathFilesApi } from '@/services/api'
import TextViewer from '@/components/common/viewers/TextViewer.vue'

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('vue-codemirror', () => ({
  Codemirror: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    setup(props: { modelValue: string }, { emit }: { emit: (name: string, text: string) => void }) {
      return () => h('textarea', {
        value: props.modelValue,
        onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLTextAreaElement).value),
      })
    },
  },
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each(['button', 'ctrlKey', 'metaKey'] as const)('路径 Markdown 通过 %s 保存到原工作区并返回预览', async (method) => {
  const file = { directoryId: 7, relativePath: '笔记/计划.md' }
  vi.stubGlobal('fetch', vi.fn(async () => new Response('# 原始内容')))
  const save = vi.spyOn(pathFilesApi, 'saveText').mockResolvedValue({ ok: true })
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, {
    blobUrl: 'blob:fixture', ext: 'md', fileKey: JSON.stringify(file), fileContext: { workspaceFile: file },
  }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.tv-md')?.textContent).toContain('原始内容'))
    host.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.global.t('viewerUi.edit')}"]`)!.click()
    await vi.waitFor(() => expect(host.querySelector('textarea')).not.toBeNull())
    const editor = host.querySelector('textarea')!
    editor.value = '# 修改后的内容'
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    if (method === 'button') host.querySelector<HTMLButtonElement>('.tv-edit-save')!.click()
    else {
      const pressSave = () => editor.dispatchEvent(new KeyboardEvent('keydown', {
        key: 's', [method]: true, bubbles: true, cancelable: true,
      }))
      expect(pressSave()).toBe(false)
      expect(pressSave()).toBe(false)
    }
    await vi.waitFor(() => expect(host.querySelector('.tv-md')?.textContent).toContain('修改后的内容'))
    expect(save).toHaveBeenCalledExactlyOnceWith(file, '# 修改后的内容')
  } finally {
    app.unmount()
    host.remove()
  }
})

it('路径 Markdown 的相对图片通过授权目录解析并加载', async () => {
  const file = { directoryId: 7, relativePath: '笔记/计划.md' }
  const resolve = vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([
    { path: '%E5%9B%BE.png', file: { relativePath: '笔记/图.png', name: '图.png' }, folder: null },
  ])
  const fetchMock = vi.fn(async (url: string) => new Response(url === 'blob:fixture' ? '![图片](图.png)' : '合成图片', { headers: { 'Content-Type': 'image/png' } }))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:resolved-image'), revokeObjectURL: vi.fn() }))
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, {
    blobUrl: 'blob:fixture', ext: 'md', fileKey: JSON.stringify(file), fileContext: { workspaceFile: file },
  }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:resolved-image'))
    expect(resolve).toHaveBeenCalledWith(file, ['%E5%9B%BE.png'])
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('path='), expect.objectContaining({ credentials: 'include' }))
  } finally { app.unmount(); host.remove() }
})

it('Markdown 文件预览允许 HTTPS 图片并过滤外部 HTTP 图片地址', async () => {
  const sourceText = [
    '![安全徽标](https://badges.example.test/license.svg)',
    '<img alt="外部 HTTP" src="http://badges.example.test/license.svg">',
    '<img alt="响应式徽标" src="https://badges.example.test/license.svg" srcset="https://badges.example.test/license.svg 1x, https://badges.example.test/license-hd.svg 2x">',
    '<picture><source srcset="https://badges.example.test/license.svg 1x, http://badges.example.test/license-hd.svg 2x"><img alt="后备徽标" src="https://badges.example.test/license.svg"></picture>',
  ].join('\n\n')
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, { sourceText, ext: 'md', fileKey: 'badges' }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelectorAll('img')).toHaveLength(4))
    expect(host.querySelector('img[alt="安全徽标"]')?.getAttribute('src')).toBe('https://badges.example.test/license.svg')
    expect(host.querySelector('img[alt="外部 HTTP"]')?.getAttribute('src')).toBeNull()
    expect(host.querySelector('img[alt="响应式徽标"]')?.getAttribute('srcset')).toContain('https://badges.example.test/license-hd.svg 2x')
    expect(host.querySelector('picture source')?.getAttribute('srcset')).toBeNull()
    expect(host.querySelector('img[alt="后备徽标"]')?.getAttribute('src')).toBe('https://badges.example.test/license.svg')
  } finally { app.unmount(); host.remove() }
})

it('Markdown 预览为网页和邮件链接使用对应的打开入口', async () => {
  const sourceText = [
    '<a href="https://example.test">官网</a>',
    '<a href="mailto:team@example.test">联系邮箱</a>',
    '<a href="javascript:void(0)">不安全链接</a>',
  ].join(' · ')
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, { sourceText, ext: 'md', fileKey: 'external-links' }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelectorAll('a')).toHaveLength(3))
    expect(host.querySelector('a[href="https://example.test"]')?.getAttribute('target')).toBe('_blank')
    const email = host.querySelector('a[href="mailto:team@example.test"]')
    expect(email?.getAttribute('target')).toBe('gugu-contact-handler')
    expect(email?.hasAttribute('rel')).toBe(false)
    expect(host.querySelector('.tv-md a:last-child')?.hasAttribute('href')).toBe(false)
  } finally { app.unmount(); host.remove() }
})

it('路径 Markdown 相对文件链接打开解析后的文件预览', async () => {
  const file = { directoryId: 7, relativePath: '笔记/计划.md' }
  vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([
    { path: 'next.md', file: { relativePath: '笔记/next.md', name: 'next.md' }, folder: null },
  ])
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[下一篇](next.md)')))
  const host = document.createElement('div')
  document.body.appendChild(host)
  const pinia = createPinia()
  const app = createApp({ render: () => h(TextViewer, {
    blobUrl: 'blob:fixture', ext: 'md', fileKey: JSON.stringify(file), fileContext: { workspaceFile: file },
  }) })
  app.use(pinia).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('a[href="next.md"]')).not.toBeNull())
    host.querySelector<HTMLAnchorElement>('a[href="next.md"]')!.click()
    const { usePreviewStore } = await import('@/stores/preview')
    await vi.waitFor(() => expect(usePreviewStore(pinia).windows[0]?.file.workspaceFile).toEqual({ directoryId: 7, relativePath: '笔记/next.md' }))
  } finally { app.unmount(); host.remove() }
})

it('路径 Markdown 相对文件夹链接使用路径目标导航', async () => {
  const file = { directoryId: 7, relativePath: '笔记/计划.md' }
  vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([
    { path: '资料', file: null, folder: { relativePath: '笔记/资料', name: '资料' } },
  ])
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[资料](资料)')))
  const host = document.createElement('div')
  document.body.appendChild(host)
  const pinia = createPinia()
  const app = createApp({ render: () => h(TextViewer, {
    blobUrl: 'blob:fixture', ext: 'md', fileKey: JSON.stringify(file), fileContext: { workspaceFile: file },
  }) })
  app.use(pinia).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('a')).not.toBeNull())
    host.querySelector<HTMLAnchorElement>('a')!.click()
    const { useUiStore } = await import('@/stores/ui')
    await vi.waitFor(() => expect(useUiStore(pinia).pendingFileTarget).toEqual({ kind: 'folder', pathFile: { directoryId: 7, relativePath: '笔记/资料', directoryName: '' } }))
  } finally { app.unmount(); host.remove() }
})

it('不可预览的相对文件链接阻止浏览器跳转并按路径下载', async () => {
  const file = { directoryId: 7, relativePath: '笔记/计划.md' }
  vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([
    { path: 'data.bin', file: { relativePath: '笔记/data.bin', name: 'data.bin' }, folder: null },
  ])
  const download = vi.spyOn(pathFilesApi, 'download').mockResolvedValue(undefined)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[下载](data.bin)')))
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, {
    blobUrl: 'blob:fixture', ext: 'md', fileKey: JSON.stringify(file), fileContext: { workspaceFile: file },
  }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('a')).not.toBeNull())
    const event = new MouseEvent('click', { bubbles: true, cancelable: true })
    host.querySelector<HTMLAnchorElement>('a')!.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
    await vi.waitFor(() => expect(download).toHaveBeenCalledWith({ directoryId: 7, relativePath: '笔记/data.bin' }))
  } finally { app.unmount(); host.remove() }
})


it('路径预览直接解析相对链接，不再通过文件行号查找位置', async () => {
  const locate = vi.spyOn(filesApi, 'location').mockResolvedValue({ file: {} as never, folderPath: [], pathFile: { directoryId: 'personal', relativePath: '笔记/计划.md' } })
  const resolve = vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([{ path: 'next.md', file: { relativePath: '笔记/next.md', name: 'next.md' }, folder: null }])
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[下一篇](next.md)')))
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, { blobUrl: 'blob:fixture', ext: 'md', fileKey: '/personal/笔记/计划.md', fileContext: { filePath: '/personal/笔记/计划.md' } }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('a')).not.toBeNull())
    host.querySelector<HTMLAnchorElement>('a')!.click()
    await vi.waitFor(() => expect(locate).toHaveBeenCalledWith('/personal/笔记/计划.md'))
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledWith({ directoryId: 'personal', relativePath: '笔记/计划.md' }, ['next.md']))
  } finally { app.unmount(); host.remove() }
})

it('路径预览直接解析相对图片', async () => {
  const locate = vi.spyOn(filesApi, 'location').mockResolvedValue({ file: {} as never, folderPath: [], pathFile: { directoryId: 'personal', relativePath: '笔记/计划.md' } })
  const resolve = vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([{ path: 'image.png', file: { relativePath: '笔记/image.png', name: 'image.png' }, folder: null }])
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url === 'blob:fixture' ? '![图](image.png)' : '图片', { headers: { 'Content-Type': 'image/png' } })))
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:path-image'), revokeObjectURL: vi.fn() }))
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, { blobUrl: 'blob:fixture', ext: 'md', fileKey: '/personal/笔记/计划.md', fileContext: { filePath: '/personal/笔记/计划.md' } }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:path-image'))
    expect(locate).toHaveBeenCalledWith('/personal/笔记/计划.md')
    expect(resolve).toHaveBeenCalledWith({ directoryId: 'personal', relativePath: '笔记/计划.md' }, ['image.png'])
  } finally { app.unmount(); host.remove() }
})


it('Markdown 同文件换用新 blob 后保留实时滚动位置，换文件从顶部开始', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response('# ' + url.slice(5))))
  const documentUrl = ref('blob:原始内容')
  const fileKey = ref('first.md')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(TextViewer, { blobUrl: documentUrl.value, ext: 'md', fileKey: fileKey.value }) })
  app.use(createPinia()).use(i18n).mount(host)
  const scrollRoot = () => host.querySelector<HTMLElement>('.tv-scroll')!
  try {
    await vi.waitFor(() => expect(scrollRoot().textContent).toContain('原始内容'))
    scrollRoot().scrollTop = 760
    documentUrl.value = 'blob:刷新内容'
    await vi.waitFor(() => {
      expect(scrollRoot().textContent).toContain('刷新内容')
      expect(scrollRoot().scrollTop).toBe(760)
    })
    fileKey.value = 'second.md'
    documentUrl.value = 'blob:另一份文件'
    await vi.waitFor(() => {
      expect(scrollRoot().textContent).toContain('另一份文件')
      expect(scrollRoot().scrollTop).toBe(0)
    })
  } finally {
    app.unmount()
    host.remove()
  }
})

it('Markdown 预览区分换行、单空行和连续空行，保留列表、表格与代码结构', async () => {
  const source = ['甲', '乙', '  ', '丙', '', '', '丁', '', '- 第一项', '- 第二项', '',
    '|列|', '|---|', '|值|', '', '```', '一', '', '二', '```'].join('\r\n')
  vi.stubGlobal('fetch', vi.fn(async () => new Response(source)))
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, { blobUrl: 'blob:fixture', ext: 'md' }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.tv-md p br')).not.toBeNull())
    const preview = host.querySelector('.tv-md')!
    const paragraphs = preview.querySelectorAll('p')
    expect(paragraphs[0]?.nextElementSibling?.textContent).toBe('\n')
    expect(paragraphs[1]?.nextElementSibling?.textContent).toBe('\n\n')
    expect(preview.querySelectorAll('li')).toHaveLength(2)
    expect(preview.querySelector('td')?.textContent).toBe('值')
    expect(preview.querySelector('pre code')?.textContent).toBe('一\n\n二')
  } finally { app.unmount(); host.remove() }
})

it('静态 HTML 在隔离预览中显示同目录图片，重复引用只读一次，外链不经过文件库', async () => {
  const file = { directoryId: 7, relativePath: '资料/图册.html' }
  const resolve = vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([
    { path: '图.jpg', file: { relativePath: '资料/图.jpg', name: '图.jpg' }, folder: null },
  ])
  const read = vi.fn(async () => new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/jpeg' } }))
  vi.stubGlobal('fetch', read)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const host = document.createElement('div')
  const app = createApp({ render: () => h(TextViewer, {
    sourceText: '<img src="图.jpg"><img src="图.jpg"><img src="https://example.test/x.jpg">',
    ext: 'html', fileContext: { workspaceFile: file },
  }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('iframe')?.srcdoc).toContain('data:image/jpeg;base64,AQI='))
    const frame = host.querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    expect(frame.hasAttribute('credentialless')).toBe(true)
    expect(read).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: 'error' }))
    expect(frame.srcdoc).toContain("script-src 'nonce-")
    expect(frame.srcdoc).toContain('https://example.test/x.jpg')
    expect(resolve).toHaveBeenCalledExactlyOnceWith(file, ['图.jpg'])
    expect(read).toHaveBeenCalledOnce()
  } finally { app.unmount() }
})

it('桌面 HTML 经无同源权限的沙箱加载脚本，只向当前预览窗口交付文档', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  document.documentElement.dataset.desktopShell = 'true'
  const host = document.createElement('div')
  document.body.append(host)
  const sourceText = '<canvas></canvas><script>document.body.dataset.ready="true"</script>'
  const app = createApp({ render: () => h(TextViewer, { sourceText, ext: 'html' }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('iframe')?.src).toMatch(/\/html-preview\.html$/))
    const frame = host.querySelector('iframe')!
    expect(frame.hasAttribute('srcdoc')).toBe(false)
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    const port = { postMessage: vi.fn(), close: vi.fn() }
    function request(source: Window | null, origin: string) {
      window.dispatchEvent(new MessageEvent('message', {
        source, origin, ports: [port as unknown as MessagePort], data: { type: 'gugu-html-preview-ready' },
      }))
    }
    request(window, 'null')
    request(frame.contentWindow, 'https://example.test')
    expect(port.postMessage).not.toHaveBeenCalled()
    request(frame.contentWindow, 'null')
    expect(port.postMessage).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(sourceText))
  } finally {
    delete document.documentElement.dataset.desktopShell
    app.unmount()
    host.remove()
  }
})

it('桌面预览握手超时可重试，旧窗口迟到的就绪通知不能关闭新窗口的加载状态', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  document.documentElement.dataset.desktopShell = 'true'
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(TextViewer, { sourceText: '<canvas></canvas>', ext: 'html' }) })
  try {
    app.use(createPinia()).use(i18n).mount(host)
    await vi.advanceTimersByTimeAsync(0)
    const oldWindow = host.querySelector('iframe')!.contentWindow
    await vi.advanceTimersByTimeAsync(15000)
    host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click()
    await vi.advanceTimersByTimeAsync(0)
    const currentWindow = host.querySelector('iframe')!.contentWindow
    expect(currentWindow !== oldWindow).toBe(true)
    const loaded = async (source: Window | null) => {
      window.dispatchEvent(new MessageEvent('message', {
        source, origin: 'null', data: { type: 'gugu-html-preview-loaded' },
      }))
      await vi.advanceTimersByTimeAsync(0)
    }
    await loaded(oldWindow)
    expect(host.querySelector('[role="status"]')).not.toBeNull()
    await loaded(currentWindow)
    await vi.advanceTimersByTimeAsync(16000)
    expect(host.querySelector('[role="status"], [role="alert"]')).toBeNull()
  } finally {
    app.unmount()
    host.remove()
    delete document.documentElement.dataset.desktopShell
    vi.useRealTimers()
  }
})

it('交互 HTML 在确认前和取消后不读取图片，确认后保留脚本，切换文件不继承权限', async () => {
  const { useConfirmDialog } = await import('@/composables/core/useConfirmDialog')
  const dialog = useConfirmDialog()
  const file = { workspaceFile: { directoryId: 7, relativePath: '资料/交互.html' } }
  const resolve = vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([
    { path: '图.png', file: { relativePath: '资料/图.png', name: '图.png' }, folder: null },
  ])
  const read = vi.fn(async () => new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/png' } }))
  vi.stubGlobal('fetch', read)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const source = ref('<img src="图.png"><script>document.title="交互"</script>')
  const host = document.createElement('div')
  const app = createApp({ render: () => h(TextViewer, { sourceText: source.value, ext: 'html', fileContext: file }) })
  app.use(createPinia()).use(i18n).mount(host)
  const load = () => [...host.querySelectorAll('button')].find(item => item.textContent === i18n.global.t('viewerUi.localImages'))
  try {
    await vi.waitFor(() => expect(load()).toBeDefined())
    expect(resolve).not.toHaveBeenCalled()
    load()!.click()
    await vi.waitFor(() => expect(dialog.active.value).toBeTruthy())
    dialog.settle(false)
    await vi.waitFor(() => expect(load()?.disabled).toBe(false))
    expect(resolve).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
    load()!.click()
    await vi.waitFor(() => expect(dialog.active.value).toBeTruthy())
    dialog.settle(true)
    await vi.waitFor(() => expect(host.querySelector('iframe')?.srcdoc).toContain('data:image/png;base64,AQI='))
    expect(host.querySelector('iframe')?.srcdoc).toContain('document.title="交互"')
    expect(host.querySelector('iframe')?.srcdoc).not.toContain("script-src 'nonce-")
    source.value = '<img src="另一张.png" onload="run()">'
    await vi.waitFor(() => expect(load()).toBeDefined())
    expect(resolve).toHaveBeenCalledExactlyOnceWith(file.workspaceFile, ['图.png'])
    expect(read).toHaveBeenCalledOnce()
  } finally { dialog.cancelAll(); app.unmount() }
})

it('HTML 图片按路径总层级分批，过长路径、无扩展名和非图片响应不影响合法图片', async () => {
  const paths = Array.from({ length: 86 }, (_, i) => `assets/pics/${i}.png`)
  const resolve = vi.spyOn(pathFilesApi, 'resolveRelative').mockImplementation(async (_, batch) => {
    if (batch.some(path => path.length > 4096 || path.split('/').length > 64)
      || batch.reduce((sum, path) => sum + path.split('/').length, 0) > 256) throw new Error('超出批量限制')
    return batch.map(path => ({ path, file: { relativePath: path, name: path.split('/').at(-1)! }, folder: null }))
  })
  const read = vi.fn(async (url: string) => new Response('x', {
    headers: { 'Content-Type': url.includes('fake.png') ? 'text/plain' : 'image/png' },
  }))
  vi.stubGlobal('fetch', read)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  const host = document.createElement('div')
  const sourceText = [...paths, 'a/'.repeat(64) + 'x.png', 'x'.repeat(4096) + '.png', 'png', 'fake.png']
    .map(path => `<img src="${path}">`).join('')
  const app = createApp({ render: () => h(TextViewer, {
    sourceText, ext: 'html', fileContext: { workspaceFile: { directoryId: 7, relativePath: 'index.html' } },
  }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('iframe')?.srcdoc.match(/data:image\/png;base64/g)).toHaveLength(paths.length))
    expect(host.querySelector('iframe')?.srcdoc).not.toContain('data:text/plain')
    expect(resolve.mock.calls.length).toBeGreaterThan(1)
    expect(read).toHaveBeenCalledTimes(paths.length + 1)
  } finally { app.unmount() }
})

it('README 的相对 SVG 能作为图片显示，连续徽标横排且保留显式换行', async () => {
  const path = 'apps/ui/public/brand/logo-colored.svg'
  const resolve = vi.spyOn(pathFilesApi, 'resolveRelative').mockResolvedValue([
    { path, file: { relativePath: path, name: 'logo-colored.svg' }, folder: null },
  ])
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<svg xmlns="http://www.w3.org/2000/svg"/>', {
    headers: { 'Content-Type': 'image/svg+xml' },
  })))
  const badge = '[![状态](https://example.test/status)](LICENSE)'
  const sourceText = ['<div align="center">', '', `<img src="${path}" width="180">`, '',
    badge, badge, badge, badge, '', badge + '  ', badge, '', '</div>'].join('\n')
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, {
    ext: 'md', sourceText, saveSource: vi.fn(), fileContext: { workspaceFile: { directoryId: 7, relativePath: 'README.md' } },
  }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelectorAll('a img')).toHaveLength(6))
    const rows = host.querySelectorAll('p:has(a img)')
    expect(rows[0]?.querySelectorAll('br')).toHaveLength(0)
    expect(rows[1]?.querySelectorAll('br')).toHaveLength(1)
    await vi.waitFor(() => expect(host.querySelector('img')?.src).toMatch(/^data:image\/svg\+xml;base64,/))
    const src = host.querySelector('img')!.src
    host.querySelector<HTMLButtonElement>(`button[aria-label="${i18n.global.t('viewerUi.edit')}"]`)!.click()
    await vi.waitFor(() => expect(host.querySelector('textarea')).not.toBeNull())
    const editor = host.querySelector('textarea')!
    editor.value = sourceText + '\n\n新增正文'
    editor.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector<HTMLButtonElement>('.tv-edit-save')!.click()
    await vi.waitFor(() => expect(host.textContent).toContain('新增正文'))
    expect(host.querySelector('img')?.src).toBe(src)
    expect(resolve).toHaveBeenCalledTimes(1)
  } finally { app.unmount(); host.remove() }
})

it('勾选后收到相同正文的文件刷新时保留原复选框，外部修改仍更新', async () => {
  const file = { directoryId: 7, relativePath: '计划.md' }
  const url = ref('blob:first')
  const save = vi.spyOn(pathFilesApi, 'saveText').mockResolvedValue({ ok: true })
  vi.stubGlobal('fetch', vi.fn(async (src: string) =>
    new Response(src === 'blob:first' ? '- [ ] 测试' : src === 'blob:echo' ? '- [x] 测试' : '# 新内容')))
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(TextViewer, {
    ext: 'md', blobUrl: url.value, fileKey: file.relativePath, fileContext: { workspaceFile: file },
  }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    const checkbox = () => host.querySelector<HTMLInputElement>('input[type=checkbox]')
    await vi.waitFor(() => expect(checkbox()).toBeTruthy())
    const original = checkbox()!
    original.click()
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith(file, '- [x] 测试'))
    url.value = 'blob:echo'
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(checkbox()).toBe(original)
    expect(original.checked).toBe(true)
    url.value = 'blob:external'
    await vi.waitFor(() => expect(host.textContent).toContain('新内容'))
  } finally { app.unmount(); host.remove() }
})

it('原生 HTML 和 Markdown 表格分别滚动，不把后续正文放进滚动区', async () => {
  const sourceText = '<table><tr><td width="33%">项目</td><td>文件</td></tr></table>\n\n|名称|\n|---|\n|笔记|\n\n后续正文'
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp({ render: () => h(TextViewer, { sourceText, ext: 'md', fileKey: 'tables' }) })
  app.use(createPinia()).use(i18n).mount(host)
  try {
    await vi.waitFor(() => {
      const tables = Array.from(host.querySelectorAll('table'))
      expect(tables).toHaveLength(2)
      const regions = tables.map(table => table.parentElement!)
      expect(regions[0]).not.toBe(regions[1])
      for (const region of regions) {
        expect(region.classList.contains('md-table-scroll')).toBe(true)
        expect(region.textContent).not.toContain('后续正文')
      }
    })
  } finally { app.unmount(); host.remove() }
})
