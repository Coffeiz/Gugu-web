import { pageUi } from './sections/shared/pageUi'
import { sandboxMessages } from './sections/admin/sandbox'
import { applyLocalePatches } from './sections/shared/compatibility'
import { terminalUi, terminalMessages } from './sections/workspace/terminal'
import { filesUi, filesViewUi, workspaceUi, fileMessages } from './sections/workspace/files'
import { calendarUi, calendarMessages } from './sections/workspace/calendar'
import { mindUi, mindEditorUi, mindMessages } from './sections/workspace/mind'
import { scheduleUi, scheduleMessages } from './sections/workspace/schedules'
import { adminLlmUi } from './sections/admin/llm'
import { personalityUi } from './sections/agent/personality'
import { adminAnalyticsUi, adminAnalyticsMessages } from './sections/admin/analytics'
import { adminStorageUi } from './sections/admin/storage'
import { adminRuntimeUi } from './sections/admin/runtime'
import { adminUsageUi } from './sections/admin/usage'
import { profileGuguUi } from './sections/account/gugu'
import { chatUi, chatComposer, chatMessages, imageGenerationStatus } from './sections/agent/chat'
import { toolNames } from './sections/agent/toolNames'
import { perceptionUi, perceptionMessages } from './sections/agent/perception'
import { memorySettingsUi, memoryMaintenanceUi } from './sections/agent/memorySettings'
import { configUi, configExtraUi, adminConfigMessages } from './sections/admin/configuration'
import { adminExtraUi } from './sections/admin/extra'
import { adminEmailUi } from './sections/admin/email'
import { subscriptionUi } from './sections/account/subscription'
import { adminUpdateUi } from './sections/admin/update'
import { profileDataUi } from './sections/account/data'
import { mermaidUi } from './sections/shared/mermaid'
import { sharedUiMessages } from './sections/shared/ui'
import { desktopSettingsMessages } from './sections/desktop/settings'
import { devToolsMessages } from './sections/desktop/devTools'
import { projectMessages } from './sections/workspace/projects'
import { authMessages } from './sections/account/auth'
import { skillMessages } from './sections/workspace/skills'
import { feedbackMessages } from './sections/shared/feedback'
import { agentMessages } from './sections/agent/messages'
import { adminNavigationMessages } from './sections/admin/navigation'
import { adminAgentSettingsMessages } from './sections/admin/agentSettings'
import { adminOperationsMessages } from './sections/admin/operations'
import { adminCommunicationsMessages } from './sections/admin/communications'
import { adminUserMessages } from './sections/admin/users'
import type { SupportedLocale } from './types'

function composeLocale<Locale extends SupportedLocale>(locale: Locale) {
  return {
    ...sharedUiMessages[locale],
    ...desktopSettingsMessages[locale],
    ...devToolsMessages[locale],
    ...projectMessages[locale],
    ...authMessages[locale],
    ...skillMessages[locale],
    ...feedbackMessages[locale],
    ...chatMessages[locale],
    ...terminalMessages[locale],
    ...mindMessages[locale],
    ...calendarMessages[locale],
    ...scheduleMessages[locale],
    ...fileMessages[locale],
    ...perceptionMessages[locale],
    ...adminNavigationMessages[locale],
    ...adminAgentSettingsMessages[locale],
    ...adminOperationsMessages[locale],
    ...adminCommunicationsMessages[locale],
    ...adminUserMessages[locale],
    ...adminAnalyticsMessages[locale],
    ...adminConfigMessages[locale],
    pageUi: pageUi[locale],
    adminSandbox: sandboxMessages[locale].adminSandbox,
    sandboxNetwork: sandboxMessages[locale].sandboxNetwork,
    agent: { ...agentMessages[locale].agent, ...sandboxMessages[locale].systemShell },
    toolNames: toolNames[locale],
    terminalUi: terminalUi[locale],
    filesUi: filesUi[locale],
    filesViewUi: filesViewUi[locale],
    profileGuguUi: profileGuguUi[locale],
    profileDataUi: profileDataUi[locale],
    chatUi: { ...chatUi[locale], imageGeneration: imageGenerationStatus[locale] },
    chatComposer: chatComposer[locale],
    perceptionUi: perceptionUi[locale],
    mindEditorUi: mindEditorUi[locale],
    memorySettingsUi: memorySettingsUi[locale],
    memoryMaintenanceUi: memoryMaintenanceUi[locale],
    calendarUi: calendarUi[locale],
    mindUi: mindUi[locale],
    scheduleUi: scheduleUi[locale],
    adminLlmUi: adminLlmUi[locale],
    personalityUi: personalityUi[locale],
    adminAnalyticsUi: adminAnalyticsUi[locale],
    adminStorageUi: adminStorageUi[locale],
    adminRuntimeUi: adminRuntimeUi[locale],
    adminUsageUi: adminUsageUi[locale],
    mermaidUi: mermaidUi[locale],
    adminAgentUi: {},
    agentConfigUi: {},
    configUi: { ...configUi[locale], ...configExtraUi[locale] },
    adminExtraUi: adminExtraUi[locale],
    adminEmailUi: adminEmailUi[locale],
    subscriptionUi: subscriptionUi[locale],
    workspaceUi: workspaceUi[locale],
    adminUpdateUi: adminUpdateUi[locale],
  }
}

export const messages = {
  'zh-CN': composeLocale('zh-CN'),
  'ja-JP': composeLocale('ja-JP'),
  'en-US': composeLocale('en-US'),
}
applyLocalePatches(messages)

export type MessageSchema = typeof messages['zh-CN']
