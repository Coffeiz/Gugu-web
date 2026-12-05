// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import desktopHtml from '../../desktop.html?raw'
import { notifyDesktopWindowPainted } from '@desktop/windowPresentation'

const mountDesktop = vi.hoisted(() => vi.fn())
vi.mock('@desktop/main', () => ({ mountDesktop }))

beforeEach(() => {
  vi.resetModules()
  mountDesktop.mockReset()
})

afterEach(() => {
  document.body.replaceChildren()
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

it('独立项目启动失败时显示重试，保留同一个骨架关闭按钮', async () => {
  mountDesktop.mockRejectedValueOnce(new Error('合成启动故障'))
  const painted = vi.fn()
  vi.stubGlobal('guguDesktopBootPainted', painted)
  history.replaceState(null, '', '/desktop.html?projectWindow=3#project-boot')
  const parsed = new DOMParser().parseFromString(desktopHtml, 'text/html')
  document.body.append(parsed.getElementById('app')!)
  const close = document.querySelector<HTMLButtonElement>('#project-boot-close')
  expect(close?.getAttribute('aria-label')).toBe('关闭项目窗口')

  await import('@desktop/bootstrap')

  await vi.waitFor(() => {
    expect(document.querySelector('#project-boot [role="alert"]')?.textContent).toContain('项目窗口启动未完成')
  })
  expect(document.querySelector('#project-boot-feedback button')?.textContent).toBe('重新加载')
  expect(document.querySelector('#project-boot-close')).toBe(close)
  await vi.waitFor(() => expect(painted).toHaveBeenCalledOnce())
})

it('独立窗口在内容绘制后通知桌面宿主', () => {
  const painted = vi.fn()
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('guguDesktopBootPainted', painted)
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))

  notifyDesktopWindowPainted()
  expect(frames).toHaveLength(1)
  frames.shift()!(0)
  expect(painted).not.toHaveBeenCalled()
  frames.shift()!(16)
  expect(painted).toHaveBeenCalledOnce()
})
