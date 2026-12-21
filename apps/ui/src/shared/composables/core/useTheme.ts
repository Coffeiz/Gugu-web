import { computed, ref } from 'vue'
import { preferencesApi } from '@/services/api'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'
export type ThemePalette = 'cafe' | 'neutral' | 'red' | 'blue' | 'green'
export type ThemePreferencePatch = {
  theme?: ThemePreference
  palette?: ThemePalette
}
export type ThemePreferenceWriter = (patch: ThemePreferencePatch) => Promise<unknown>

// 偏好必须在版本门执行后再读取，避免模块导入顺序让旧 localStorage 状态进入内存。
const preference = ref<ThemePreference>('system')
const resolved = ref<ResolvedTheme>('light')
const palette = ref<ThemePalette>('neutral')
let hydrated = false
let fixedSystemTheme = false
let mediaQuery: MediaQueryList | null = null

function normalizePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system'
}

function readPalette(): ThemePalette {
  const value = localStorage.getItem('gugu-palette')
  const next = normalizePalette(value)
  if (next !== value) localStorage.setItem('gugu-palette', next)
  return next
}

function normalizePalette(value: unknown): ThemePalette {
  if (value === 'cafe' || value === 'neutral' || value === 'red' || value === 'blue' || value === 'green') return value
  return 'neutral'
}

function resolve(value: ThemePreference): ResolvedTheme {
  if (value !== 'system') return value
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyResolvedTheme(theme: ResolvedTheme) {
  resolved.value = theme
  document.documentElement.dataset.theme = resolved.value
  document.documentElement.dataset.family = 'mono'
  document.documentElement.dataset.palette = palette.value
  document.documentElement.style.colorScheme = resolved.value
}

function apply() {
  applyResolvedTheme(resolve(preference.value))
}

function watchSystem() {
  mediaQuery?.removeEventListener('change', apply)
  mediaQuery = preference.value === 'system' ? window.matchMedia('(prefers-color-scheme: dark)') : null
  mediaQuery?.addEventListener('change', apply)
}

function hydrate() {
  if (hydrated) return
  preference.value = normalizePreference(localStorage.getItem('gugu-theme'))
  resolved.value = resolve(preference.value)
  palette.value = readPalette()
  localStorage.removeItem('gugu-theme-family')
  hydrated = true
}

export function initializeTheme(forcedTheme?: ResolvedTheme, forcedPalette?: ThemePalette) {
  hydrate()
  if (forcedTheme) {
    if (forcedPalette) palette.value = normalizePalette(forcedPalette)
    applyResolvedTheme(forcedTheme)
    mediaQuery?.removeEventListener('change', apply)
    mediaQuery = null
    return
  }
  apply()
  watchSystem()
}

export function initializeDesktopTheme() {
  hydrate()
  fixedSystemTheme = true
  preference.value = 'system'
  apply()
  watchSystem()
}

export function applyThemePalette(nextPalette: unknown) {
  palette.value = normalizePalette(nextPalette)
  localStorage.setItem('gugu-palette', palette.value)
  apply()
}

export function applyThemePreference(nextTheme: unknown) {
  if (fixedSystemTheme) return
  preference.value = normalizePreference(nextTheme)
  localStorage.setItem('gugu-theme', preference.value)
  apply()
  watchSystem()
}

export function applyServerTheme(nextTheme: unknown, nextPalette: unknown) {
  hydrate()
  applyThemePalette(nextPalette)
  applyThemePreference(nextTheme)
}

export function useTheme(writePreference?: ThemePreferenceWriter) {
  function setTheme(value: ThemePreference) {
    if (fixedSystemTheme) return Promise.resolve()
    applyThemePreference(value)
    return writePreference
      ? writePreference({ theme: value })
      : preferencesApi.update({ theme: value } as any).catch(() => {})
  }

  function setPalette(value: ThemePalette) {
    applyThemePalette(value)
    return writePreference
      ? writePreference({ palette: palette.value })
      : preferencesApi.update({ palette: palette.value } as any).catch(() => {})
  }

  return {
    preference: computed(() => preference.value),
    resolved: computed(() => resolved.value),
    palette: computed(() => palette.value),
    setTheme,
    setPalette,
  }
}
