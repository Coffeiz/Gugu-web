// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import PopupMenu from '@/components/common/overlays/PopupMenu.vue'

it.each(['top', 'bottom'] as const)('向 %s 展开的菜单按按钮中心定位，靠边时限制在视口内', async placement => {
  const host = document.createElement('div')
  const anchor = document.createElement('button')
  document.body.append(host, anchor)
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120)
  let left = 200
  anchor.getBoundingClientRect = () => new DOMRect(left, 200, 40, 30)
  const app = createApp({ render: () => h(PopupMenu, { show: true, anchor, placement }) })
  try {
    app.mount(host)
    await nextTick()
    await nextTick()
    const popup = document.querySelector<HTMLElement>('.popup-menu-host')!
    expect(popup.style.left).toBe('160px')
    left = 8
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    await nextTick()
    expect(popup.style.left).toBe('6px')
  } finally {
    app.unmount()
    host.remove()
    anchor.remove()
    width.mockRestore()
  }
})

it('父组件重渲染传入新的 style 对象引用时不会清掉已计算的定位', async () => {
  const host = document.createElement('div')
  const anchor = document.createElement('button')
  document.body.append(host, anchor)
  const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120)
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(80)
  anchor.getBoundingClientRect = () => new DOMRect(200, 300, 40, 30)
  const tick = ref(0)
  const app = createApp({ render: () => h(PopupMenu, { show: true, anchor, placement: 'top', style: { padding: tick.value ? 0 : 0 } }) })
  try {
    app.mount(host)
    await nextTick()
    await nextTick()
    const popup = document.querySelector<HTMLElement>('.popup-menu-host')!
    expect(popup.style.left).toBe('160px')
    expect(popup.style.top).toBe('212px')
    tick.value += 1
    await nextTick()
    await nextTick()
    expect(popup.style.left).toBe('160px')
    expect(popup.style.top).toBe('212px')
  } finally {
    app.unmount()
    host.remove()
    anchor.remove()
    width.mockRestore()
    height.mockRestore()
  }
})
