// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createHtmlPreviewDocument } from '@/utils/htmlPreview'

describe('HTML 文件预览文档', () => {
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
    const child = Object.assign(new EventTarget(), { scrollTo: vi.fn(), scrollX: 23, scrollY: 620 })
    const parent = { postMessage: vi.fn() }
    Function('window', 'parent', document.querySelector('script')!.textContent!)(child, parent)
    child.dispatchEvent(new Event('load'))
    expect(child.scrollTo).toHaveBeenCalledExactlyOnceWith(14, 480)
    child.dispatchEvent(new Event('scroll'))
    expect(parent.postMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'gugu-html-preview-scroll', left: 23, top: 620,
    }, '*')
  })
})
