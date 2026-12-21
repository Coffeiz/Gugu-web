// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createHtmlPreviewDocument, inspectPreviewImages } from '@/utils/htmlPreview'

describe('HTML 文件预览文档', () => {
  it('脚本和事件处理器需授权，自定义基址和嵌套页面不引入工作区图片', () => {
    for (const markup of ['<script>void 0</script>', '<div onclick="run()"></div>'])
      expect(inspectPreviewImages(markup + '<img src="图.jpg">')?.interactive).toBe(true)
    for (const markup of ['<iframe></iframe>', '<base href="./">'])
      expect(inspectPreviewImages(markup + '<img src="图.jpg">')).toBeUndefined()
    expect(inspectPreviewImages('<img src="file:///图.jpg"><img src="/图.jpg"><img src="//example.test/a.jpg">')).toBeUndefined()
  })

  it('同页锚点在 srcdoc 中仍指向预览文档，不会解析到宿主应用路由', () => {
    const document = new DOMParser().parseFromString(
      createHtmlPreviewDocument('<nav><a href="#map">功能地图</a></nav><section id="map">内容</section>'),
      'text/html',
    )
    const link = document.querySelector<HTMLAnchorElement>('a[href="#map"]')

    expect(link?.href).toBe('about:srcdoc#map')
    expect(document.getElementById('map')?.textContent).toBe('内容')
  })

  it('隔离预览恢复滚动坐标，并仅向父窗口报告新坐标', () => {
    const document = new DOMParser().parseFromString(
      createHtmlPreviewDocument('<p>测试文档</p>', { left: 14, top: 480 }), 'text/html',
    )
    const child = Object.assign(new EventTarget(), { location: { href: 'about:srcdoc' }, scrollTo: vi.fn(), scrollX: 23, scrollY: 620 })
    const parent = { postMessage: vi.fn() }
    Function('window', 'parent', document.querySelector('script')!.textContent!)(child, parent)
    child.dispatchEvent(new Event('load'))
    expect(child.scrollTo).toHaveBeenCalledExactlyOnceWith(14, 480)
    child.dispatchEvent(new Event('scroll'))
    expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'gugu-html-preview-scroll', left: 23, top: 620,
    }, '*')
  })
  it('在隔离预览中前进和后退，并丢弃分支之后的记录', () => {
    const document = new DOMParser().parseFromString(
      createHtmlPreviewDocument('', { left: 0, top: 0 }), 'text/html',
    )
    const parent = { postMessage: vi.fn() }
    const child = Object.assign(new EventTarget(), {
      location: { href: 'about:srcdoc', replace: (url: string) => navigate(url) },
    })
    function navigate(url: string) {
      const oldURL = child.location.href
      child.location.href = url
      child.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: url }))
    }
    function traverse(direction: -1 | 1, trusted = true) {
      const event = new MessageEvent('message', { data: { type: 'gugu-html-preview-traverse', direction } })
      Object.defineProperty(event, 'source', { value: trusted ? parent : null })
      child.dispatchEvent(event)
    }
    Function('window', 'parent', document.querySelector('script')!.textContent!)(child, parent)

    navigate('about:srcdoc#one')
    navigate('about:srcdoc#two')
    traverse(-1, false)
    expect(child.location.href).toBe('about:srcdoc#two')
    traverse(-1)
    expect(child.location.href).toBe('about:srcdoc#one')
    traverse(-1)
    expect(child.location.href).toBe('about:srcdoc#')
    traverse(1)
    expect(child.location.href).toBe('about:srcdoc#one')
    navigate('about:srcdoc#branch')
    traverse(1)
    expect(child.location.href).toBe('about:srcdoc#branch')
    expect(parent.postMessage).toHaveBeenLastCalledWith({
      type: 'gugu-html-preview-history', back: true, forward: false,
    }, '*')
  })

})

it('静态副本自动嵌入图片时禁止外部样式、网络请求和表单提交', () => {
  const doc = new DOMParser().parseFromString(createHtmlPreviewDocument('<img src="data:image/png;base64,AQ==">', { left: 0, top: 0 }, true), 'text/html')
  const policy = doc.querySelector<HTMLMetaElement>('meta[http-equiv]')!.content
  expect(policy).toContain("default-src 'none'")
  expect(policy).toContain("form-action 'none'")
  expect(policy).not.toMatch(/https?:|wss?:/)
  expect(policy).toContain(`script-src 'nonce-${doc.querySelector('script')!.nonce}'`)
})
