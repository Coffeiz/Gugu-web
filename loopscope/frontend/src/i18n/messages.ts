import { changelogMessages } from './sections/changelog'
import { commonMessages } from './sections/common'
import { monitorMessages } from './sections/monitor'
import { navigationMessages } from './sections/navigation'
import { playgroundMessages } from './sections/playground'
import { reflectionsMessages } from './sections/reflections'
import { settingsMessages } from './sections/settings'
import { tokensMessages } from './sections/tokens'
import { traceMessages } from './sections/trace'

export type Locale = 'zh-CN' | 'en-US'

function composeLocale(locale: Locale): Record<string, string> {
  return {
    ...changelogMessages[locale],
    ...commonMessages[locale],
    ...monitorMessages[locale],
    ...navigationMessages[locale],
    ...playgroundMessages[locale],
    ...reflectionsMessages[locale],
    ...settingsMessages[locale],
    ...tokensMessages[locale],
    ...traceMessages[locale],
  }
}

export const messages = {
  'zh-CN': composeLocale('zh-CN'),
  'en-US': composeLocale('en-US'),
}
