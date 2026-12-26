import { startProviderList } from '@gugu/model-gateway/providerlist'
import { createDesktopHostRpcDispatcher, type DesktopHostRpcHandlers } from '@gugu/core/desktop/host-rpc'
import { desktopMediaTools, desktopMediaToolsDirectory } from './modules/agent/media-tools.js'
import { transcribeDesktopToolAudio } from './modules/agent/media-transcription.js'
import { nativeTheme } from 'electron'
import { desktopPlatform } from './platform/index.js'
import { checkMacLocalNetworkPermission, openMacPrivacyPane, startMacAppBundleDrag } from './platform/macos/privacy-permissions.js'
import { publishCliConnection, publishCliLanguage, registerMacCli } from './cli-install.js'
import { desktopCliSettings, startDesktopCli, type DesktopCliCommand } from './desktop-cli.js'
import { desktopTrashTarget } from '@gugu/core/host/storage'
import { applicationMenuChannels, desktopMenuLocale, type ApplicationMenuCommand } from '@gugu/desktop-contracts'
import { buildApplicationMenu, buildStatusMenu } from './platform/application-menu.js'
import { createNativeFileDialogs } from './platform/native-file-dialogs.js'
import { shouldOpenFileInSystem } from '@gugu/desktop-contracts/file-preview'
import { createGatewayPowerPolicy } from './modules/im/gateway-power.js'
import { createDesktopGroupDisabledNotice } from './modules/im/gateway/group-disabled-notice.js'
import { createDesktopImAttachmentSender } from './modules/im/gateway/delivery/attachments.js'
import { createDesktopImCallback } from './modules/im/gateway/interactions/callback.js'
import { consumeDesktopImText } from './modules/im/gateway/interactions/text.js'
import { createDesktopQqReferences } from './modules/im/gateway/platforms/qq/references.js'
import { createDesktopQqGateway } from './modules/im/gateway/platforms/qq/index.js'
import { createDesktopFeishuGateway } from './modules/im/gateway/platforms/feishu/index.js'
import { createDesktopCloudImage } from './modules/agent/cloud/image.js'
import { createDesktopCloudVoice } from './modules/agent/cloud/voice.js'
import { createDesktopRecordingTranscriber } from './modules/agent/voice-recording.js'
import { createDesktopWechatCursor, createDesktopWechatGateway, createDesktopWechatReach } from './modules/im/gateway/platforms/wechat/index.js'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { createDesktopQqPairing } from './modules/im/connect/platforms/qq/index.js'
import { createDesktopFeishuPairing } from './modules/im/connect/platforms/feishu/index.js'
import { createDesktopWechatPairing } from './modules/im/connect/platforms/wechat/index.js'
import { openStreamedAgentGet } from '@gugu/core/tools'
import { createDesktopImDispatch } from './modules/im/gateway/delivery/dispatch.js'
import { createPreviewWorkspaceChanges } from './modules/agent/preview-workspace-changes.js'
import { startDesktopPreviewAgent } from './preview-agent.js'
import { bindRemoteSession, createRemoteAuthClient } from '@gugu/auth/client'
import { createRemoteByokClient } from '@gugu/core/byok/client'
import { createDesktopEgress } from './adapters/network/egress.js'
import { createDesktopImInbox } from './modules/im/gateway/inbound/inbox.js'
import { createDesktopImPendingAskStore } from './modules/im/gateway/inbound/pending-asks.js'
import { createDesktopTelegramGateway } from './modules/im/gateway/platforms/telegram/index.js'
import { telegramHandlers, pairingHandlers } from './modules/im/ipc.js'
import { desktopTerminalHandlers } from './modules/terminals/ipc.js'
import { encodeWorkspaceFileReferenceId } from './modules/files/service.js'
import { desktopFiles } from './modules/files/ipc.js'
import { auxiliaryModelHandlers, createDesktopEmbeddingResolver, createDesktopImageGenerationResolver, createDesktopImVoiceTranscriber } from './modules/agent/auxiliary-model.js'
import { createDesktopWebByokModels } from './modules/agent/web-byok-models.js'
import { isDesktopByokModelId } from '@gugu/core/desktop/model-transport'
import { createDesktopCloudModels } from './modules/agent/cloud/models.js'
import { agentModelHandlers, agentSessionHandlers } from './modules/agent/ipc.js'
import { desktopAgentAttachmentHandlers, readDesktopAgentAttachment, removeDesktopAgentAttachmentFiles } from './modules/agent/attachments.js'
import { createDesktopAgentModelService, createDesktopAgentModelStore } from './modules/agent/model.js'
import { desktopAgentToolPolicy } from './modules/agent/tools/tool-policy.js'
import { resourceHandlers } from './modules/mcp/ipc.js'
import { createDesktopClawHubInstaller, createDesktopFileSkillCreator } from './modules/mcp/clawhub-install.js'
import { listUserSkillBundles } from '@gugu/core/skills'
import { bindDesktopScheduledIm } from './modules/scheduled-tasks/im.js'
import { scheduleHandlers } from './modules/scheduled-tasks/ipc.js'
import { deliverLocalReminder, startLocalReminders } from './modules/scheduled-tasks/reminders.js'
import { DESKTOP_CHANNELS, DESKTOP_PROJECTS_UNDO_CONTEXT, type DesktopAppearancePreferences, type DesktopProjectDetails } from '@gugu/core/desktop'
import { allowsDesktopRequest, type ChatEvent } from './chat-runtime.js'
import { registerChatFabWindow } from './platform/chat-fab-window.js'
import { registerPreviewWindows } from './platform/preview-windows.js'
import { registerProjectWindows } from './platform/project-windows.js'
import { createWorkspaceWindowOrder } from './platform/workspace-window-order.js'
import { createDroppedFileReferences } from './modules/files/dropped-references.js'
import { desktopLogHandlers } from './log/read.js'
import { createDesktopRuntimeLog, desktopLogSinks } from './log/index.js'
import {
  app,
  BrowserWindow,
  powerMonitor,
  Menu,
  Tray,
  nativeImage,
  dialog,
  protocol,
  net,
  screen,
  session,
  shell,
} from 'electron'
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import {
  CoreHost,
  verifyArtifact,
  desktopReply,
  DesktopError,
} from './core-host.js'
import { createWorkspaceScope } from './modules/workspaces/scope.js'
import { createLocalWorkspaceSync } from './modules/auth/local-seed.js'
import { workspaceHandlers } from './modules/workspaces/ipc.js'
import { createDesktopCalendarSync } from './modules/calendar/sync/google-oauth.js'
import { MAX_DESKTOP_SEARCH_IMAGE_BYTES } from '@gugu/core/agent/search-contracts'
import { createDesktopPaidSearchHost } from './modules/agent/paid-search-host.js'
import { createDesktopMailService } from './modules/mail/index.js'
import { createDesktopMailAttachmentResolver } from './modules/mail/attachments.js'
import { registerDesktopIpc } from './adapters/ipc/register.js'
import { createRemoteFeedbackHandlers } from './modules/auth/feedback.js'
import { createRemoteNotificationCache, createRemoteNotificationHandlers } from './modules/auth/notifications.js'
import { createDesktopPreferenceSync } from './modules/auth/preference-sync.js'
import { createDesktopSyncEvents } from './modules/auth/sync-events.js'
import { createDesktopTrack } from './modules/auth/track.js'
import { createDesktopMemorySync, createDesktopMemorySyncStore } from './modules/auth/memory-sync.js'
import { createLocalDesktopEncryption, createRemoteSessionStore, isDesktopCredentialDecryptError } from './modules/auth/store.js'
import { createDesktopWorkspaces, sameDesktopWorkspaceAccount } from './modules/auth/workspaces.js'
import type { RemoteSession } from '@gugu/auth/contracts'


import { createDesktopProjectSync, createProjectSyncSchedule } from './modules/auth/project-sync.js'
import { createTaskNoticeSync } from './modules/auth/task-notice-sync.js'
import { startDesktopPresence } from './modules/auth/presence.js'
import { createRemoteAccountHandlers } from './modules/auth/session.js'
import { getDesktopDeviceId } from './modules/auth/device-id.js'
import { DesktopLifecycle } from './startup/lifecycle.js'
import {
  createMainWindowSizeStore,
  secureWindow,
  setDesktopWindowSession,
  trustedCaller,
  windowOptions,
  uiResourcePath,
  DESKTOP_UI_URL,
} from './platform/windows.js'
import { desktopUpdateChannels, type DesktopUpdateStatus } from '@gugu/desktop-contracts'
import { scheduleChecks } from '@gugu/updater'
import { desktopReleases } from './platform/updater/releases.js'
import { createDesktopUpdater } from './platform/updater/index.js'
import { developmentUpdate } from './platform/updater/development.js'
import { createElectronUpdateBackend } from './platform/updater/electron.js'
import { sandboxDiagnostics } from '../sandbox/diagnostics.js'

