import { createI18n } from 'vue-i18n'
import { detectBrowserLocale, isSupportedLocale, type SupportedLocale } from './types'
import { localeRegistry, supportedLocales } from './registry'

const LOCALE_KEY = 'gugu-locale'
const storedLocale = typeof localStorage !== 'undefined' ? localStorage.getItem(LOCALE_KEY) : null
const initialLocale: SupportedLocale = isSupportedLocale(storedLocale) ? storedLocale : detectBrowserLocale()

export const i18n = createI18n({
  legacy: false,
  locale: initialLocale,
  fallbackLocale: 'zh-CN',
  messages: localeRegistry,
  missingWarn: import.meta.env.DEV,
  fallbackWarn: import.meta.env.DEV,
})

if (import.meta.hot) {
  import.meta.hot.accept('./registry', (updated) => {
    if (!updated) return
    for (const locale of supportedLocales) i18n.global.setLocaleMessage(locale, updated.localeRegistry[locale])
  })
}

if (typeof document !== 'undefined') document.documentElement.lang = initialLocale

export function setLocale(locale: SupportedLocale, persist = false) {
  i18n.global.locale.value = locale
  if (typeof document !== 'undefined') document.documentElement.lang = locale
  if (persist && typeof localStorage !== 'undefined') localStorage.setItem(LOCALE_KEY, locale)
}

export function getLocale(): SupportedLocale {
  const value = i18n.global.locale.value
  return isSupportedLocale(value) ? value : 'zh-CN'
}

export function translateAgentError(messageKey: string, params?: Record<string, any>): string {
  const resolvedParams = params ? { ...params } : {}
  const descriptionKey = resolvedParams.minimax_description_key
  if (typeof descriptionKey === 'string') {
    resolvedParams.minimax_message = i18n.global.t(descriptionKey)
    delete resolvedParams.minimax_description_key
  }
  return i18n.global.t(messageKey, resolvedParams)
}

export { detectBrowserLocale, isSupportedLocale, localeOptions, type SupportedLocale } from './types'
