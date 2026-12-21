import { THEME_PALETTES } from '@gugu/core'

const options = {
  locale: ['zh-CN', 'ja-JP', 'en-US', null],
  theme: ['light', 'dark', 'system'],
  palette: THEME_PALETTES,
  defaultView: ['projects', 'calendar', 'files', 'mind'],
  calendarWeekStart: ['monday', 'sunday'],
  calendarDoneMode: ['done', 'deadline'],
} as const

export type SyncedPreferences = { [K in keyof typeof options]?: (typeof options)[K][number] } & {
  timezone?: string | null
}

export const desktopPreferenceSyncKeys = ['locale', 'palette', 'defaultView', 'calendarWeekStart', 'calendarDoneMode', 'timezone'] as const

function isTimezone(value: unknown): value is string | null {
  if (value === null) return true
  if (typeof value !== 'string' || !value || value.length > 100 || /^[+-]/.test(value)) return false
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true }
  catch { return false }
}

export function parseSyncedPreferences(input: unknown): SyncedPreferences | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const { themeFamily: _legacyFamily, ...preferences } = input as Record<string, unknown>
  for (const [key, value] of Object.entries(preferences)) {
    if (key === 'timezone' && isTimezone(value)) continue
    if (!Object.hasOwn(options, key) || !(options[key as keyof typeof options] as readonly unknown[]).includes(value)) return null
  }
  return preferences as SyncedPreferences
}
