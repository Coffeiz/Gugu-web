import type { App } from 'vue'
import type { Pinia } from 'pinia'
import { pathFileAccessKey } from '@/services/pathFileAccess'
import { desktopPathFileAccess } from '@desktop/files/pathFileAccess'
import { scheduleAccessKey } from '@/services/scheduleAccess'
import { chatCalendarEventsKey, chatCitationSiteKey } from '@/components/common/gugu-chat/conversation/chatPresentationAccess'
import { desktopScheduleAccess } from './schedules/access'
import { projectAccessKey } from '@/api/projects'
import { desktopProjectAccess } from './projects/access'
import { mindAccessKey } from '@/services/mindAccess'
import { desktopMindAccess } from './mind/access'
import { desktopData, hasDesktopFileDrag, nativeDesktopBridge, requestDesktopFile, startDesktopFileDrag } from './bridge/bridge'
import { projectWindowBridge, projectWindowResult } from './projects/projectWindowBridge'
import { openPlatformPreview } from './files/previewWindowBridge'
import { desktopSkillsApi, readDesktopCitationSite } from './resources/transport'
import { skillAccessKey } from '@/services/resourceAccess'
import { canOpenDesktopFile, getDesktopFileOpenPreference, openDesktopFile } from './files/fileOpen'
import { useProjectStore } from '@/stores/projects'
import { locateConversationMessageKey, openProjectReferenceKey } from '@/composables/mind/useMindRefActions'
import { requestDesktopAgentSessions } from './shell/agent-session-transport'
import { fileOpenAccessKey } from '@/services/fileOpenAccess'
import { openPlatformPreviewKey } from '@/stores/preview'

/** 聊天引用、卡片与预览的宿主服务。所有桌面窗口复用相同的装配入口。 */
export function installChatRuntime(app: App, pinia: Pinia) {
  app.provide(openProjectReferenceKey, async id => {
    if (projectWindowBridge) {
      await projectWindowResult(projectWindowBridge.open(id))
      return true
    }
    return useProjectStore(pinia).loadModalProject(id)
  })
  app.provide(locateConversationMessageKey, messageId => requestDesktopAgentSessions({ action: 'messageLocation', messageId }))
  app.provide(pathFileAccessKey, desktopPathFileAccess)
  app.provide(scheduleAccessKey, desktopScheduleAccess)
  app.provide(chatCalendarEventsKey, desktopData.calendar)
  app.provide(chatCitationSiteKey, readDesktopCitationSite)
  app.provide(projectAccessKey, desktopProjectAccess)
  app.provide(mindAccessKey, desktopMindAccess)
  app.provide(openPlatformPreviewKey, openPlatformPreview)
  app.provide(fileOpenAccessKey, {
    canOpenInSystem: canOpenDesktopFile, openInSystem: openDesktopFile, getOpenPreference: getDesktopFileOpenPreference,
    canBatchDownload: false,
    revealLocalEntry: nativeDesktopBridge() ? (directoryId, path) => requestDesktopFile({ action: 'reveal', directoryId, path }) : undefined,
    startNativeDrag: hasDesktopFileDrag() ? startDesktopFileDrag : undefined,
    createDroppedReference: nativeDesktopBridge()?.createDroppedFileReference ? desktopData.createDroppedFileReference : undefined,
    openDroppedReference: desktopData.openDroppedFileReference,
  })
  app.provide(skillAccessKey, { api: desktopSkillsApi, configureWithChat: false })
}
