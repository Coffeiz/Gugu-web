// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import VideoViewer from '@/components/common/viewers/VideoViewer.vue'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('@/components/common/icons/Icon.vue', () => ({ default: { render: () => null } }))

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function flushPromises() {
  for (let i = 0; i < 6; i += 1) await Promise.resolve()
  await nextTick()
}

it('播放闲置超过签名地址有效期的视频前刷新地址并继续播放', async () => {
  vi.useFakeTimers()
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(function (this: HTMLMediaElement) {
    queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  const refreshSrc = vi.fn().mockResolvedValue('/api/v1/files/5/stream?token=fresh')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(VideoViewer, { src: '/api/v1/files/5/stream?token=old', refreshSrc })
  cleanup = () => { app.unmount(); host.remove() }
  app.mount(host)

  vi.setSystemTime(Date.now() + 9 * 60 * 1000)
  host.querySelector('.vv-wrap')?.dispatchEvent(new MouseEvent('mousemove'))
  await nextTick()
  host.querySelector<HTMLButtonElement>('.vv-center-btn')?.click()
  await flushPromises()

  expect(refreshSrc).toHaveBeenCalledOnce()
  expect(host.querySelector('video')?.getAttribute('src')).toBe('/api/v1/files/5/stream?token=fresh')
  expect(play).toHaveBeenCalledOnce()
  expect(host.querySelector('.vv-error')).toBeNull()
})

it('过期视频源加载失败时自动续签，避免继续显示不可播放错误', async () => {
  vi.useFakeTimers()
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(function (this: HTMLMediaElement) {
    queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  const refreshSrc = vi.fn().mockResolvedValue('/api/v1/files/5/stream?token=fresh')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(VideoViewer, { src: '/api/v1/files/5/stream?token=old', refreshSrc })
  cleanup = () => { app.unmount(); host.remove() }
  app.mount(host)

  vi.setSystemTime(Date.now() + 9 * 60 * 1000)
  host.querySelector('video')?.dispatchEvent(new Event('error'))
  await flushPromises()

  expect(refreshSrc).toHaveBeenCalledOnce()
  expect(host.querySelector('video')?.getAttribute('src')).toBe('/api/v1/files/5/stream?token=fresh')
  expect(host.querySelector('.vv-error')).toBeNull()
})

it('用户快速暂停打断尚未完成的 play 请求时不产生未处理错误提示', async () => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockRejectedValue(new DOMException('Interrupted', 'AbortError'))
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(VideoViewer, { src: '/video.mp4' })
  cleanup = () => { app.unmount(); host.remove() }
  app.mount(host)

  host.querySelector('.vv-wrap')?.dispatchEvent(new MouseEvent('mousemove'))
  await nextTick()
  host.querySelector<HTMLButtonElement>('.vv-center-btn')?.click()
  await flushPromises()

  expect(host.querySelector('.vv-error')).toBeNull()
})

it('续签等待元数据期间切换视频时不把旧视频进度或播放状态应用到新源', async () => {
  vi.useFakeTimers()
  let resolveRefresh!: (url: string) => void
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  const refreshSrc = vi.fn(() => new Promise<string>((resolve) => { resolveRefresh = resolve }))
  const source = ref('/video-a-old.mp4')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(defineComponent({
    setup: () => () => h(VideoViewer, { src: source.value, refreshSrc }),
  }))
  cleanup = () => { app.unmount(); host.remove() }
  app.mount(host)
  const video = host.querySelector('video')!
  let currentTime = 37
  const setCurrentTime = vi.fn((value: number) => { currentTime = value })
  Object.defineProperty(video, 'currentTime', {
    configurable: true,
    get: () => currentTime,
    set: setCurrentTime,
  })
  Object.defineProperty(video, 'paused', { configurable: true, get: () => false })

  vi.setSystemTime(Date.now() + 9 * 60 * 1000)
  video.dispatchEvent(new Event('error'))
  await flushPromises()
  resolveRefresh('/video-a-fresh.mp4')
  await flushPromises()
  expect(video.getAttribute('src')).toBe('/video-a-fresh.mp4')

  source.value = '/video-b.mp4'
  await nextTick()
  video.dispatchEvent(new Event('loadedmetadata'))
  await flushPromises()

  expect(video.getAttribute('src')).toBe('/video-b.mp4')
  expect(setCurrentTime).not.toHaveBeenCalled()
  expect(play).not.toHaveBeenCalled()
})

async function mountViewer(src: string) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(VideoViewer, { src })
  app.mount(host)
  await nextTick()
  const video = host.querySelector('video') as HTMLVideoElement
  return {
    video,
    unmount: () => {
      app.unmount()
      host.remove()
    },
  }
}

it('媒体元数据就绪后恢复上次调整的音量', async () => {
  localStorage.setItem('gugu_video_volume', '0.3')
  const viewer = await mountViewer('/video-volume.mp4')
  cleanup = () => { viewer.unmount(); localStorage.clear() }

  viewer.video.dispatchEvent(new Event('loadedmetadata'))
  await flushPromises()

  expect(viewer.video.volume).toBeCloseTo(0.3)
})

it('用户调整音量后写入存储，重开窗口沿用该音量', async () => {
  localStorage.clear()
  const first = await mountViewer('/video-volume-first.mp4')
  cleanup = () => { first.unmount(); localStorage.clear() }
  first.video.dispatchEvent(new Event('loadedmetadata'))
  await flushPromises()

  first.video.volume = 0.45
  first.video.dispatchEvent(new Event('volumechange'))
  await flushPromises()
  expect(localStorage.getItem('gugu_video_volume')).toBe('0.45')

  first.unmount()
  const reopened = await mountViewer('/video-volume-second.mp4')
  reopened.video.dispatchEvent(new Event('loadedmetadata'))
  await flushPromises()

  expect(reopened.video.volume).toBeCloseTo(0.45)
  reopened.unmount()
})

it('媒体加载期间音量被重置为默认值时不会覆盖已保存音量', async () => {
  localStorage.setItem('gugu_video_volume', '0.2')
  const viewer = await mountViewer('/video-volume-reset.mp4')
  cleanup = () => { viewer.unmount(); localStorage.clear() }

  // 加载新资源时浏览器会把音量重置为默认值，这不是用户调整。
  viewer.video.volume = 1
  viewer.video.dispatchEvent(new Event('volumechange'))
  await flushPromises()
  expect(localStorage.getItem('gugu_video_volume')).toBe('0.2')

  viewer.video.dispatchEvent(new Event('loadedmetadata'))
  await flushPromises()
  expect(viewer.video.volume).toBeCloseTo(0.2)
})

it('宿主窗口进入全屏后短暂显示播放按钮，闲置后隐藏', async () => {
  vi.useFakeTimers()
  const fullscreen = ref(false)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(defineComponent({
    setup: () => () => h(VideoViewer, { src: '/video-fullscreen.mp4', fullscreen: fullscreen.value }),
  }))
  cleanup = () => { app.unmount(); host.remove() }
  app.mount(host)
  await nextTick()

  // 未移动鼠标时按钮本应隐藏。
  expect(host.querySelector('.vv-center-wrap:not(.vv-center-fade-leave-active) .vv-center-btn')).toBeNull()
  expect(host.querySelector('video')?.hasAttribute('controls')).toBe(false)

  fullscreen.value = true
  await nextTick()

  // 进入全屏不需鼠标移动即可看到居中播放按钮与自定义控制栏。
  expect(host.querySelector('.vv-center-btn')).not.toBeNull()
  expect(host.querySelector('.vv-toolbar')).not.toBeNull()

  vi.advanceTimersByTime(1500)
  await nextTick()

  // 没有鼠标活动时，全屏中央按钮随控件收起。
  expect(host.querySelector('.vv-center-wrap:not(.vv-center-fade-leave-active) .vv-center-btn')).toBeNull()
  expect(host.querySelector('video')?.hasAttribute('controls')).toBe(false)

  vi.advanceTimersByTime(10000)
  await nextTick()
  expect(host.querySelector('.vv-center-wrap:not(.vv-center-fade-leave-active) .vv-center-btn')).toBeNull()

  // 退出全屏后回到“悬停/临时亮起”的自动隐藏逻辑。
  fullscreen.value = false
  await nextTick()
  await vi.advanceTimersByTimeAsync(1600)
  await nextTick()
  expect(host.querySelector('.vv-center-wrap:not(.vv-center-fade-leave-active) .vv-center-btn')).toBeNull()
})

it('视频原生控件触发 DOM 全屏后保留原生控件，退出 DOM 全屏后恢复自动隐藏', async () => {
  vi.useFakeTimers()
  const viewer = await mountViewer('/video-dom-fullscreen.mp4')
  cleanup = () => {
    viewer.unmount()
    Reflect.deleteProperty(document, 'fullscreenElement')
  }

  expect(document.querySelector('.vv-center-btn')).toBeNull()

  Object.defineProperty(document, 'fullscreenElement', { value: viewer.video, configurable: true })
  document.dispatchEvent(new Event('fullscreenchange'))
  await nextTick()
  expect(document.querySelector('.vv-center-btn')).toBeNull()

  vi.advanceTimersByTime(3000)
  await nextTick()

  expect(document.querySelector('.vv-center-btn')).toBeNull()
  expect(viewer.video.hasAttribute('controls')).toBe(true)

  Object.defineProperty(document, 'fullscreenElement', { value: null, configurable: true })
  document.dispatchEvent(new Event('fullscreenchange'))
  await nextTick()
  await vi.advanceTimersByTimeAsync(1600)
  await nextTick()
  expect(document.querySelector('.vv-center-btn')).toBeNull()
})

it('全屏态移动鼠标后重新显示按钮，指针离开时隐藏', async () => {
  vi.useFakeTimers()
  const fullscreen = ref(false)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(defineComponent({
    setup: () => () => h(VideoViewer, { src: '/video-fullscreen-hover.mp4', fullscreen: fullscreen.value }),
  }))
  cleanup = () => { app.unmount(); host.remove() }
  app.mount(host)
  await nextTick()
  const wrap = host.querySelector('.vv-wrap') as HTMLElement

  fullscreen.value = true
  await nextTick()
  wrap.dispatchEvent(new MouseEvent('mouseenter'))
  wrap.dispatchEvent(new MouseEvent('mousemove'))
  vi.advanceTimersByTime(5000)
  await nextTick()
  expect(host.querySelector('.vv-center-wrap:not(.vv-center-fade-leave-active) .vv-center-btn')).toBeNull()
  wrap.dispatchEvent(new MouseEvent('mousemove'))
  await nextTick()
  expect(host.querySelector('.vv-center-btn')).not.toBeNull()
  expect(host.querySelector('.vv-toolbar')).not.toBeNull()

  wrap.dispatchEvent(new MouseEvent('mouseleave'))
  await nextTick()
  expect(host.querySelector('video')?.hasAttribute('controls')).toBe(false)
  expect(host.querySelector('.vv-center-wrap:not(.vv-center-fade-leave-active) .vv-center-btn')).toBeNull()

  fullscreen.value = false
  await nextTick()
  await vi.advanceTimersByTimeAsync(1600)
  await nextTick()
  expect(host.querySelector('.vv-center-wrap:not(.vv-center-fade-leave-active) .vv-center-btn')).toBeNull()
})

it('鼠标从播放器外移入时立即显示播放按钮', async () => {
  const viewer = await mountViewer('/video-hover-enter.mp4')
  cleanup = () => viewer.unmount()
  const wrap = document.querySelector('.vv-wrap') as HTMLElement

  expect(document.querySelector('.vv-center-btn')).toBeNull()
  wrap.dispatchEvent(new MouseEvent('mouseenter'))
  await nextTick()
  expect(document.querySelector('.vv-center-btn')).not.toBeNull()
})

it('底栏全屏按钮让播放器和居中播放按钮进入同一个全屏容器', async () => {
  const viewer = await mountViewer('/video.mp4')
  const player = viewer.video.parentElement!
  const requestFullscreen = vi.fn(async () => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: player })
    document.dispatchEvent(new Event('fullscreenchange'))
  })
  Object.defineProperty(player, 'requestFullscreen', { value: requestFullscreen })
  cleanup = () => {
    viewer.unmount()
    Reflect.deleteProperty(document, 'fullscreenElement')
  }

  player.querySelector<HTMLButtonElement>('.vv-toolbar [aria-label="viewerUi.enterFullscreen"]')!.click()
  await nextTick()

  expect(requestFullscreen).toHaveBeenCalledOnce()
  expect(player.querySelector('.vv-center-btn')).not.toBeNull()
  expect(player.querySelector('.vv-toolbar [aria-label="viewerUi.exitFullscreen"]')).not.toBeNull()
})


it('双击视频画面进入全屏，再双击退出', async () => {
  const viewer = await mountViewer('/video.mp4')
  const player = viewer.video.parentElement!
  const setFullscreen = (element: Element | null) => {
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: element })
    document.dispatchEvent(new Event('fullscreenchange'))
  }
  const enter = vi.fn(async () => setFullscreen(player))
  const exit = vi.fn(async () => setFullscreen(null))
  const originalExit = Object.getOwnPropertyDescriptor(document, 'exitFullscreen')
  Object.defineProperty(player, 'requestFullscreen', { value: enter })
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exit })
  cleanup = () => {
    viewer.unmount()
    Reflect.deleteProperty(document, 'fullscreenElement')
    if (originalExit) Object.defineProperty(document, 'exitFullscreen', originalExit)
    else Reflect.deleteProperty(document, 'exitFullscreen')
  }

  viewer.video.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await nextTick()
  expect(enter).toHaveBeenCalledOnce()

  viewer.video.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await nextTick()
  expect(exit).toHaveBeenCalledOnce()
})
