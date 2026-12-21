import { computed, ref } from 'vue'

import { messages, type Locale } from './messages'

export type { Locale } from './messages'

const STORAGE_KEY = 'loopscope:locale'
let storedLocale: string | null = null
try {
  if (typeof localStorage !== 'undefined') storedLocale = localStorage.getItem(STORAGE_KEY)
} catch {
  // Storage may be unavailable in restricted browser contexts; in-memory locale still works.
}
const locale = ref<Locale>(storedLocale === 'en-US' ? 'en-US' : 'zh-CN')

export function setLocale(value: Locale) {
  locale.value = value
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, value)
  } catch {
    // Keep the current locale for this page even if it cannot be persisted.
  }
  if (typeof document !== 'undefined') document.documentElement.lang = value
}

if (typeof document !== 'undefined') document.documentElement.lang = locale.value

export function useLoopScopeI18n() {
  return {
    locale: computed(() => locale.value),
    t(key: string, values: Record<string, string | number> = {}) {
      let result = messages[locale.value][key] ?? key
      for (const [name, value] of Object.entries(values)) result = result.replaceAll(`{${name}}`, String(value))
      return result
    },
  }
}
