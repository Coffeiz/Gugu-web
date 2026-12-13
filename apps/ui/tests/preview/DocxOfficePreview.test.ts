// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'
import { i18n } from '@/i18n'
import DocxOfficePreview from '@/components/common/viewers/office/DocxOfficePreview.vue'

vi.mock('docx-preview', () => ({
  renderAsync: async (buffer: ArrayBuffer, container: HTMLElement) => {
    const wrapper = document.createElement('div')
    wrapper.className = 'docx-wrapper'
    for (let index = 1; index <= 5; index++) {
      const page = document.createElement('section')
      page.className = 'docx'
      page.textContent = `${new TextDecoder().decode(buffer)} ${index}`
      wrapper.append(page)
    }
    container.append(wrapper)
  },
}))

let app: ReturnType<typeof createApp> | undefined
let host: HTMLDivElement | undefined

afterEach(() => {
  app?.unmount()
  host?.remove()
  vi.unstubAllGlobals()
})

it('同一 Word 文档刷新时保留旧页面，更新后恢复滚动位置', async () => {
  let finishRefresh: (response: Response) => void = () => {}
  const response = (text: string) => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode(text).buffer }) as Response
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(response('旧版正文'))
    .mockImplementationOnce(() => new Promise(resolve => { finishRefresh = resolve })))
  const blobUrl = ref('blob:original')
  host = document.createElement('div')
  document.body.append(host)
  app = createApp({ render: () => h(DocxOfficePreview, { ext: 'DOCX', filePath: 'example.docx', blobUrl: blobUrl.value }) })
  app.use(i18n).mount(host)

  const viewport = host.querySelector<HTMLElement>('.office-container')!
  const content = viewport.querySelector<HTMLElement>('.office-content-surface')!
  const replace = content.replaceChildren.bind(content)
  content.replaceChildren = (...nodes) => {
    // 模拟浏览器在页面树被替换时丢弃旧滚动锚点。
    replace(...nodes)
    viewport.scrollTop = 0
  }
  await vi.waitFor(() => expect(content.textContent).toContain('旧版正文 5'))
  viewport.scrollTop = 820
  blobUrl.value = 'blob:updated'
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  expect(content.textContent).toContain('旧版正文 5')
  expect(viewport.scrollTop).toBe(820)
  viewport.scrollTop = 960
  finishRefresh(response('新版正文'))

  await vi.waitFor(() => expect(content.textContent).toContain('新版正文 5'))
  expect(viewport.scrollTop).toBe(960)
})