app.setName('咕咕')
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gugu-desktop',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
])
const smoke = process.argv.includes('--smoke')
const devUiUrl = !app.isPackaged ? process.env.GUGU_DESKTOP_DEV_URL : undefined
const previewSocket = devUiUrl && process.env.GUGU_DESKTOP_PREVIEW_SOCKET
const previewSecret = devUiUrl && process.env.GUGU_DESKTOP_PREVIEW_SECRET
const devCoreSea = Boolean(previewSocket && previewSecret && process.env.GUGU_DESKTOP_DEV_CORE_SEA === '1')
const devNode = previewSocket && previewSecret && !devCoreSea ? process.env.GUGU_DESKTOP_DEV_NODE : undefined
delete process.env.GUGU_DESKTOP_DEV_NODE
delete process.env.GUGU_DESKTOP_DEV_CORE_SEA
delete process.env.GUGU_DESKTOP_PREVIEW_SOCKET
delete process.env.GUGU_DESKTOP_PREVIEW_SECRET
let dataDirectory = join(app.getPath('appData'), 'com.gugu.desktop.preview')
if (smoke) {
  const provided = process.env.GUGU_DESKTOP_TEST_DIRECTORY
  if (!provided) throw new Error('冒烟必须显式提供临时目录')
  const target = realpathSync(provided),
    temporary = realpathSync(tmpdir())
  if (
    !target.startsWith(temporary + sep) ||
    readFileSync(join(target, '.gugu-smoke'), 'utf8') !== 'gugu-desktop-smoke-v1'
  )
    throw new Error('冒烟目录未经隔离验证')
  dataDirectory = target
}
mkdirSync(dataDirectory, { recursive: true })
app.setPath('userData', dataDirectory)
if (!app.requestSingleInstanceLock()) {
  if (previewSocket) {
    console.error('已有桌面实例占用数据目录，请退出旧实例后再启动桌面开发预览')
    app.exit(1)
  } else app.quit()
}
else {
  const report = createDesktopRuntimeLog(dataDirectory)
  let quitting = false
  let applicationClosing = false
  let transitioning = false
  let tray: Tray | undefined
  let openMainWindow = () => {}
  let activateWorkspace = () => {}
  let workspaceWindow: BrowserWindow | undefined
  let disposeWorkspace: (keep?: BrowserWindow) => Promise<void> = async () => {}
  const installationDirectory = app.getPath('userData')
  const filesRoot = join(smoke ? installationDirectory : app.getPath('documents'), 'Gugu-data')
  const installationSessions = createRemoteSessionStore(installationDirectory, createLocalDesktopEncryption(installationDirectory))
  const reportStopError = (error: unknown) => report('host.stop_failed', { error })
  function closeApplication() {
    if (applicationClosing || transitioning) return
    applicationClosing = true
    void disposeWorkspace().catch(reportStopError).finally(() => {
      quitting = true
      app.quit()
    })
  }
  app.on('before-quit', event => {
    if (quitting) return
    event.preventDefault()
    closeApplication()
  })
  app.on('window-all-closed', () => {
    if (!desktopPlatform().mac && !tray && !transitioning && !applicationClosing) app.quit()
  })
  app.on('second-instance', () => activateWorkspace())

  async function startWorkspace(
    workspaces: Awaited<ReturnType<typeof createDesktopWorkspaces>>,
    activeAccount: RemoteSession | null,
    previousWindow?: BrowserWindow,
    beforeWindow?: () => Promise<void>,
    options: { reusePreviousWindow?: true; previousShutdown?: Promise<void> } = {},
  ) {
    const { reusePreviousWindow, previousShutdown } = options
    const scope = createWorkspaceScope()
    const existingWindows = new Set(BrowserWindow.getAllWindows())
    const previousBounds = previousWindow && !previousWindow.isDestroyed() ? previousWindow.getNormalBounds() : undefined
    const previousMaximized = previousWindow?.isMaximized()
    let closing = false
    let lifecycle: DesktopLifecycle | undefined
    let shutdown: Promise<void> | undefined
    let qq: ReturnType<typeof createDesktopQqGateway> | undefined
    let feishu: ReturnType<typeof createDesktopFeishuGateway> | undefined
    let wechat: ReturnType<typeof createDesktopWechatGateway> | undefined
    let telegram: ReturnType<typeof createDesktopTelegramGateway> | undefined
    let gatewayPower: ReturnType<typeof createGatewayPowerPolicy> | undefined
    let stopReminders: (() => void) | undefined
    let coreProcess: CoreHost | undefined
    function closeDesktop(keep?: BrowserWindow) {
      if (shutdown) return shutdown
      closing = true
      openMainWindow = () => {}
      activateWorkspace = () => {}
      gatewayPower?.close()
      if (tray && !tray.isDestroyed()) tray.destroy()
      tray = undefined
      stopReminders?.()
      shutdown = (async () => {
        await scope.close(reportStopError)
        const stoppages = await Promise.allSettled([telegram?.stop(), wechat?.stop(), feishu?.stop(), qq?.stop()])
        for (const result of stoppages) if (result.status === 'rejected') reportStopError(result.reason)
        await lifecycle?.close().catch(reportStopError)
        for (const window of BrowserWindow.getAllWindows()) {
          if (window !== keep && !existingWindows.has(window) && !window.isDestroyed()) window.destroy()
        }
        report('host.stopped')
      })()
      return shutdown
    }
    disposeWorkspace = closeDesktop
    try {
      if (devUiUrl) {
        const devUrl = new URL(devUiUrl)
        if (
          devUrl.protocol !== 'http:' ||
          !['127.0.0.1', 'localhost'].includes(devUrl.hostname)
        )
          throw new DesktopError('invalid_request', '桌面开发界面必须来自本机 Vite 服务')
      }
      if (!smoke && !desktopPlatform().supported)
        throw new DesktopError(
          'unsupported',
          '桌面验证版仅面向 macOS 与 Windows；Linux 请使用多用户服务端',
        )
      const resource = app.isPackaged
        ? process.resourcesPath
        : join(app.getAppPath(), 'resources')
      const runtime = devNode
        ? {
          node: devNode,
          entry: createRequire(join(app.getAppPath(), 'package.json')).resolve('@gugu/core/desktop/stdio'),
          workerEntry: createRequire(join(app.getAppPath(), 'package.json')).resolve('@gugu/core/desktop/worker'),
          agentRuntimeModule: resolve(app.getAppPath(), '.tools/agent/runtime.mjs'),
          manifest: undefined,
        }
        : await verifyArtifact(join(resource, devCoreSea ? 'core-sidecar-sea' : 'core-sidecar'), { integrity: false })
      if (devCoreSea && runtime.manifest?.runtimeMode !== 'sea') throw new Error('开发测试制品不是 SEA')

      const mediaToolsDirectory = desktopMediaToolsDirectory(resource, app.isPackaged)
      const workspace = await workspaces.resolve(activeAccount)
      const dataDirectory = workspace.directory
      let switching = false
      const remoteSessionStore = {
        ...installationSessions,
        async read() {
          if (switching || closing) return null
          const current = await installationSessions.read()
          return !switching && !closing && sameDesktopWorkspaceAccount(activeAccount, current) ? current : null
        },
      }
      async function switchWorkspace(next: RemoteSession | null, options?: { removePreviousDatabase: true }) {
        if (switching || closing || transitioning || applicationClosing)
          throw new DesktopError('closed', '正在切换工作区')
        if (sameDesktopWorkspaceAccount(activeAccount, next)) return false
        if (localSeed.isBusy() || handlingArchive) throw new DesktopError('conflict', '请等本地数据同步或导入完成后再切换工作区')
        transitioning = switching = true
        const previous = workspaceWindow
        try {
          await workspaces.resolve(next)
          const previousShutdown = closeDesktop(previous)
          try {
            const ready = await startWorkspace(workspaces, next, previous, async () => {
              if (next) await installationSessions.write(next)
              else await installationSessions.clear()
            }, { previousShutdown })
            if (options?.removePreviousDatabase && activeAccount && next === null) {
              try {
                if (!coreProcess?.hasExited) throw new Error('原工作区数据库尚未关闭')
                await workspaces.removeAccountDatabase(activeAccount)
              } catch {
                // 服务器已完成注销。本机清理失败不回滚到已注销的账号。
                void dialog.showMessageBox({ type: 'warning', message: '账号已注销，但本地数据库未能完全清理。工作区文件已保留。' })
                  .catch(() => {})
              }
            }
            ready()
          } catch (error) {
            report('host.start_failed', { error })
            await disposeWorkspace(previous)
            try {
              if (activeAccount) await installationSessions.write(activeAccount)
              else await installationSessions.clear()
              const restore = await startWorkspace(workspaces, activeAccount, previous, undefined, { reusePreviousWindow: true })
              restore()
            } catch (restoreError) {
              report('host.start_failed', { error: restoreError })
              throw new DesktopError('startup_failed', '原工作区暂时无法恢复，请重新打开咕咕')
            }
            throw new DesktopError('workspace_switch_failed', '切换工作区失败，已返回原工作区')
          }
          return true
        } finally {
          switching = false
          transitioning = false
        }
      }
      let releaseSkillLocks = () => {}
      let desktopTrack: ReturnType<typeof createDesktopTrack> | undefined
      let wakeProjectSync: ReturnType<typeof createProjectSyncSchedule>['wake'] | undefined
      lifecycle = new DesktopLifecycle(async () => {
        const core = await CoreHost.launch(
          runtime.node,
          runtime.entry,
          workspace.database,
          runtime.manifest,
          undefined, filesRoot, runtime.workerEntry, runtime.agentRuntimeModule, report, mediaToolsDirectory, workspace.uid, activeAccount === null, !app.isPackaged, smoke ? undefined : installationDirectory,
        )
        coreProcess = core
        if (core.ownerId !== workspace.uid) {
          await core.close()
          throw new DesktopError('startup_failed', '桌面文件目录账号与 Core 不一致')
        }
        core.onProjectWrite = reason => wakeProjectSync?.(reason)
        core.captureFeatureUsage = (...args) => desktopTrack?.capture(...args)
        core.onStopped(() => releaseSkillLocks())
        return core
      })
      // 不同账号使用不同数据库。提前启动目标 Core，但须先等旧宿主释放 IPC 和窗口资源。
      await Promise.all([lifecycle.start(), previousShutdown])
      const host = lifecycle
      const systemProxy = session.fromPartition('gugu-system-proxy')
      await systemProxy.setProxy({ mode: 'system' })
      const networkPreferences = await host.request<DesktopAppearancePreferences>('preferences.desktop.get')
      let localLocale = networkPreferences.locale
      let menuLocale = desktopMenuLocale(localLocale ?? app.getLocale())
      function applyMenuLocale(locale: DesktopAppearancePreferences['locale']) {
        const next = desktopMenuLocale(locale ?? app.getLocale())
        if (next === menuLocale) return
        menuLocale = next
        updateCliLanguage()
        refreshApplicationMenus()
      }
      const cliSettings = desktopCliSettings({ packaged: app.isPackaged, dev: Boolean(devUiUrl), smoke }, process.env)
      function updateCliLanguage() {
        if (!cliSettings?.automatic) return
        try { publishCliLanguage(dataDirectory, menuLocale) }
        catch { report('host.start_failed', { error: new Error('无法发布桌面 CLI 语言偏好') }) }
      }
      updateCliLanguage()
      let useSystemProxy = networkPreferences.useSystemProxy === true
      const egress = createDesktopEgress({ session: systemProxy, enabled: () => useSystemProxy })
      let keepGatewayOnline = networkPreferences.keepGatewayOnline !== false
      let suspended = false
      let sleepGeneration = 0
      let fileOpenPreference = networkPreferences.fileOpenPreference
      const resolveModelProxy = egress.resolveProxy
      const remoteFetch: typeof fetch = (input, init) => egress.fetch(input, init)
      const getDeviceId = () => getDesktopDeviceId(installationDirectory)
      const projectSyncEpoch = randomUUID()
      let projectSyncRevision = 0
      const previewWorkspaceChanges = createPreviewWorkspaceChanges()
      const projectSync = createDesktopProjectSync(host, remoteFetch, () => {
        projectsChanged()
      })
      function projectsChanged() {
        projectSyncRevision++
        previewWorkspaceChanges.publish('projects_changed')
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(DESKTOP_CHANNELS.projectsChanged)
      }
      const projectSyncSchedule = createProjectSyncSchedule(() => !suspended && !closing)
      wakeProjectSync = projectSyncSchedule.wake
      scope.add(projectSyncSchedule.stop)
      const localEncryption = createLocalDesktopEncryption(dataDirectory)
      const memorySync = createDesktopMemorySync(host, remoteFetch, createDesktopMemorySyncStore(dataDirectory, localEncryption), {
        deviceId: getDeviceId, compact: (payload, signal) => agentModel.compactMemory(payload, signal),
      })
      const stopMemoryChanges = host.onAgentMemoryChanged(() => memorySync.wake())
      scope.add(startDesktopPresence(remoteSessionStore, remoteFetch, () => !suspended && !closing))
      const notificationListeners = new Set<() => void>()
      const localNotificationsChanged = () => {
        for (const notify of notificationListeners) notify()
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(DESKTOP_CHANNELS.scheduleChanged)
      }
      let sendToChatPanel: ((channel: ChatEvent, ...args: unknown[]) => void) | undefined
      function broadcastChatEvent(channel: ChatEvent, ...args: unknown[]) {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args)
        sendToChatPanel?.(channel, ...args)
      }
      const preferenceListeners = new Set<() => void>()
      const preferenceSync = createDesktopPreferenceSync(remoteFetch, () => {
        for (const notify of preferenceListeners) notify()
        broadcastChatEvent(DESKTOP_CHANNELS.preferencesChanged)
        applyMenuLocale(preferenceSync.overlay().locale ?? localLocale)
      }, () => host.request<DesktopAppearancePreferences>('preferences.desktop.get'),
      patch => host.request('preferences.desktop.update', { patch }))
      const syncEvents = createDesktopSyncEvents(remoteFetch, projectSyncSchedule.wake, projectSyncSchedule.setEventsConnected, () => {
        projectSyncSchedule.wake('notices')
        for (const notify of notificationListeners) notify()
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(DESKTOP_CHANNELS.remoteNotificationsChanged)
      }, preferenceSync.refresh, () => memorySync.wake())
      scope.add(() => {
        memorySync.setSession(null)
        preferenceSync.setSession(null)
        syncEvents.stop()
        projectSyncSchedule.stop()
      })
      let syncSessionChanged = false
      const stopSyncSession = remoteSessionStore.onChange(session => {
        syncSessionChanged = true
        preferenceSync.setSession(session)
        if (!suspended && !closing) {
          memorySync.setSession(session)
          syncEvents.start(session)
        }
      })
      void remoteSessionStore.read().then(session => {
        if (syncSessionChanged || suspended || closing) return
        preferenceSync.setSession(session)
        memorySync.setSession(session)
        syncEvents.start(session)
      }).catch(() => {})
      scope.add(() => { stopSyncSession(); stopMemoryChanges() })
      desktopTrack = createDesktopTrack(dataDirectory, localEncryption, remoteSessionStore, remoteFetch, workspaces.usageStatisticsEnabled(networkPreferences.shareUsageStatistics))
      scope.add(desktopTrack.stop)
      const paidSearch = createDesktopPaidSearchHost(remoteSessionStore, remoteFetch, id =>
        readDesktopAgentAttachment(host, dataDirectory, id, MAX_DESKTOP_SEARCH_IMAGE_BYTES))
      const cloudImage = createDesktopCloudImage(remoteSessionStore, remoteFetch)
      const cloudVoice = createDesktopCloudVoice(remoteSessionStore, remoteFetch)
      const cloudModels = createDesktopCloudModels(remoteSessionStore, remoteFetch)
      const webByokModels = createDesktopWebByokModels(remoteSessionStore, remoteFetch)
      const agentModel = createDesktopAgentModelService(createDesktopAgentModelStore(dataDirectory, localEncryption), resolveModelProxy, cloudModels, webByokModels)
      const resolveRunModel = (params: Record<string, unknown>) => {
        if (Object.keys(params).length !== 0 && (Object.keys(params).length !== 1 || typeof params.modelId !== 'string'))
          return invalidHostRequest()
        return agentModel.resolveRunModelSelection(typeof params.modelId === 'string' ? params.modelId : undefined)
      }
      const admitIm = createDesktopImInbox(host, localEncryption, dataDirectory, agentModel)
      const pendingImAsks = createDesktopImPendingAskStore(dataDirectory, localEncryption)
      const imAttachments = createDesktopImAttachmentSender(dataDirectory, localEncryption, error =>
        report('gateway.qq_upload_failed', { uploadStage: error.stage, httpStatus: error.statusCode, upstreamCode: error.errorCode }),
        (httpStatus, upstreamCode) => report('gateway.qq_file_message_failed', { httpStatus, upstreamCode }))
      const workspaceCommands = {
        list: () => files.agentWorkspaceList(),
        async remove(directoryId: string) {
          await files.handlers[DESKTOP_CHANNELS.files]!({ action: 'workspace-remove', directoryId })
          await host.request('agent.sessions.clearWorkspaceBindings', { directoryId })
        },
      }
      const dispatchIm = createDesktopImDispatch(host, localEncryption, agentModel, () => host.request<DesktopAppearancePreferences>('preferences.desktop.get'), (code, error, rpcMethod) => report('gateway.degraded', { code, error, rpcMethod }), imAttachments.register, workspaceCommands)
      const callbackIm = createDesktopImCallback(host, agentModel)
      let imTranscriber: Promise<ReturnType<typeof createDesktopImVoiceTranscriber>> | undefined
      const transcribeImVoice = async (input: { bytes: Uint8Array; mime: string; ext: string }, signal: AbortSignal,
        authorize: () => Promise<boolean>) => {
        imTranscriber ??= (async () => {
          const resolveMedia = createRequire(devNode ? join(app.getAppPath(), 'package.json') : resolve(runtime.entry, '../../../../package.json'))
          const url = pathToFileURL(resolveMedia.resolve('@gugu/gateway/media/audio')).href
          const { createImAudioProcessor } = await import(url) as typeof import('@gugu/gateway/media/audio')
          return createDesktopImVoiceTranscriber(dataDirectory, localEncryption, createImAudioProcessor({ ...desktopMediaTools(mediaToolsDirectory), nodePath: runtime.node }),
            resolveModelProxy, code => report('gateway.degraded', { code }), cloudVoice)
        })().catch(error => { imTranscriber = undefined; throw error })
        return (await imTranscriber).transcribe(input, signal, authorize)
      }
      const imVoice = { transcribe: transcribeImVoice, report: (error: unknown) => report('gateway.degraded', { code: 'im_voice_failed', error }) }
      const groupDisabledNotice = createDesktopGroupDisabledNotice(dataDirectory)
      const consumeGroupText: import('./modules/im/gateway/interactions/text.js').DesktopImTextConsumer =
        (...args) => consumeDesktopImText(host, agentModel, ...args)
      const gateway = telegram = createDesktopTelegramGateway(dataDirectory, localEncryption,
        undefined, resolveModelProxy, admitIm, dispatchIm, callbackIm, imVoice, host, pendingImAsks, groupDisabledNotice, consumeGroupText)
      const newImTransport = () => egress.createTransport()
      // 扫码任务只在本进程有效，使用本次启动的本地身份隔离。
      const wechatPairing = createDesktopWechatPairing(dataDirectory, localEncryption, randomUUID(), newImTransport(), async () => { wechat?.refresh(); await wechat?.settled() })
      const wechatReach = createDesktopWechatReach(dataDirectory, localEncryption)
      const wechatGateway = wechat = createDesktopWechatGateway(wechatPairing, admitIm, dispatchIm,
        newImTransport, createDesktopWechatCursor(dataDirectory, localEncryption), (code, error) => report('gateway.degraded', { code, error }), wechatReach, host)
      const feishuPairing = createDesktopFeishuPairing(dataDirectory, localEncryption, randomUUID(), newImTransport(), async () => {
        feishu?.refresh()
        await feishu?.settled()
      })
      const feishuGateway = feishu = createDesktopFeishuGateway(feishuPairing, admitIm, dispatchIm, newImTransport,
        undefined, callbackIm, imVoice, { host, encryption: localEncryption }, pendingImAsks,
        code => report('gateway.degraded', { code }), groupDisabledNotice, consumeGroupText, resolveModelProxy)
      const qqPairing = createDesktopQqPairing(dataDirectory, localEncryption, randomUUID(), newImTransport(), () => qq?.refresh())
      const qqGateway = qq = createDesktopQqGateway(qqPairing, admitIm, dispatchIm, newImTransport,
        undefined, callbackIm,
        (code, error) => report('gateway.degraded', { code, error }), { host, encryption: localEncryption, dataDirectory, voice: imVoice, observeUpload: uploadMetrics => report('gateway.qq_upload_timing', { uploadMetrics }), references: createDesktopQqReferences(dataDirectory, localEncryption) }, groupDisabledNotice,
        consumeGroupText, resolveModelProxy)
      const scheduledIm = bindDesktopScheduledIm({ feishuPairing, qqPairing, wechatPairing, wechatReach, telegram: gateway, transport: newImTransport,
        async readScheduledGroup(params, signal) {
          const reader = params.platform === 'qq' ? qqGateway : params.platform === 'feishu' ? feishuGateway : params.platform === 'telegram' ? gateway : null
          return reader?.readScheduledGroup(params, signal) ?? null
        },
      })
      const gateways = [gateway, wechatGateway, feishuGateway, qqGateway]
      if (!smoke) {
        const power = gatewayPower = createGatewayPowerPolicy(() => !closing && !suspended && keepGatewayOnline
          && gateways.some(gateway => gateway.health().configured > 0))
        gateways.forEach(gateway => gateway.onConfigurationChanged(power.update))
      }
      const uiPath = app.isPackaged
        ? join(app.getAppPath(), 'ui/desktop.html')
        : resolve(app.getAppPath(), '../ui/dist-desktop/desktop.html')
      const uiUrl = DESKTOP_UI_URL
      const trustedUiUrl = devUiUrl ?? uiUrl
      const readProject = (id: number) => host.request<DesktopProjectDetails>('projects.board.get', { id })
      const readLifecycleProject = (id: number) => host.request<DesktopProjectDetails>('projects.board.get', { id, includeDeleted: true })
      const droppedReferences = createDroppedFileReferences(dataDirectory, path => shell.openPath(path))
      const fileDialogs = createNativeFileDialogs(() => mainWindow)
      const files = desktopFiles(workspace.files, {
        async save(name) {
          const result = await fileDialogs.save({ defaultPath: name })
          return result.canceled ? undefined : result.filePath
        },
        reveal(path) { shell.showItemInFolder(path) },
        open: path => shell.openPath(path),
        async pickDirectory() {
          const result = await fileDialogs.open({ properties: ['openDirectory', 'createDirectory'] })
          return result.canceled ? undefined : result.filePaths[0]
        },
        trash: path => shell.trashItem(path),
        async thumbnail(bytes, name) {
          const systemThumbnail = desktopPlatform().supported
          // JPEG 的方向可能由 EXIF 指定；系统缩略图会在转成 PNG 前应用它。
          if (!systemThumbnail || /\.png$/i.test(name)) {
            const image = nativeImage.createFromBuffer(bytes)
            if (!image.isEmpty()) {
              const { width, height } = image.getSize()
              if (width <= 384 && height <= 256) return image.toPNG()
              return image.resize(width / height >= 384 / 256 ? { width: 384 } : { height: 256 }).toPNG()
            }
            if (!systemThumbnail) return undefined
          }
          // 仅把已经通过工作区校验的文件内容交给系统缩略图服务。
          const directory = await mkdtemp(join(tmpdir(), 'gugu-thumbnail-'))
          try {
            const path = join(directory, 'image' + extname(name))
            await writeFile(path, bytes, { mode: 0o600 })
            const image = await nativeImage.createThumbnailFromPath(path, { width: 384, height: 256 })
            return image.isEmpty() ? undefined : image.toPNG()
          } finally {
            await rm(directory, { recursive: true, force: true })
          }
        },
      }, join(dataDirectory, 'file-workspaces.json'), [dataDirectory, installationDirectory, filesRoot], readProject, workspace.uid)
      releaseSkillLocks = files.releaseAllAgentSkillLocks
      const desktopMail = createDesktopMailService(dataDirectory, localEncryption, undefined,
        createDesktopMailAttachmentResolver(async id => {
          const file = id.startsWith('drop-') ? await droppedReferences.resolve(id) : await files.resolveWorkspaceReference(id)
          return file && file.type !== 'folder' ? file : null
        }), url => shell.openExternal(url), resolveModelProxy,
        (bytes, mime, width, height) => {
          const image = nativeImage.createFromBuffer(bytes)
          if (image.isEmpty()) return undefined
          const scaled = Math.max(width, height) > 960
            ? image.resize(width >= height ? { width: 960 } : { height: 960 }) : image
          const result = mime === 'image/jpeg' ? scaled.toJPEG(82) : scaled.toPNG()
          return result.length < bytes.length ? result : bytes
        })
      let previewWindows: ReturnType<typeof registerPreviewWindows> | undefined
      const agentAttachments = desktopAgentAttachmentHandlers(host, dataDirectory,
        createDesktopRecordingTranscriber(dataDirectory, localEncryption, resolveModelProxy, cloudVoice))
      const resolveEmbedding = createDesktopEmbeddingResolver(dataDirectory, localEncryption)
      const resolveImageGeneration = createDesktopImageGenerationResolver(dataDirectory, localEncryption)
      const agentLogSinks = desktopLogSinks(dataDirectory)
      const invalidHostRequest = () => { throw new DesktopError('invalid_request', 'Agent 宿主能力无效') }
      const scheduledImRpc: DesktopHostRpcHandlers['agent.schedules.im.privateTarget'] =
        (params, signal, method) => scheduledIm(method, params, signal)
      const paidSearchRpc: DesktopHostRpcHandlers['agent.search.deep_research'] =
        (params, signal, method) => paidSearch(method, params, signal)
      host.setHostRequestHandler(createDesktopHostRpcDispatcher({
        'agent.memory.compaction.delegated': () => memorySync.delegated(),
        'agent.memory.history.changed': () => {
          memorySync.wake()
          return null
        },
        'agent.email.accounts': params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          return desktopMail.listAccounts()
        },
        'agent.email.list': (params, signal) => desktopMail.listForAgent(params, signal),
        'agent.email.organize': (params, signal) => desktopMail.organizeForAgent(params, signal),
        'agent.email.attachments': (params, signal) => desktopMail.inspectAgentAttachments(params, signal),
        'agent.email.send': (params, signal) => {
          signal.throwIfAborted()
          return desktopMail.sendForAgent(params, signal)
        },
        'agent.shell.trash': async (params, signal) => {
          const { path, identity, cwd, workspace } = params
          if (typeof path !== 'string' || !isAbsolute(path) || typeof identity !== 'string'
            || typeof cwd !== 'string' || !isAbsolute(cwd)
            || (workspace !== null && (typeof workspace !== 'string' || !isAbsolute(workspace))))
            throw new DesktopError('invalid_request', '废纸篓请求无效')
          const current = await desktopTrashTarget(path, cwd, workspace ?? undefined)
          if (current.path !== path || current.identity !== identity)
            throw new DesktopError('invalid_request', '废纸篓目标已经变化')
          signal.throwIfAborted()
          await shell.trashItem(path)
          return { ok: true }
        },
        'agent.tools.policy': params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          return desktopAgentToolPolicy()
        },
        'agent.chat.reply': ({ sessionId, runId }) => {
          if (typeof sessionId !== 'number' || !Number.isSafeInteger(sessionId) || sessionId < 1 ||
            typeof runId !== 'string' || !/^[A-Za-z0-9:_-]{1,128}$/.test(runId)) return invalidHostRequest()
          // 仅向一个窗口投递提醒，分离面板隐藏后由主窗播放。
          if (chatFab.isPanelFocused() || !mainWindow || mainWindow.isDestroyed())
            chatFab.sendToPanel(DESKTOP_CHANNELS.agentRunChanged, sessionId, undefined, runId)
          else mainWindow.webContents.send(DESKTOP_CHANNELS.agentRunChanged, sessionId, undefined, runId)
          return null
        },
        'agent.clients.changed': params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          projectSyncSchedule.wake('push-local')
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(DESKTOP_CHANNELS.clientsChanged)
          return null
        },
        'agent.mind.changed': params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          previewWorkspaceChanges.publish('mind_changed')
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(DESKTOP_CHANNELS.mindChanged)
          return null
        },
        'agent.log.append': params => {
          if (typeof params.diagnostic !== 'boolean' || typeof params.line !== 'string'
            || params.line.length > 16_384 || !/^[^\r\n]+\n$/.test(params.line))
            throw new DesktopError('invalid_request', 'Agent 日志记录无效')
          const append = params.diagnostic ? agentLogSinks.diagnostic : agentLogSinks.regular
          append(params.line)
          return null
        },
        'agent.schedules.im.privateTarget': scheduledImRpc,
        'agent.schedules.im.decodeGroup': scheduledImRpc,
        'agent.schedules.im.groupCatalog': scheduledImRpc,
        'agent.schedules.im.authorize': scheduledImRpc,
        'agent.schedules.im.deliver': scheduledImRpc,
        'agent.schedules.modelCatalog': params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          return agentModel.listForChat()
        },
        'agent.sessions.deliveryModel': resolveRunModel,
        'agent.schedules.model': resolveRunModel,
        'agent.cloud.authorize': params => {
          return isDesktopByokModelId(params.modelId)
            ? webByokModels.authorize(params.modelId, params.url) : cloudModels.authorize(params.modelId, params.url)
        },
        'agent.memory.resolveReflectionModel': params => {
          if (Object.keys(params).length !== 2) return invalidHostRequest()
          return agentModel.resolveReflectionModel(params.modelIdentity, params.modelId)
        },
        'agent.memory.resolveEmbedding': async params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          return await resolveEmbedding() ?? null
        },
        'agent.media.imageGeneration': async (params, signal) => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          return await resolveImageGeneration() ?? await cloudImage.configuration(signal).catch(() => null)
        },
        'agent.media.generateCloudImage': (params, signal) => cloudImage.generate(params, signal),
        'agent.media.transcribe': (params, signal) => {
          return transcribeDesktopToolAudio(params, signal, (input, requestSignal) =>
            transcribeImVoice(input, requestSignal, async () => !requestSignal.aborted))
        },
        'network.resolveProxy': async params => await egress.resolveOriginProxy(params.origin) ?? null,
        'agent.search.deep_research': paidSearchRpc,
        'agent.search.deep_research.available': paidSearchRpc,
        'agent.search.similar_image_search': paidSearchRpc,
        'agent.search.similar_image_search.available': paidSearchRpc,
        'agent.files.globalSearch': (params, signal) => {
          const { queries, mode, perType } = params
          if (!Array.isArray(queries) || queries.length > 8
            || queries.some(term => typeof term !== 'string' || !term.trim() || [...term].length > 64)
            || (mode !== 'OR' && mode !== 'AND') || typeof perType !== 'number' || !Number.isInteger(perType) || perType < 1 || perType > 200)
            throw new DesktopError('invalid_request', '文件搜索参数无效')
          return files.globalFileSearch(queries, mode, perType, signal)
        },
        'agent.files.downloadTarget': params => {
          if (Object.keys(params).length !== 0 && (Object.keys(params).length !== 1 || typeof params.folderPath !== 'string'))
            return invalidHostRequest()
          return files.agentDownloadTarget(params.folderPath)
        },
        'agent.files.commitDownload': (params, signal) => files.agentCommitDownload(dataDirectory, params, signal),
        'agent.files.recordSkillHistory': params => files.agentRecordSkillHistory(params),
        'agent.files.acquireSkillLock': (params, signal) => files.acquireAgentSkillLock(params.operationId, signal ?? AbortSignal.timeout(30_000)),
        'agent.files.releaseSkillLock': params => files.releaseAgentSkillLock(params.operationId),
        'agent.files.saveAttachment': (params, signal) => files.agentSaveAttachment(params, signal ?? AbortSignal.timeout(30_000)),
        'agent.files.workspaceInstructions': params => {
          if (!(Object.keys(params).length === 1
            && typeof params.directoryId === 'string' && /^[a-f0-9-]{36}$/iu.test(params.directoryId))) return invalidHostRequest()
          return files.agentWorkspaceInstructions(params.directoryId)
        },
        'agent.files.projectWorkspaceBinding': params => {
          if (Object.keys(params).length !== 3) return invalidHostRequest()
          return files.handlers[DESKTOP_CHANNELS.files]!({ action: 'project-workspace-binding',
            projectId: params.projectId, directoryId: params.directoryId, bound: params.bound })
        },
        'agent.files.workspaceList': params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          return files.agentWorkspaceList()
        },
        'agent.files.overview': params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          return files.agentOverview()
        },
        'agent.files.projectOverview': (params, signal) => {
          if (!(Object.keys(params).length === 1
            && typeof params.projectId === 'number' && Number.isSafeInteger(params.projectId) && params.projectId > 0)) return invalidHostRequest()
          return files.agentProjectFileOverview(params.projectId, signal)
        },
        'agent.files.projectPath': params => {
          if (!(Object.keys(params).length === 1
            && typeof params.projectId === 'number' && Number.isSafeInteger(params.projectId) && params.projectId > 0)) return invalidHostRequest()
          return files.agentProjectFilePath(params.projectId)
        },
        'agent.files.workspaceRoot': params => {
          if (!(Object.keys(params).length === 1 && typeof params.directoryId === 'string')) return invalidHostRequest()
          return files.agentWorkspaceRoot(params.directoryId)
        },
        'agent.files.resolveWorkspaceReference': params => {
          if (!(Object.keys(params).length === 1 && typeof params.id === 'string')) return invalidHostRequest()
          return files.resolveWorkspaceReference(params.id)
        },
        'agent.files.resolveDroppedReference': params => {
          if (!(Object.keys(params).length === 1 && typeof params.id === 'string')) return invalidHostRequest()
          return droppedReferences.resolve(params.id, true)
        },
        'agent.files.resolve': params => {
          if (!(Object.keys(params).length === 1 && typeof params.path === 'string')) return invalidHostRequest()
          return files.agentResolveFile(params.path)
        },
        'agent.files.libraryFileReference': (params, signal) => files.agentLibraryFileReference(params, signal),
        'agent.files.present': async (params, signal) => {
          if (params.referenceOnly === true && params.hostIdentity === undefined) {
            return files.agentPresentFileReference(params, signal)
          }
          const hasWorkspaceDirectoryId = typeof params.workspaceDirectoryId === 'string' && params.workspaceDirectoryId.length > 0
          if (typeof params.path === 'string'
            && (params.referenceOnly === undefined || params.referenceOnly === true)
            && (params.workspaceDirectoryId === undefined || hasWorkspaceDirectoryId)
            && Object.keys(params).length === (typeof params.referenceId === 'string' || typeof params.hostIdentity === 'string' ? 2 : 1)
              + Number(params.referenceOnly === true) + Number(hasWorkspaceDirectoryId)) {
            try {
              let file
              if (typeof params.hostIdentity === 'string') {
                file = await files.resolveHostPresentation(params.path, params.hostIdentity)
                if (!file) {
                  signal.throwIfAborted()
                  const { path, hostIdentity } = params
                  const extension = extname(path)
                  const ext = extension.slice(1)
                  const name = basename(path, extension)
                  const reference = await droppedReferences.create(path, hostIdentity)
                  if (params.referenceOnly) return { opened: true, name, ext, path, referenceId: reference.id }
                  const system = shouldOpenFileInSystem(fileOpenPreference, ext)
                  if (system) {
                    if (await shell.openPath(path)) return { error: '无法用系统默认应用打开本机文件' }
                  } else {
                    if (!previewWindows) return { error: '文件预览窗口尚未就绪' }
                    await previewWindows.openExternal({ displayName: name, ext },
                      range => files.hostPresentationContent(path, hostIdentity, range),
                      async () => {
                        await files.resolveHostPresentation(path, hostIdentity)
                        shell.showItemInFolder(path)
                      })
                  }
                  return { opened: true, name, ext, path, system, referenceId: reference.id }
                }
              } else {
                const result = await files.resolvePresentation(
                  params.path,
                  typeof params.referenceId === 'string' ? params.referenceId : undefined,
                  hasWorkspaceDirectoryId ? params.workspaceDirectoryId as string : undefined,
                )
                if (!result.preview) return { error: result.error }
                file = result.preview
              }
              signal.throwIfAborted()
              const name = file.ext ? file.displayName.slice(0, -(file.ext.length + 1)) : file.displayName
              const referenceId = encodeWorkspaceFileReferenceId(file.workspaceFile)
              const target = await files.resolveWorkspaceReference(referenceId)
              if (!target || target.type !== 'file') return { error: '文件已移动或不可访问' }
              signal.throwIfAborted()
              const result = { opened: true, name, ext: file.ext, path: target.path, referenceId }
              if (params.referenceOnly) return result
              const system = shouldOpenFileInSystem(fileOpenPreference, file.ext, file.mimeType)
              if (system) {
                const { directoryId, relativePath: path, identity } = file.workspaceFile
                await files.handlers[DESKTOP_CHANNELS.files]!({ action: 'open', directoryId, path, identity })
              } else {
                if (!previewWindows) return { error: '文件预览窗口尚未就绪' }
                await previewWindows.open({ ...file, displayName: name })
              }
              return { ...result, system }
            } catch (error) {
              signal.throwIfAborted()
              if (error instanceof DesktopError) return { error: error.message }
              if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? ''))
                return { error: '文件已移动或不可访问' }
              throw error
            }
          }
          return invalidHostRequest()
        },
        'agent.files.deleteItem': (params, signal) => files.agentTrashLibraryItem(params, signal),
        'agent.projects.delete': (params, signal) => {
          const id = params.id
          if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return invalidHostRequest()
          const expectedVersion = params.expected_version
          if (expectedVersion !== undefined && (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1))
            return invalidHostRequest()
          const contextId = typeof params.context_id === 'string' && params.context_id.trim()
            ? params.context_id.trim().slice(0, 128) : undefined
          signal.throwIfAborted()
          const payload = {
            id,
            ...(contextId ? { context_id: contextId } : {}),
            ...(expectedVersion !== undefined ? { expected_version: expectedVersion } : {}),
          }
          return files.changeProjectDirectory(id, 'delete',
            () => host.request('projects.board.delete', payload), readLifecycleProject)
        },
        'agent.projects.restoreDirectory': (params, signal) => {
          const id = params.id
          const direction = params.direction
          const name = params.name
          const startDate = params.start_date
          const createdAt = params.created_at
          if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) return invalidHostRequest()
          if (direction !== 'restore' && direction !== 'park') return invalidHostRequest()
          if (typeof name !== 'string' || !name.trim() || Array.from(name).length > 200) return invalidHostRequest()
          if (startDate !== null && (typeof startDate !== 'string' || startDate.length > 32)) return invalidHostRequest()
          if (typeof createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(createdAt)) return invalidHostRequest()
          signal.throwIfAborted()
          return files.moveProjectDirectory(id, direction, { name, startDate, createdAt }, signal)
        },
        'agent.files.openFolder': (params, signal) => {
          if (!(Object.keys(params).length === 2
            && typeof params.path === 'string' && params.path.length <= 4096 && typeof params.referenceOnly === 'boolean')) return invalidHostRequest()
          return files.openAgentFolder(params.path, signal, params.referenceOnly ? undefined : path => shell.openPath(path))
        },
        'agent.im.sendLinks': (params, signal) => imAttachments.sendLinks(params, signal),
        'agent.im.sendAttachment': async (params, signal) => {
          const isQq = params.platform === 'qq'
          if (isQq) report('gateway.qq_file_delivery_started')
          const outcome = await imAttachments.send(params, signal, files.agentReadSendFile,
            (url, active) => openStreamedAgentGet(newImTransport(), url, active), async active => {
              const groupGateway = params.platform === 'feishu' ? feishuGateway
                : params.platform === 'telegram' ? gateway : params.platform === 'qq' ? qqGateway : undefined
              return !!groupGateway && await groupGateway.authorizeGroupTool({ ...params, name: 'send_item' }, active)
            })
          if (isQq) report('gateway.qq_file_delivery_result', { deliveryOutcome: outcome })
          return outcome
        },
        'agent.im.authorizeGroupTool': (params, signal) => {
          const groupGateway = params.platform === 'feishu' ? feishuGateway : params.platform === 'telegram' ? gateway : params.platform === 'qq' ? qqGateway : undefined
          return groupGateway && 'authorizeGroupTool' in groupGateway ? groupGateway.authorizeGroupTool(params, signal) : false
        },
        'agent.im.readGroupMemoryContext': (params, signal) => {
          if (typeof params.ownerId !== 'string') return invalidHostRequest()
          const groupGateway = params.platform === 'feishu' ? feishuGateway : params.platform === 'telegram' ? gateway : params.platform === 'qq' ? qqGateway : undefined
          return groupGateway && 'readGroupMemoryContext' in groupGateway ? groupGateway.readGroupMemoryContext(params, signal) : null
        },
        'agent.im.snapshot': async params => {
          if (Object.keys(params).length !== 0) return invalidHostRequest()
          // 单个 IM 通道凭据损坏或为旧格式时仅将该通道视为未连接，避免阻塞对话 prepare 阶段。
          const [telegram, wechat, feishu, qq] = await Promise.allSettled([
            gateway.snapshot(), wechatPairing.status(), feishuPairing.status(), qqPairing.status(),
          ])
          return {
            telegram: telegram.status === 'fulfilled' && telegram.value.bound && telegram.value.status === 'connected',
            wechat: wechat.status === 'fulfilled' && wechat.value.enabled && wechatGateway.health().running > 0,
            feishu: feishu.status === 'fulfilled' && feishu.value.enabled && feishuGateway.health().running > 0,
            qq: qq.status === 'fulfilled' && qq.value.enabled && qq.value.bound && qqGateway.health().running > 0,
          }
        },
      } satisfies DesktopHostRpcHandlers, invalidHostRequest))
      await host.request('agent.sessions.recoverStartup')
      void host.request('agent.memory.resumeReflections').catch(() => {})
      async function fileContent(url: URL, range: string | null) {
        if (!url.searchParams.has('reference')) return files.content(url, range)
        const variant = url.searchParams.get('thumbnail') === '1' ? 'thumbnail' : 'metadata'
        const file = await droppedReferences.resolve(url.searchParams.get('reference'))
        if (!file) return new Response(null, { status: 404 })
        return files.hostPresentationContent(file.path, file.fileIdentity, null, variant)
      }
      const workspaceSession = activeAccount === null && !workspaces.hasMixedLegacy
        ? session.defaultSession : session.fromPartition('persist:gugu-workspace-' + workspace.uid)
      setDesktopWindowSession(workspaceSession)
      workspaceSession.protocol.handle('gugu-desktop', async (request) => {
        if (request.method !== 'GET') return new Response('界面资源不可用', { status: 405 })
        try {
          const url = new URL(request.url)
          const previewToken = /^\/__local-files\/preview\/([a-f0-9-]{36})$/u.exec(url.pathname)?.[1]
          if (url.host === 'app' && (url.pathname === '/__local-files/content' || previewToken)) {
            const origin = request.headers.get('origin')
            const trustedOrigin = devUiUrl ? new URL(devUiUrl).origin : 'gugu-desktop://app'
            if (origin && origin !== trustedOrigin) return new Response(null, { status: 403 })
            const range = request.headers.get('range')
            const response = previewToken
              ? await previewWindows?.content(previewToken, range) ?? new Response(null, { status: 404 })
              : await fileContent(url, range)
            if (origin) response.headers.set('Access-Control-Allow-Origin', trustedOrigin)
            return response
          }
          return await net.fetch(
            pathToFileURL(await uiResourcePath(request.url, resolve(uiPath, '..'))).href,
          )
        } catch {
          return new Response('界面资源不可用', { status: 404 })
        }
      })
      scope.add(() => { workspaceSession.protocol.unhandle('gugu-desktop') })
      const preload = join(app.getAppPath(), 'dist/preload/index.cjs')
      const mainWindowSize = createMainWindowSizeStore(dataDirectory)
      let mainWindow: BrowserWindow | undefined
      let mainWindowLoad: Promise<void> | undefined
      function openExternalLink(url: string, fallbackUrl?: string) {
        void shell.openExternal(url).catch(error => {
          if (fallbackUrl) return shell.openExternal(fallbackUrl)
          throw error
        }).catch(() => { console.warn('无法打开外部链接') })
      }
      const chatFab = registerChatFabWindow({
        ipc: scope.ipc,
        openExternalLink,
        dataDirectory,
        uiUrl: trustedUiUrl,
        preload: join(app.getAppPath(), 'dist/preload/chat-fab.cjs'),
        panelPreload: preload,
        trustsSelectionSource: event => previewWindows?.trustsSelection(event) === true,
        createDroppedReference: path => droppedReferences.create(path, undefined, true),
        mainWindow: () => mainWindow,
        enabled: () => !smoke && !closing && !quitting && !process.env.WAYLAND_DISPLAY,
      })
      sendToChatPanel = chatFab.sendToPanel
      gateway.onConnectionChanged(() => broadcastChatEvent(DESKTOP_CHANNELS.telegramConnectionChanged))
      host.onAgentRunChanged((sessionId, runId, interactionChanged) => {
        if (runId) void desktopTrack?.uploadAiActivity(
          () => host.request<boolean>('preferences.agentRunUsedAi', { sessionId, runId }),
        )
        broadcastChatEvent(DESKTOP_CHANNELS.agentRunChanged, sessionId, interactionChanged)
      })
      function bindChatFab(window: BrowserWindow) {
        const stop = chatFab.watchMain(window)
        scope.add(() => { if (!window.isDestroyed()) stop() })
      }
      const workspaceWindowOrder = createWorkspaceWindowOrder()
      scope.add(workspaceWindowOrder.dispose)
      const createWindow = async (staging = false) => {
        const size = staging ? previousBounds : smoke ? undefined : mainWindowSize.read()
        const display = size?.x !== undefined && size.y !== undefined
          ? screen.getDisplayMatching({ ...size, x: size.x, y: size.y })
          : screen.getPrimaryDisplay()
        const window = new BrowserWindow(
          { ...windowOptions(preload, smoke, size ? { size, workArea: display.workArea } : undefined), ...(staging ? { show: false } : {}) },
        )
        if (process.platform === 'win32') window.setMenuBarVisibility(false)
        mainWindow = window
        workspaceWindow = window
        if (!staging) bindChatFab(window)
        workspaceWindowOrder.track(window, true)
        if (!smoke) {
          const saveBounds = () => {
            try {
              mainWindowSize.save(window.getNormalBounds())
            } catch {
              console.warn('无法保存主窗口位置和尺寸')
            }
          }
          window.on('close', saveBounds)
          window.on('minimize', saveBounds)
        }
        if (desktopPlatform().mac) {
          window.on('close', event => {
            if (closing || quitting || transitioning || applicationClosing || window !== mainWindow) return
            event.preventDefault()
            window.hide()
          })
        }
        window.once('closed', () => {
          if (mainWindow !== window) return
          mainWindow = undefined
          mainWindowLoad = undefined
        })
        secureWindow(window, openExternalLink, {
          uiUrl: trustedUiUrl,
          ...desktopPlatform().microphone,
        }, trustedUiUrl)
        try {
          mainWindowLoad = window.loadURL(devUiUrl ?? uiUrl)
          await mainWindowLoad
          return window
        } catch (error) {
          if (window.isDestroyed()) return window
          window.destroy()
          throw error
        }
      }
      openMainWindow = () => {
        if (closing || quitting || transitioning) return
        desktopPlatform().showApp?.(app)
        if (!mainWindow) {
          void createWindow().catch(error => report('host.start_failed', { error }))
          return
        }
        if (mainWindow.isMinimized()) mainWindow.restore()
        mainWindow.show()
        mainWindow.focus()
      }
      async function sendMenuCommand(command: ApplicationMenuCommand) {
        if (closing || quitting) return
        openMainWindow()
        const target = mainWindow
        await mainWindowLoad
        if (target && target === mainWindow && !target.isDestroyed()) {
          target.webContents.send(applicationMenuChannels.command, command)
        }
      }
      function runMenuCommand(command: ApplicationMenuCommand) {
        void sendMenuCommand(command).catch(error => report('host.start_failed', { error }))
      }
      let pendingArchive: { id: string; path: string; digest: string } | undefined
      let handlingArchive = false
      const localSeed = createLocalWorkspaceSync({
        readSession: remoteSessionStore.read,
        source: () => workspaces.resolve(null),
        destination: host,
        launch: (database, root, owner) => CoreHost.launch(runtime.node, runtime.entry, database, runtime.manifest,
          undefined, root, runtime.workerEntry, runtime.agentRuntimeModule, report, mediaToolsDirectory, owner, true, false, smoke ? undefined : installationDirectory),
      })
      scope.add(localSeed.stop)
      const lab = !app.isPackaged && devUiUrl && !smoke
        ? developmentUpdate(app.getAppPath(), app.getVersion(), fn => scope.add(fn)) : null
      const releaseOrigin = process.env.GUGU_RELEASE_API_ORIGIN?.trim()
      const updater = createDesktopUpdater(
        lab ?? (!smoke && releaseOrigin ? desktopReleases(releaseOrigin, app.getVersion(), remoteFetch)
          : app.isPackaged && existsSync(join(resource, 'app-update.yml')) ? createElectronUpdateBackend(() => useSystemProxy) : null),
        async () => {
          await closeDesktop()
          quitting = true
        },
        () => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(desktopUpdateChannels.changed, updateStatus())
        },
        url => shell.openExternal(url),
          async message => { await dialog.showMessageBox({ type: 'info', message }) },
      )
      const updateStatus = (): DesktopUpdateStatus => ({ currentVersion: app.getVersion(), ...updater.status() })
      const updateSchedule = updater.status().state === 'disabled' ? undefined : scheduleChecks(
        silent => updater.check(silent), () => closing || suspended,
      )
      if (updateSchedule) scope.add(updateSchedule.stop)
      let installDialogOpen = false
      async function confirmUpdateInstall() {
        if (installDialogOpen || updater.status().state !== 'downloaded') return
        if (updater.status().downloadOnly) {
          await dialog.showMessageBox({ message: '差分测试包已下载并校验，不会安装或重启。' })
          return
        }
        installDialogOpen = true
        try {
          const install = await dialog.showMessageBox({
            message: '更新已下载并校验。安装会关闭本地工作台，并可能中断正在执行的任务。',
            buttons: ['稍后', '安装并重启'],
            defaultId: 0,
            cancelId: 0,
          })
          if (install.response === 1) await updater.install(true)
        } finally {
          installDialogOpen = false
        }
      }
      const handlers: import('./adapters/ipc/types.js').IpcHandlers = {
        [desktopUpdateChannels.command]: async command => {
          if (command === 'check') await (updateSchedule?.run() ?? updater.check())
          else if (command === 'download') await updater.download()
          else if (command === 'install') await confirmUpdateInstall()
          else if (command !== 'status') throw new DesktopError('invalid_request', '更新操作无效')
          return updateStatus()
        },
        ...desktopLogHandlers(dataDirectory),
        [DESKTOP_CHANNELS.createDroppedFileReference]: (path: unknown, allowFolder: unknown) => {
          if (typeof path !== 'string') throw new DesktopError('invalid_request', '文件路径无效')
          return droppedReferences.create(path, undefined, allowFolder === true)
        },
        [DESKTOP_CHANNELS.checkLocalNetworkPermission]: () => checkMacLocalNetworkPermission(),
        [DESKTOP_CHANNELS.openLocalNetworkSettings]: async () => {
          await openMacPrivacyPane('localNetwork', app)
          return null
        },
        [DESKTOP_CHANNELS.openDroppedFileReference]: async (id: unknown) => {
          const file = await droppedReferences.resolve(id, true)
          if (!file) throw new DesktopError('not_found', '文件已移动或无法访问')
          const extension = extname(file.path)
          const ext = extension.slice(1)
          const name = basename(file.path, extension)
          // 与 Agent 本机文件展示保持一致：非文件夹且用户偏好为预览时，走桌面独立文件预览窗口。
          if (file.type !== 'folder' && previewWindows && !shouldOpenFileInSystem(fileOpenPreference, ext)) {
            await previewWindows.openExternal({ displayName: name, ext },
              range => files.hostPresentationContent(file.path, file.fileIdentity, range),
              async () => {
                await files.resolveHostPresentation(file.path, file.fileIdentity)
                shell.showItemInFolder(file.path)
              })
            return null
          }
          if (await shell.openPath(file.path)) throw new DesktopError('unsupported', '系统无法打开此文件')
          return null
        },
        ...workspaceHandlers(host, () => sandboxDiagnostics(host, report), files.globalFileSearch, async id => {
          const file = id.startsWith('drop-') ? await droppedReferences.resolve(id) : await files.resolveWorkspaceReference(id)
          return file && file.type !== 'folder' ? Array.from(basename(file.path)).slice(0, 255).join('') : null
        }),
        [DESKTOP_CHANNELS.deleteBoardProject]: (id: unknown) =>
          files.changeProjectDirectory(id, 'delete',
            () => host.request('projects.board.delete', { id, context_id: DESKTOP_PROJECTS_UNDO_CONTEXT }), readLifecycleProject),
        [DESKTOP_CHANNELS.restoreBoardProject]: (id: unknown) =>
          files.changeProjectDirectory(id, 'restore', () => host.request('projects.board.restore', { id }), readLifecycleProject),
        [DESKTOP_CHANNELS.purgeBoardProject]: (id: unknown) =>
          files.changeProjectDirectory(id, 'purge', () => host.request('projects.board.purge', { id }), readLifecycleProject),
        [DESKTOP_CHANNELS.appearance]: async (options?: unknown) => {
          if (options && typeof options === 'object' && 'refreshRemote' in options && options.refreshRemote === true)
            void preferenceSync.refresh()
          const saved = await host.request<DesktopAppearancePreferences>('preferences.desktop.get')
          return { ...saved, ...preferenceSync.overlay(), shareUsageStatistics: workspaces.usageStatisticsEnabled(saved.shareUsageStatistics) }
        },
        [DESKTOP_CHANNELS.updateAppearance]: async (patch: unknown) => {
          const local = await preferenceSync.save(patch)
          const saved = local && typeof local === 'object' && !Array.isArray(local) && Object.keys(local).length === 0
            ? await host.request<DesktopAppearancePreferences>('preferences.desktop.get')
            : await host.request<DesktopAppearancePreferences>('preferences.desktop.update', { patch: local })
          if (local && typeof local === 'object' && Object.hasOwn(local, 'shareUsageStatistics'))
            await workspaces.setDeviceUsageStatistics(saved.shareUsageStatistics === true)
          const updated = { ...saved, ...preferenceSync.overlay(), shareUsageStatistics: workspaces.usageStatisticsEnabled(saved.shareUsageStatistics) }
          localLocale = saved.locale
          applyMenuLocale(updated.locale)
          const proxyChanged = useSystemProxy !== (updated.useSystemProxy === true)
          useSystemProxy = updated.useSystemProxy === true
          fileOpenPreference = updated.fileOpenPreference
          keepGatewayOnline = updated.keepGatewayOnline !== false
          desktopTrack?.setEnabled(updated.shareUsageStatistics === true)
          gatewayPower?.update()
          broadcastChatEvent(DESKTOP_CHANNELS.preferencesChanged)
          if (proxyChanged) {
            // QQ/飞书长连接在握手时选定代理，切换系统代理后重连以应用新路由。
            feishu?.refresh()
            qq?.refresh()
          }
          return updated
        },
        ...resourceHandlers(host, resolveModelProxy, createDesktopClawHubInstaller({
          dataRoot: filesRoot, ownerId: workspace.uid, resolveProxy: resolveModelProxy,
          commit: files.installSkillPackage,
        }), () => listUserSkillBundles(filesRoot, workspace.uid), files.updateSkillDocument, files.deleteSkillPackage,
        mode => files.handlers[DESKTOP_CHANNELS.files]!({ action: mode === 'undo' ? 'undo-trash' : 'redo-trash', directoryId: 'skill-packages' }) as Promise<{ changed: boolean }>,
        createDesktopFileSkillCreator({ dataRoot: filesRoot, ownerId: workspace.uid, commit: files.installSkillPackage,
          async tools() {
            const names = new Set<string>()
            let offset: number | null = 0
            while (offset !== null) {
              const page: { tools: { name: string }[]; nextOffset: number | null } = await host.request('skills.tools', { offset })
              for (const tool of page.tools) names.add(tool.name)
              offset = page.nextOffset
            }
            return names
          },
        }), createDesktopCalendarSync(host, process.env, () => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(DESKTOP_CHANNELS.calendarSyncChanged)
        }, localEncryption)),
        ...agentSessionHandlers(host, agentModel, undefined, resolveEmbedding,
          attachIds => removeDesktopAgentAttachmentFiles(dataDirectory, attachIds), workspaceCommands),
        ...agentAttachments,
        ...telegramHandlers(gateway),
        ...pairingHandlers('wechat', wechatPairing, wechatGateway.health),
        ...pairingHandlers('feishu', feishuPairing, feishuGateway.health),
        ...pairingHandlers('qq', qqPairing, qqGateway.health),
        ...agentModelHandlers(agentModel),
        ...auxiliaryModelHandlers(dataDirectory, localEncryption, resolveModelProxy,
          () => host.request('agent.memory.invalidateEmbedding'), cloudVoice, cloudImage, webByokModels),
        ...files.handlers,
        ...desktopMail.handlers,
        [DESKTOP_CHANNELS.syncLocalWorkspace]: target => {
          if (handlingArchive) throw new DesktopError('conflict', '正在处理归档')
          return localSeed.sync(target)
        },
        [DESKTOP_CHANNELS.preflightBusinessArchive]: async () => {
          if (handlingArchive || localSeed.isBusy()) throw new DesktopError('conflict', '正在处理同步或归档')
          handlingArchive = true
          pendingArchive = undefined
          try {
            const options: Electron.OpenDialogOptions = {
              properties: ['openFile'], filters: [{ name: 'ZIP', extensions: ['zip'] }],
            }
            const selected = await fileDialogs.open(options)
            const path = selected.filePaths[0]
            if (selected.canceled || !path) return null
            const { digest, added, skipped } = await host.request<{ digest: string; added: number; skipped: number }>(
              'preferences.preflightBusinessArchive', { path })
            const id = randomUUID()
            pendingArchive = { id, path, digest }
            return { id, added, skipped }
          } finally { handlingArchive = false }
        },
        [DESKTOP_CHANNELS.applyBusinessArchive]: async (id: unknown) => {
          if (handlingArchive || localSeed.isBusy() || !pendingArchive || pendingArchive.id !== id)
            throw new DesktopError('conflict', '请重新预检需要导入的归档')
          const { path, digest } = pendingArchive
          handlingArchive = true
          try {
            const { added, skipped } = await host.request<{ added: number; skipped: number }>(
              'preferences.applyBusinessArchive', { path, digest })
            pendingArchive = undefined
            return { added, skipped }
          } finally { handlingArchive = false }
        },
        [DESKTOP_CHANNELS.exportBusinessArchive]: async (selection?: unknown) => {
          let includeDrafts = true
          let includeImMemory = false
          if (selection !== undefined) {
            if (typeof selection !== 'object' || selection === null
              || !('includeDrafts' in selection) || typeof selection.includeDrafts !== 'boolean'
              || !('includeImMemory' in selection) || typeof selection.includeImMemory !== 'boolean')
              throw new DesktopError('invalid_request', '导出范围无效')
            includeDrafts = selection.includeDrafts
            includeImMemory = selection.includeImMemory
          }
          const options = { defaultPath: `gugu-export-${randomUUID().slice(0, 12)}.zip`, filters: [{ name: 'ZIP', extensions: ['zip'] }] }
          const result = await fileDialogs.save(options)
          if (result.canceled || !result.filePath) return null
          const directory = await mkdtemp(join(dirname(result.filePath), '.gugu-export-'))
          const temporary = join(directory, 'archive.zip')
          try {
            await host.request('preferences.exportBusinessArchive', { path: temporary, includeDrafts, includeImMemory })
            await rename(temporary, result.filePath)
          } catch (error) {
            if (error instanceof DesktopError) throw error
            throw new DesktopError('storage_error', '归档保存失败')
          } finally {
            await rm(directory, { recursive: true, force: true }).catch(() => {})
          }
          return null
        },
        ...desktopTerminalHandlers(host, files.personalRoot, {
          scope: workspace.uid,
          list: files.agentWorkspaceList,
          async resolve(id) {
            if (id.startsWith('project:')) {
              const project = await readProject(Number(id.slice(8)))
              if (project.archived || project.deletedAt || project.status !== 'active')
                throw new DesktopError('forbidden', '只能绑定进行中的项目')
            }
            return files.terminalRoot(id)
          },
        }),
        ...scheduleHandlers(host, deliverLocalReminder, true, () => projectSyncSchedule.wake('notices')),
        [DESKTOP_CHANNELS.projectSyncRevision]: async () => projectSyncEpoch + ':' + projectSyncRevision,
        ...createRemoteFeedbackHandlers(remoteSessionStore, remoteFetch),
        ...createRemoteNotificationHandlers(remoteSessionStore, remoteFetch, createRemoteNotificationCache(dataDirectory, localEncryption)),
        ...createRemoteAccountHandlers(remoteSessionStore, createRemoteAuthClient(remoteFetch), createRemoteByokClient(bindRemoteSession(remoteFetch)), getDeviceId, projectSync, projectSyncSchedule.register,
          createTaskNoticeSync(host, remoteFetch, () => projectSyncSchedule.wake('notices'), localNotificationsChanged), memorySync, switchWorkspace, () => {
            if (switching || closing || transitioning || applicationClosing || localSeed.isBusy() || handlingArchive)
              throw new DesktopError('conflict', '请等工作区切换、同步或归档完成后再修改账号安全设置')
            handlingArchive = true
            return () => { handlingArchive = false }
          }, cloudModels.rememberBalance),
      }
      if (devUiUrl && previewSocket && previewSecret) {
        const previewAgent = await startDesktopPreviewAgent(previewSocket, previewSecret, handlers,
          (ready, signal) => host.whenIdle(() => {
            if (closing || suspended) throw new DesktopError('closed', '桌面应用正在暂停或退出')
            ready()
            app.quit()
          }, signal),
          listener => host.onAgentRunChanged((sessionId, _runId, interactionChanged) => listener(sessionId, interactionChanged)),
          devNode ? signal => host.whenIdle(async () => {
            if (closing) throw new DesktopError('closed', '桌面应用正在退出')
            stopReminders?.()
            try {
              await host.pause()
              await host.start()
              if (!closing) startReminders()
              void host.request('agent.memory.resumeReflections').catch(() => {})
            } catch (error) {
              report('host.start_failed', { error })
              throw error
            }
          }, signal) : undefined, { ...files, content: fileContent }, (method, params, signal) => {
            if (method === 'agent.schedules.im.groupCatalog')
              return host.request('schedules.groupCatalog', { platform: params.platform })
            return scheduledIm(method, params, signal)
          }, previewWorkspaceChanges.stream, notify => {
            notificationListeners.add(notify)
            return () => { notificationListeners.delete(notify) }
          }, notify => {
            preferenceListeners.add(notify)
            return () => { preferenceListeners.delete(notify) }
          }, { uid: workspace.uid, available: () => !switching })
        scope.add(() => new Promise<void>((resolve, reject) => {
          previewAgent.close(error => error ? reject(error) : resolve())
          previewAgent.closeAllConnections()
        }))
      }
      const projectWindows = registerProjectWindows({
        ipc: scope.ipc,
        trackWindow: workspaceWindowOrder.track,
        mainWindow: () => mainWindow, uiUrl: trustedUiUrl, preload, quitting: () => quitting,
        trustsChatPanel: chatFab.trustsPanel, readProject, dataDirectory, isWorkspaceBoundToProject: files.isWorkspaceBoundToProject,
      })
      const previewWindowManager = registerPreviewWindows({
        ipc: scope.ipc,
        openExternalLink,
        trackWindow: workspaceWindowOrder.track,
        mainWindow: () => mainWindow, uiUrl: trustedUiUrl, preload, dataDirectory,
        trustsProject: projectWindows.trusts,
        trustsChatPanel: chatFab.trustsPanel,
        reference: command => files.handlers[DESKTOP_CHANNELS.files]!(command),
        listDirectory: (directoryId, path) => files.handlers[DESKTOP_CHANNELS.files]!({ action: 'list', directoryId, path }) as ReturnType<NonNullable<Parameters<typeof registerPreviewWindows>[0]['listDirectory']>>,
        resolveLibraryPath: files.resolvePresentation,
        readAttachment: id => readDesktopAgentAttachment(host, dataDirectory, id, undefined, true),
        reveal: ({ directoryId, relativePath: path, identity }) =>
          files.handlers[DESKTOP_CHANNELS.files]!({ action: 'reveal', directoryId, path, identity }),
      })
      previewWindows = previewWindowManager
      scope.ipc.handle(DESKTOP_CHANNELS.startAppBundleDrag, event => {
        const isTrusted = !!mainWindow && trustedCaller(event, [mainWindow], trustedUiUrl)
        return desktopReply(isTrusted, async () => {
          await startMacAppBundleDrag(event.sender, app)
          return null
        })
      })
      scope.ipc.handle(DESKTOP_CHANNELS.startFileDrag, (event, directoryId: unknown, path: unknown, preview: unknown) => {
        const isTrusted = async () => (!!mainWindow && trustedCaller(event, [mainWindow], trustedUiUrl))
          || projectWindows.trusts(event, DESKTOP_CHANNELS.startFileDrag, directoryId)
        return desktopReply(isTrusted(), async () => {
          const paths: unknown[] = Array.isArray(path) ? [...new Set<unknown>(path)] : [path]
          if (!paths.length || !paths.every(item => typeof item === 'string'))
            throw new DesktopError('invalid_request', '请选择要拖出的文件或文件夹')
          const resolved = await Promise.all(paths.map(item => files.resolveFileForDrag(directoryId, item)))
          const file = resolved[0]!
          const cardImage = typeof preview === 'string' && preview.length <= 1_500_000 && preview.startsWith('data:image/png;base64,')
            ? nativeImage.createFromDataURL(preview) : undefined
          const icon = cardImage && !cardImage.isEmpty() ? cardImage : await app.getFileIcon(file, { size: 'normal' })
          if (!await isTrusted()) throw new DesktopError('forbidden', '当前窗口无法拖出文件')
          if (icon.isEmpty()) throw new DesktopError('unsupported', '无法获取系统文件图标')
          event.sender.send(DESKTOP_CHANNELS.nativeFileDragSource, resolved)
          try { event.sender.startDrag(resolved.length === 1 ? { file, icon } : { file, files: resolved, icon }) }
          catch (error) {
            if (!event.sender.isDestroyed()) event.sender.send(DESKTOP_CHANNELS.nativeFileDragSource, null)
            throw error
          }
          return null
        })
      })
      registerDesktopIpc(scope.ipc, handlers, {
        authorize: async (event, channel, args) =>
          !switching && ((!!mainWindow && trustedCaller(event, [mainWindow], trustedUiUrl) && allowsDesktopRequest('main', channel, args[0]))
          || (chatFab.trustsPanel(event) && allowsDesktopRequest('chat', channel, args[0], args[1]))
          || await projectWindows.trusts(event, channel, args[0])
          || previewWindowManager.trusts(event, channel, args[0])),
        onResult: (event, channel, result) => {
          if (channel === DESKTOP_CHANNELS.updateBoardProject)
            projectWindows.publishUpdate(event.sender, result as Parameters<typeof projectWindows.publishUpdate>[1])
        },
      })
      if (cliSettings) {
        const { automatic, port, token } = cliSettings
        try {
          const cli = await startDesktopCli(port, token, new Map<string, DesktopCliCommand>([
            ['projects:GET', (_id, _input, collection, offset) => host.request('projects.board.list', { collection, offset })],
            ['projects:GET/id', id => host.request('projects.board.get', { id })],
            ['projects:POST', (_id, fields) => host.request('projects.board.create', { fields })],
            ['projects:PATCH/id', async (id, { version, ...fields }) => {
              if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1)
                throw new DesktopError('invalid_request', '需要当前项目版本')
              return host.request('projects.board.update', { id, version, fields })
            }],
            ['projects:DELETE/id', id => handlers[DESKTOP_CHANNELS.deleteBoardProject]!(id)],
            ['projects:POST/id/restore', id => handlers[DESKTOP_CHANNELS.restoreBoardProject]!(id)],
            ['calendar:GET', () => handlers[DESKTOP_CHANNELS.calendar]!()],
            ['calendar:POST', (_id, { title, date, ...details }) =>
              handlers[DESKTOP_CHANNELS.createCalendarEvent]!(title, date, details)],
            ['calendar:PATCH/id', (id, body) => handlers[DESKTOP_CHANNELS.updateCalendarEvent]!(id, body)],
            ['calendar:DELETE/id', (id, body) => handlers[DESKTOP_CHANNELS.deleteCalendarEvent]!(id, body.version)],
            ['note:GET', () => handlers[DESKTOP_CHANNELS.notes]!()],
            ['note:POST', (_id, body) => host.request('mind.notes.create', body)],
            ['note:PATCH/id', (id, body) => handlers[DESKTOP_CHANNELS.updateNote]!(id, body)],
            ['note:DELETE/id', id => handlers[DESKTOP_CHANNELS.deleteNote]!(id)],
            ['canvas:GET', () => handlers[DESKTOP_CHANNELS.canvases]!()],
            ['canvas:POST', (_id, body) => handlers[DESKTOP_CHANNELS.createCanvas]!(body.title)],
            ['canvas:PATCH/id', (id, body) => handlers[DESKTOP_CHANNELS.updateCanvas]!(id, body)],
            ['canvas:DELETE/id', id => handlers[DESKTOP_CHANNELS.deleteCanvas]!(id)],
            ['canvas:GET/id/items', id => handlers[DESKTOP_CHANNELS.canvasItems]!(id)],
            ['canvas:GET/id/relations', id => handlers[DESKTOP_CHANNELS.canvasRelations]!(id)],
            ['schedule:GET', () => handlers[DESKTOP_CHANNELS.scheduleTask]!({ action: 'list' })],
            ['schedule:GET/id', id => host.request('schedules.get', { id })],
            ['schedule:POST', (_id, fields) => handlers[DESKTOP_CHANNELS.scheduleTask]!({ action: 'create', fields })],
            ['schedule:PATCH/id', (id, fields) => handlers[DESKTOP_CHANNELS.scheduleTask]!({ action: 'update', id, fields })],
            ['schedule:DELETE/id', id => handlers[DESKTOP_CHANNELS.scheduleTask]!({ action: 'delete', id })],
          ]))
          let connectionFile: string | undefined
          scope.add(async () => {
            const stopped = new Promise<void>(resolve => cli.close(() => resolve()))
            cli.closeAllConnections()
            await stopped
            if (connectionFile) await rm(connectionFile, { force: true })
          })
          if (automatic) {
            connectionFile = await publishCliConnection(cli, dataDirectory, token)
            if (desktopPlatform().mac)
              await registerMacCli(app.getPath('home'), process.resourcesPath, connectionFile,
                devNode ? { node: devNode, entry: join(app.getAppPath(), 'dist', 'cli', 'gugu.cjs') } : undefined)
          }
        } catch {
          report('host.start_failed', { error: new Error('桌面 CLI 入口启动失败') })
        }
      }
      async function checkForUpdates() {
        try {
          if (updater.status().state !== 'downloaded') {
            await (updateSchedule?.run() ?? updater.check())
            if (updater.status().state !== 'available') {
              await dialog.showMessageBox({
                message: '当前没有可用更新',
              })
              return
            }
            const download = await dialog.showMessageBox({
              message: '发现新版本，是否下载更新？',
              buttons: ['取消', '下载'],
              defaultId: 0,
              cancelId: 0,
            })
            if (download.response !== 1) return
            await updater.download()
          }
          await confirmUpdateInstall()
        } catch {
          await dialog.showMessageBox({
            type: 'error',
            message: '更新未完成，请重新启动当前版本后检查更新状态',
          })
        }
      }
      function refreshTrayMenu() {
        if (!tray || tray.isDestroyed()) return
        tray.setContextMenu(Menu.buildFromTemplate(buildStatusMenu(
          menuLocale, desktopPlatform().mac, openMainWindow, () => runMenuCommand('new-note'),
        )))
      }
      function refreshApplicationMenus() {
        Menu.setApplicationMenu(Menu.buildFromTemplate(buildApplicationMenu({
          locale: menuLocale,
          mac: desktopPlatform().mac,
          canUpdate: updater.status().state !== 'disabled',
          checkForUpdates,
          sendCommand: runMenuCommand,
        })))
        refreshTrayMenu()
      }
      refreshApplicationMenus()
      if (process.platform === 'win32') {
        scope.ipc.on('gugu:window-chrome', (event, action: unknown) => {
          if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame?.parent !== null) return
          if (action === 'minimize') mainWindow.minimize()
          else if (action === 'maximize') {
            if (mainWindow.isMaximized()) mainWindow.unmaximize()
            else mainWindow.maximize()
          } else if (action === 'close') mainWindow.close()
          else if (typeof action === 'string') {
            const menu = Menu.getApplicationMenu()?.items.find(item => item.id === action)?.submenu
            menu?.popup({ window: mainWindow, y: 52 })
          }
        })
      }
      function startReminders() {
        stopReminders?.()
        stopReminders = startLocalReminders(host, () => {
          for (const notify of notificationListeners) notify()
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(DESKTOP_CHANNELS.scheduleChanged)
        }, error => report('scheduled_tasks.check_failed', { error }))
      }
      let sleepTransition = Promise.resolve()
      const onSuspend = () => {
        if (closing || suspended) return
        suspended = true
        syncEvents.stop()
        memorySync.setSession(null)
        sleepGeneration++
        gatewayPower?.release()
        stopReminders?.()
        // 系统休眠保留 Core，唤醒后仍由原运行持有者校验租约。
        sleepTransition = sleepTransition.then(async () => {
          if (!closing) await Promise.all(gateways.map(gateway => gateway.suspend()))
        }).catch(error => report('host.stop_failed', { error }))
      }
      const onResume = () => {
        if (closing || !suspended) return
        const generation = sleepGeneration
        void sleepTransition.then(async () => {
          if (closing || generation !== sleepGeneration || !suspended) return
          await host.start()
          await host.request('agent.sessions.recoverStartup')
          if (closing || generation !== sleepGeneration || !suspended) return
          suspended = false
          updateSchedule?.wake()
          const session = await remoteSessionStore.read().catch(() => null)
          memorySync.setSession(session)
          syncEvents.start(session)
          projectSyncSchedule.wake()
          gatewayPower?.update()
          startReminders()
          if (!smoke) await Promise.all(gateways.map(gateway => gateway.resume()))
        }).catch(error => report('host.start_failed', { error }))
      }
      const onActivate = () => workspaceWindowOrder.activateFromDock(openMainWindow)
      activateWorkspace = () => {
        if (closing || quitting || transitioning || chatFab.hasVisibleDetachedWindow()) return
        const front = workspaceWindowOrder.front()
        if (front) front.focus()
        else openMainWindow()
      }
      powerMonitor.on('suspend', onSuspend)
      powerMonitor.on('resume', onResume)
      app.on('activate', onActivate)
      scope.add(() => {
        powerMonitor.off('suspend', onSuspend)
        powerMonitor.off('resume', onResume)
        app.off('activate', onActivate)
      })
      const { tray: trayPlatform } = desktopPlatform()
      if (trayPlatform) {
        tray = new Tray(trayPlatform.icon(app, join(app.getAppPath(), 'assets')))
        if (process.platform === 'win32') {
          const updateIcons = () => {
            for (const window of BrowserWindow.getAllWindows()) {
              if (!window.isDestroyed()) window.setIcon(join(app.getAppPath(), 'assets', nativeTheme.shouldUseDarkColors ? 'icon-win-dark.ico' : 'icon-win-light.ico'))
            }
            if (tray && !tray.isDestroyed()) tray.setImage(trayPlatform.icon(app, join(app.getAppPath(), 'assets')))
          }
          nativeTheme.on('updated', updateIcons)
          scope.add(() => { nativeTheme.off('updated', updateIcons) })
        }
        tray.setToolTip('咕咕')
        refreshTrayMenu()
        if (trayPlatform.openOnClick) tray.on('click', openMainWindow)
      }
      await beforeWindow?.()
      if (activeAccount?.provider === 'managed') void cloudModels.list().catch(() => {})
      if (reusePreviousWindow && previousWindow && !previousWindow.isDestroyed()
        && previousWindow.webContents.session === workspaceSession) {
        existingWindows.delete(previousWindow)
        mainWindow = workspaceWindow = previousWindow
        previousWindow.once('closed', () => {
          if (mainWindow === previousWindow) mainWindow = undefined
        })
        bindChatFab(previousWindow)
        workspaceWindowOrder.track(previousWindow, true)
      }
      const window = mainWindow ?? await createWindow(Boolean(previousWindow))
      if (window.isDestroyed()) throw new DesktopError('startup_failed', '工作区窗口未能打开')
      await mainWindowLoad
      return () => {
        if (previousWindow && previousWindow !== window) {
          bindChatFab(window)
          if (previousMaximized) window.maximize()
          window.show()
          window.focus()
          // 保留旧窗口到原登录或退出请求获知切换结果。
          setImmediate(() => { if (!previousWindow.isDestroyed()) previousWindow.destroy() })
        }
        startReminders()
        report('host.started')
        if (!smoke && !closing) {
          for (const gateway of gateways)
            void Promise.resolve().then(() => gateway.start()).catch(error => report('gateway.degraded', { error }))
        }
      }
    } catch (error) {
      // 即使新 Core 先启动失败，也要等旧宿主收尾完成后才能清理新宿主或恢复原工作区。
      await previousShutdown?.catch(reportStopError)
      await closeDesktop(previousWindow)
      throw error
    }
  }

  void app.whenReady().then(async () => {
      let account: Awaited<ReturnType<typeof installationSessions.read>> = null
      try {
        account = await installationSessions.read()
      } catch (error) {
        if (!isDesktopCredentialDecryptError(error)) throw error
        await installationSessions.backupAndReset()
        if (!smoke && !devUiUrl)
          await dialog.showMessageBox({
            type: 'warning',
            message: '旧版登录状态无法读取，已自动备份并重置，请在打开后重新登录（本地工作区数据不受影响）。',
          })
      }
      if (!smoke) startProviderList(installationDirectory)
      const workspaces = await createDesktopWorkspaces(installationDirectory, filesRoot, account !== null)
      if (workspaces.migrated && account) {
        await installationSessions.clear()
        account = null
      }
      const ready = await startWorkspace(workspaces, account)
      ready()
    })
    .catch(async error => {
      report('host.start_failed', { error })
      if (devUiUrl && previewSocket)
        console.error('桌面预览启动失败：' + (error instanceof DesktopError ? error.code : 'internal_error'))
      else if (!smoke)
        await dialog.showMessageBox({
          type: 'error',
          message:
            error instanceof DesktopError
              ? error.message
              : '桌面启动失败，请检查匹配的运行时制品与数据状态',
        })
      process.exitCode = 1
      quitting = true
      app.exit(1)
    })
}
