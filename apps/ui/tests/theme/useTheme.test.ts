import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/services/api', () => ({ preferencesApi: { update: vi.fn().mockResolvedValue({}) } }))

function installMatchMedia(matches = false) {
  window.matchMedia = vi.fn().mockReturnValue({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }) as unknown as typeof window.matchMedia
}

describe('主题令牌状态', () => {
  afterEach(() => {
    localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.removeAttribute('data-family')
    document.documentElement.removeAttribute('data-palette')
    vi.resetModules()
  })

  it('切换主题会持久化偏好并更新根节点主题', async () => {
    installMatchMedia()
    const { useTheme, initializeTheme } = await import('@/composables/core/useTheme')
    initializeTheme()
    const theme = useTheme()

    theme.setTheme('dark')

    expect(localStorage.getItem('gugu-theme')).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
    expect(theme.resolved.value).toBe('dark')
  })

  it.each(['web', 'desktop'])('%s 未保存偏好时默认跟随系统，并注册变化监听', async surface => {
    installMatchMedia(true)
    const { initializeDesktopTheme, initializeTheme, useTheme } = await import('@/composables/core/useTheme')

    if (surface === 'desktop') initializeDesktopTheme()
    else initializeTheme()

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(useTheme().preference.value).toBe('system')
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)')
    expect(document.documentElement.dataset.family).toBe('mono')
  })

  it('主题状态在初始化时读取，避免入口版本门之后仍使用旧缓存', async () => {
    installMatchMedia()
    const { initializeTheme, useTheme } = await import('@/composables/core/useTheme')

    localStorage.setItem('gugu-theme', 'dark')
    localStorage.setItem('gugu-theme-family', 'glass')
    localStorage.setItem('gugu-palette', 'teal')
    initializeTheme()

    expect(useTheme().preference.value).toBe('dark')
    expect(localStorage.getItem('gugu-theme-family')).toBeNull()
    expect(useTheme().palette.value).toBe('neutral')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.dataset.family).toBe('mono')
    expect(document.documentElement.dataset.palette).toBe('neutral')
  })

  it('初始化清理旧样式偏好', async () => {
    installMatchMedia()
    localStorage.setItem('gugu-theme-family', 'v2')
    const { initializeTheme } = await import('@/composables/core/useTheme')

    initializeTheme()

    expect(localStorage.getItem('gugu-theme-family')).toBeNull()
    expect(document.documentElement.dataset.family).toBe('mono')
  })

  it('切换配色会持久化并更新根节点属性', async () => {
    installMatchMedia()
    const { initializeTheme, useTheme } = await import('@/composables/core/useTheme')
    initializeTheme()

    useTheme().setPalette('blue')

    expect(localStorage.getItem('gugu-palette')).toBe('blue')
    expect(document.documentElement.dataset.palette).toBe('blue')
    expect(useTheme().palette.value).toBe('blue')
  })

  it('非法配色回退为 Neutral', async () => {
    installMatchMedia()
    localStorage.setItem('gugu-palette', 'unknown')
    const { initializeTheme, useTheme } = await import('@/composables/core/useTheme')

    initializeTheme()

    expect(useTheme().palette.value).toBe('neutral')
    expect(document.documentElement.dataset.palette).toBe('neutral')
  })
})
