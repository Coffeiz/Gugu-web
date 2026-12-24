// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import desktopHtml from '../../desktop.html?raw'
import { finishDesktopSecondaryBoot, notifyDesktopWindowPainted } from '@desktop/windowPresentation'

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
  await vi.waitFor(() => expect(painted).toHaveBeenCalled())
})

it('项目启动壳绘制后先通知开窗，无需等应用挂载', async () => {
  const mount = Promise.withResolvers<void>()
  mountDesktop.mockReturnValueOnce(mount.promise)
  const painted = vi.fn()
  vi.stubGlobal('guguDesktopBootPainted', painted)
  history.replaceState(null, '', '/desktop.html?projectWindow=3#project-boot')
  const parsed = new DOMParser().parseFromString(desktopHtml, 'text/html')
  document.body.append(parsed.getElementById('app')!)

  try {
    await import('@desktop/bootstrap')
    await vi.waitFor(() => expect(mountDesktop).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(painted).toHaveBeenCalledOnce())
    expect(document.querySelector('#project-boot [role="status"]')).not.toBeNull()
  } finally {
    mount.resolve()
  }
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

it.each([
  ['project-boot', 'project-app', 'projectWindow=3'],
  ['preview-boot', 'preview-app', 'filePreview=1'],
])('数据立即就绪时，%s 等到宿主显示才交接', async (bootId, mountId, query) => {
  const shown = Promise.withResolvers<void>()
  vi.stubGlobal('guguDesktopWaitForBootShown', () => shown.promise)
  history.replaceState(null, '', `/desktop.html?${query}#${bootId}`)
  const parsed = new DOMParser().parseFromString(desktopHtml, 'text/html')
  document.body.append(parsed.getElementById('app')!)
  const boot = document.getElementById(bootId)!
  const finished = finishDesktopSecondaryBoot()
  await Promise.resolve()
  expect(boot.isConnected).toBe(true)
  expect(boot.querySelector('[role="status"]')).not.toBeNull()
  expect(boot.querySelector('button')).not.toBeNull()
  shown.resolve()
  await finished
  expect(boot.isConnected).toBe(false)
  expect(document.getElementById(mountId)).not.toBeNull()
})

it('预览启动壳先于 Vue 挂载通知开窗，启动失败仍保留预览标题栏与关闭按钮', async () => {
  const mount = Promise.withResolvers<void>()
  mountDesktop.mockReturnValueOnce(mount.promise)
  const painted = vi.fn()
  vi.stubGlobal('guguDesktopBootPainted', painted)
  history.replaceState(null, '', '/desktop.html?filePreview=1#preview-boot')
  const parsed = new DOMParser().parseFromString(desktopHtml, 'text/html')
  document.body.append(parsed.getElementById('app')!)

  await import('@desktop/bootstrap')
  await vi.waitFor(() => expect(painted).toHaveBeenCalledOnce())
  const close = document.querySelector('#preview-boot .fpw-title .fpw-close-btn')
  expect(close?.getAttribute('aria-label')).toBe('关闭')
  expect(document.querySelector('#preview-boot .fpw-body [role="status"]')).not.toBeNull()

  mount.reject(new Error('合成启动故障'))
  await vi.waitFor(() => {
    expect(document.querySelector('#preview-boot-feedback [role="alert"]')?.textContent).toContain('文件预览启动未完成')
  })
  expect(document.querySelector('#preview-boot-close')).toBe(close)
})

it('独立窗口启动壳在挂载前按已保存主题同步 color-scheme，避免暗色模式闪白', async () => {
  const mount = Promise.withResolvers<void>()
  mountDesktop.mockReturnValueOnce(mount.promise)
  localStorage.setItem('gugu-theme', 'dark')
  document.documentElement.dataset.theme = 'light'
  document.documentElement.style.colorScheme = 'light'
  const painted = vi.fn()
  vi.stubGlobal('guguDesktopBootPainted', painted)
  history.replaceState(null, '', '/desktop.html?filePreview=1#preview-boot')
  const parsed = new DOMParser().parseFromString(desktopHtml, 'text/html')
  document.body.append(parsed.getElementById('app')!)

  try {
    await import('@desktop/bootstrap')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
  } finally {
    localStorage.removeItem('gugu-theme')
    mount.resolve()
  }
})
