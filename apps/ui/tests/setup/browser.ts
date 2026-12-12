import { beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

// jsdom 不实现布局观察；几何行为用例可在自己的夹具中覆盖。
beforeEach(() => {
  setActivePinia(createPinia())
  if (typeof window !== 'undefined' && typeof ResizeObserver === 'undefined') {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
  }
})

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList => ({
      matches: false, media: query, onchange: null,
      addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
      dispatchEvent: () => true,
    }),
  })
}
