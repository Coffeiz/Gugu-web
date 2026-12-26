import { createDesktopHostRpcDispatcher } from '@gugu/core/desktop/host-rpc'
import { createLocalWorkspaceSync } from '../../src/main/modules/auth/local-seed.ts'
import { desktopMediaTools, desktopMediaToolsDirectory } from '../../src/main/modules/agent/media-tools.ts'
import { createDesktopImVoiceTranscriber, createDesktopVoiceTranscriber } from '../../src/main/modules/agent/auxiliary-model.ts'
import { transcribeDesktopToolAudio } from '../../src/main/modules/agent/media-transcription.ts'
import { createImAudioProcessor } from '@gugu/gateway/media/audio'
import { bindDesktopScheduledIm } from '../../src/main/modules/scheduled-tasks/im.ts'
import { createDesktopPaidSearchHost } from '../../src/main/modules/agent/paid-search-host.ts'
import { MAX_DESKTOP_SEARCH_IMAGE_BYTES } from '@gugu/core/agent/search-contracts'
import { createDesktopMailService } from '../../src/main/modules/mail/index.ts'
import { createDesktopProjectSync, createProjectSyncSchedule } from '../../src/main/modules/auth/project-sync.ts'
import { createRemoteNotificationCache, createRemoteNotificationHandlers } from '../../src/main/modules/auth/notifications.ts'
import { createDesktopPreferenceSync } from '../../src/main/modules/auth/preference-sync.ts'
import { createDesktopMemorySync, createDesktopMemorySyncStore } from '../../src/main/modules/auth/memory-sync.ts'
import { createDesktopSyncEvents } from '../../src/main/modules/auth/sync-events.ts'
import { createTaskNoticeSync } from '../../src/main/modules/auth/task-notice-sync.ts'
import { startDesktopPresence } from '../../src/main/modules/auth/presence.ts'
import { createRemoteAccountHandlers } from '../../src/main/modules/auth/session.ts'
import { getDesktopDeviceId } from '../../src/main/modules/auth/device-id.ts'
import { createDesktopWorkspaces, sameDesktopWorkspaceAccount } from '../../src/main/modules/auth/workspaces.ts'
import { createRemoteSessionStore } from '../../src/main/modules/auth/store.ts'
import { createDesktopImInbox } from '../../src/main/modules/im/gateway/inbound/inbox.ts'
import { createDesktopImDispatch } from '../../src/main/modules/im/gateway/delivery/dispatch.ts'
import { createDesktopImAttachmentSender } from '../../src/main/modules/im/gateway/delivery/attachments.ts'
import { createDesktopImCallback } from '../../src/main/modules/im/gateway/interactions/callback.ts'
import { createDesktopQqPairing } from '../../src/main/modules/im/connect/platforms/qq/index.ts'
import { createDesktopQqGateway } from '../../src/main/modules/im/gateway/platforms/qq/index.ts'
import { createDesktopQqReferences } from '../../src/main/modules/im/gateway/platforms/qq/references.ts'
import { createDesktopFeishuPairing } from '../../src/main/modules/im/connect/platforms/feishu/index.ts'
import { createDesktopFeishuGateway } from '../../src/main/modules/im/gateway/platforms/feishu/index.ts'
import { createDesktopWechatPairing } from '../../src/main/modules/im/connect/platforms/wechat/index.ts'
import { createDesktopWechatCursor, createDesktopWechatGateway, createDesktopWechatReach } from '../../src/main/modules/im/gateway/platforms/wechat/index.ts'
import { agentModelPreviewPath, agentSessionPreviewPath, previewAttachmentPath } from '@gugu/desktop-contracts'
import { desktopPreviewRoutes } from '../../../../packages/desktop-contracts/src/preview-routes.ts'
import { createPreviewWorkspaceChanges } from '../../src/main/modules/agent/preview-workspace-changes.ts'
import { streamPreviewRunChanges } from '../../src/main/modules/agent/preview-run-changes.ts'
import { createDesktopCloudImage } from '../../src/main/modules/agent/cloud/image.ts'
import { createDesktopCloudVoice } from '../../src/main/modules/agent/cloud/voice.ts'
import { createDesktopRecordingTranscriber } from '../../src/main/modules/agent/voice-recording.ts'
import { createDesktopRuntimeLog, desktopLogSinks } from '../../src/main/log/index.ts'
import { desktopLogHandlers } from '../../src/main/log/read.ts'
import { request } from 'node:http'
import { randomUUID } from 'node:crypto'
import { createNodeProviderTransport, desktopTransportOptions, proxyFor, proxyOptionsFromEnvironment } from '@gugu/model-gateway/node'
import { desktopFiles } from '../../src/main/modules/files/ipc.ts'
import { encodeAgentChatSse } from '@gugu/core/agent/chat-sse'
import { servePreviewFile } from '../../src/main/modules/files/preview.ts'
import { resourceHandlers } from '../../src/main/modules/mcp/ipc.ts'
import { scheduleHandlers } from '../../src/main/modules/scheduled-tasks/ipc.ts'
import { mkdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { DESKTOP_CHANNELS, MAX_FRAME } from '@gugu/core/desktop'
import { CoreHost, DesktopError, desktopReply, verifyArtifact } from '../../src/main/core-host.ts'
import { desktopAgentAttachmentHandlers, readDesktopAgentAttachment, removeDesktopAgentAttachmentFiles } from '../../src/main/modules/agent/attachments.ts'
import { handlePreviewAttachment } from '../../src/main/modules/agent/preview-attachments.ts'
import { auxiliaryModelHandlers, createDesktopEmbeddingResolver, createDesktopImageGenerationResolver } from '../../src/main/modules/agent/auxiliary-model.ts'
import { agentModelHandlers, agentSessionHandlers } from '../../src/main/modules/agent/ipc.ts'
import { createDesktopAgentModelService, createDesktopAgentModelStore } from '../../src/main/modules/agent/model.ts'
import { createDesktopTelegramGateway } from '../../src/main/modules/im/gateway/platforms/telegram/index.ts'
import { pairingHandlers, telegramHandlers } from '../../src/main/modules/im/ipc.ts'
import { workspaceHandlers } from '../../src/main/modules/workspaces/ipc.ts'
import { DesktopLifecycle } from '../../src/main/startup/lifecycle.ts'
import { desktopPreviewDataDirectory, createDesktopPreviewEncryption } from '../../src/main/platform/preview-directory.ts'

type Middleware = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => void
type Account = Awaited<ReturnType<ReturnType<typeof createRemoteSessionStore>['read']>>
const previewMethods = new Map<string, Set<string>>(desktopPreviewRoutes.map(({ endpoint, methods }) => [endpoint, new Set(methods)]))
previewMethods.set(agentSessionPreviewPath, new Set(['agentSessions']))
previewMethods.set(agentModelPreviewPath, new Set(['agentModel', 'auxiliaryModel']))
const loopbackHosts = new Set(['127.0.0.1', 'localhost'])

async function readCall(req: Parameters<Middleware>[0], methods: Set<string>) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > (req.url === '/__desktop-preview/preferences' ? MAX_FRAME : MAX_FRAME / 2)) throw new DesktopError('invalid_request', '预览请求过大')
    chunks.push(chunk)
  }
  let call
  try { call = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new DesktopError('invalid_request', '预览请求格式无效') }
  if (!methods.has(call?.method) || !Array.isArray(call.args)) {
    throw new DesktopError('invalid_request', '预览请求无效')
  }
  return call
}

function desktopScheduledImRequest(method: string, params: Record<string,unknown>, signal: AbortSignal) {
  const socketPath = process.env.GUGU_DESKTOP_PREVIEW_SOCKET
  const secret = process.env.GUGU_DESKTOP_PREVIEW_SECRET
  if (!socketPath || !secret) return null
  return new Promise((resolve, reject) => {
    const upstream = request({ socketPath, path: '/__desktop-preview/internal-scheduled-im', method: 'POST',
      signal, headers: { Authorization: secret, 'Content-Type': 'application/json' } }, async response => {
      try {
        const chunks = []
        for await (const chunk of response) chunks.push(chunk)
        const reply = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (!reply.ok) throw new DesktopError(reply.error.code, reply.error.message)
        resolve(reply.result)
      } catch (error) { reject(error) }
    })
    upstream.on('error', () => reject(new DesktopError('closed', '桌面应用正在启动或已退出')))
    upstream.end(JSON.stringify({ method, params }))
  })
}

export function desktopCorePreview(desktopRoot: string) {
  const mediaToolsDirectory = desktopMediaToolsDirectory(join(desktopRoot, 'resources'), false)
  const artifactRoot = join(desktopRoot, 'resources', process.platform === 'win32' ? 'core-sidecar-sea' : 'core-sidecar')
  let closeWorkspace = async () => {}
  return {
    name: 'gugu-desktop-core-preview',
    apply: 'serve',
    async configureServer(server: {httpServer:unknown,config:{server:{host?:string|boolean}},middlewares:{use(handler: Middleware):unknown}}) {
      if (!server.httpServer || typeof server.config.server.host !== 'string' || !loopbackHosts.has(server.config.server.host)) return
      const installationDirectory = desktopPreviewDataDirectory(desktopRoot, homedir())
      const filesRoot = join(installationDirectory, 'Gugu-data')
      const encryption = createDesktopPreviewEncryption(join(installationDirectory, 'credentials'))
      const installationSessions = createRemoteSessionStore(join(installationDirectory, 'credentials'), encryption)
      const standalone = !process.env.GUGU_DESKTOP_PREVIEW_SOCKET
      let initialAccount = standalone ? await installationSessions.read() : null
      const workspaces = standalone ? await createDesktopWorkspaces(installationDirectory, filesRoot, initialAccount !== null) : null
      if (workspaces?.migrated && initialAccount) {
        await installationSessions.clear()
        initialAccount = null
      }
      let dispatchWorkspace: Middleware
      let transitioning = false
      async function openWorkspace(activeAccount: Account, prepare = false): Promise<Middleware> {
        let projectSyncSchedule: ReturnType<typeof createProjectSyncSchedule> | undefined
        let stopRemoteSync: (()=>void) | undefined
        let localSeed: ReturnType<typeof createLocalWorkspaceSync> | null
        const gateways: {start():unknown,stop():unknown}[] = []
        const previewWorkspaceChanges = createPreviewWorkspaceChanges()
        const streams = new Set<import('node:http').ServerResponse>()
        let lifecycle: DesktopLifecycle
        closeWorkspace = async () => {
          stopRemoteSync?.()
          projectSyncSchedule?.stop()
          for (const stream of streams) stream.destroy()
          try { await Promise.allSettled(gateways.map(gateway => gateway.stop())) }
          finally { await lifecycle?.close() }
          localSeed?.stop()
        }
        const workspace = workspaces ? await workspaces.resolve(activeAccount) : { directory: installationDirectory, files: filesRoot, uid: undefined, database: undefined }
        if (standalone) {
          process.env.GUGU_DESKTOP_MEMORY_ROOT = filesRoot
          if (activeAccount === null) process.env.GUGU_DESKTOP_LOCAL_OWNER_ID = workspace.uid
          else delete process.env.GUGU_DESKTOP_LOCAL_OWNER_ID
        }
        const directory = workspace.directory
        let switching = false
        const report = createDesktopRuntimeLog(directory)
        const { diagnostic } = desktopLogSinks(directory)
        let memorySync: ReturnType<typeof createDesktopMemorySync> | undefined
        lifecycle = new DesktopLifecycle(async () => {
          const artifact = await verifyArtifact(artifactRoot).catch(() => {
            throw new DesktopError('artifact_invalid', '桌面预览需要 Core 制品，请先运行桌面 dev:prepare')
          })
          await mkdir(directory, { recursive: true, mode: 0o700 })
          const host = await CoreHost.launch(artifact.node, artifact.entry, workspace.database!,
            artifact.manifest, undefined, filesRoot, artifact.workerEntry, artifact.agentRuntimeModule, undefined, mediaToolsDirectory, workspace.uid, activeAccount === null, true)
          if (host.ownerId !== workspace.uid) {
            await host.close()
            throw new DesktopError('startup_failed', '桌面文件目录账号与 Core 不一致')
          }
          host.onProjectWrite = reason => projectSyncSchedule?.wake(reason)
          const unsupported = () => { throw new DesktopError('unsupported', '浏览器预览未配置此宿主能力') }
          const scheduledImRpc = (params: Record<string,unknown>, signal: AbortSignal, method: string) =>
            desktopScheduledImRequest(method, params, signal) ?? scheduledIm(method, params, signal)
          const paidSearchRpc = (params: Record<string,unknown>, signal: AbortSignal, method: string) => paidSearch(method, params, signal)
          const groupGateway = (platform: unknown) => platform === 'qq' ? qq : platform === 'feishu' ? feishu
            : platform === 'telegram' ? telegram : undefined
          const hasProjectId = (params: Record<string,unknown>): params is {projectId:number} => Object.keys(params).length === 1
            && typeof params.projectId === "number" && Number.isSafeInteger(params.projectId) && params.projectId > 0
          host.setHostRequestHandler(createDesktopHostRpcDispatcher({
            'agent.memory.compaction.delegated': async () => await memorySync?.delegated() ?? false,
            'agent.memory.history.changed': () => {
              memorySync?.wake()
              return null
            },
            'agent.mind.changed': params => {
              if (Object.keys(params).length !== 0) return unsupported()
              previewWorkspaceChanges.publish('mind_changed')
              return null
            },
            'agent.log.append': params => {
              if (params.diagnostic !== true || typeof params.line !== 'string'
                || !/^\{"event":"scheduled_instruction_failed","phase":"(?:targets|execution)","category":"[a-z_]{1,32}"\}\n$/u.test(params.line))
                return unsupported()
              diagnostic(params.line)
              return null
            },
            'agent.media.imageGeneration': async (params, signal) => {
              if (Object.keys(params).length !== 0) return unsupported()
              return await resolveImageGeneration() ?? await cloudImage.configuration(signal).catch(() => null)
            },
            'agent.media.generateCloudImage': (params, signal) => cloudImage.generate(params, signal),
            'agent.tools.policy': params => Object.keys(params).length === 0 ? { disabledTools: [] } : unsupported(),
            'agent.schedules.im.privateTarget': scheduledImRpc,
            'agent.schedules.im.decodeGroup': scheduledImRpc,
            'agent.schedules.im.groupCatalog': scheduledImRpc,
            'agent.schedules.im.authorize': scheduledImRpc,
            'agent.schedules.im.deliver': scheduledImRpc,
            'agent.im.sendLinks': (params, signal) => imAttachments.sendLinks(params, signal),
            'agent.im.authorizeGroupTool': async (params, signal) =>
              await groupGateway(params.platform)?.authorizeGroupTool(params, signal) ?? false,
            'agent.im.readGroupMemoryContext': async (params, signal) =>
              await groupGateway(params.platform)?.readGroupMemoryContext(params, signal) ?? null,
            'agent.im.snapshot': async (_params, signal) => {
              const channels = await Promise.all(['feishu', 'qq', 'wechat', 'telegram'].map(async platform =>
                [platform, Boolean(await scheduledImRpc({ platform }, signal, 'agent.schedules.im.privateTarget'))]))
              return Object.fromEntries(channels)
            },
            'agent.memory.resolveEmbedding': async () => await resolveEmbedding() ?? null,
            'agent.schedules.model': params =>
              Object.keys(params).length === 0 ? model.resolveRunModelSelection() : unsupported(),
            'agent.memory.resolveReflectionModel': params => Object.keys(params).length === 2
              ? model.resolveReflectionModel(params.modelIdentity, params.modelId) : unsupported(),
            'agent.search.deep_research': paidSearchRpc,
            'agent.search.deep_research.available': paidSearchRpc,
            'agent.search.similar_image_search': paidSearchRpc,
            'agent.search.similar_image_search.available': paidSearchRpc,
            'agent.email.accounts': params => Object.keys(params).length === 0 ? desktopMail.listAccounts() : unsupported(),
            'agent.email.list': (params, signal) => desktopMail.listForAgent(params, signal),
            'agent.email.organize': (params, signal) => desktopMail.organizeForAgent(params, signal),
            'agent.email.attachments': (params, signal) => desktopMail.inspectAgentAttachments(params, signal),
            'agent.email.send': (params, signal) => desktopMail.sendForAgent(params, signal),
            'agent.files.workspaceList': params => Object.keys(params).length === 0 ? files.agentWorkspaceList() : unsupported(),
            'agent.files.projectWorkspaceBinding': params => {
              if (!hasProjectId(params)) return unsupported()
              return files.handlers[DESKTOP_CHANNELS.files]({
                action: 'project-workspace-binding', projectId: params.projectId,
              })
            },
            'agent.files.projectOverview': (params, signal) =>
              hasProjectId(params) ? files.agentProjectFileOverview(params.projectId, signal) : unsupported(),
            'agent.files.projectPath': params => hasProjectId(params) ? files.agentProjectFilePath(params.projectId) : unsupported(),
            'agent.files.workspaceRoot': params => Object.keys(params).length === 1 && typeof params.directoryId === 'string'
              ? files.agentWorkspaceRoot(params.directoryId) : unsupported(),
            'agent.files.libraryFileReference': (params, signal) => files.agentLibraryFileReference(params, signal),
            'agent.files.present': (params, signal) =>
              params.referenceOnly === true ? files.agentPresentFileReference(params, signal) : unsupported(),
            'agent.files.openFolder': (params, signal) => Object.keys(params).length === 2
              && typeof params.path === 'string' && params.path.length <= 4096 && params.referenceOnly === true
              ? files.openAgentFolder(params.path, signal) : unsupported(),
            'agent.files.globalSearch': (params, signal) => files.globalFileSearch(params.queries as string[], params.mode as "OR"|"AND", params.perType as number, signal),
            'agent.files.resolveWorkspaceReference': params => Object.keys(params).length === 1 && typeof params.id === 'string'
              ? files.resolveWorkspaceReference(params.id) : unsupported(),
            'agent.files.resolveDroppedReference': () => null,
            'agent.media.transcribe': (params, signal) =>
              transcribeDesktopToolAudio(params, signal, (input, requestSignal) => transcribeToolAudio({
                type: 'audio', raw: input.bytes, mime: input.mime, ext: input.ext,
              }, requestSignal)),
            'network.resolveProxy': params => previewProxy(new URL(params.origin as string)) ?? null,
          }, unsupported))
          return host
        })
        let activeManifest: string | undefined
        let starting: Promise<void> | undefined
        let waitingForIdle: Promise<unknown> | undefined
        async function activateCore(manifest: string, replace = false) {
          if (replace) {
            await lifecycle.pause()
            activeManifest = undefined
            report('host.stopped')
          }
          await lifecycle.start()
          activeManifest = manifest
          report('host.started')
          void lifecycle.request('agent.memory.resumeReflections').catch(() => {})
        }
        function startCore() {
          if (starting) return starting
          return stat(join(artifactRoot, 'manifest.json')).catch(() => {
            throw new DesktopError('artifact_invalid', '桌面预览需要 Core 制品，请先运行桌面 dev:prepare')
          }).then(info => {
            if (starting) return starting
            const manifest = `${info.ino}:${info.mtimeMs}:${info.size}`
            if (activeManifest === manifest) return
            if (!activeManifest) {
              starting = activateCore(manifest).catch(error => {
                report('host.start_failed', { error })
                throw error
              }).finally(() => { starting = undefined })
              return starting
            }
            // 等待期间仍向旧 Core 转发请求，包括任务继续执行所需的请求。
            waitingForIdle ??= lifecycle.whenIdle(() => {
              starting = activateCore(manifest, true).finally(() => { starting = undefined })
              return starting
            }).catch(error => report('host.start_failed', { error }))
              .finally(() => { waitingForIdle = undefined })
          })
        }
        const files = desktopFiles(workspace.files, undefined, join(directory, 'file-workspaces.json'), [directory, installationDirectory, filesRoot],
          async id => {
            await startCore()
            return lifecycle.request('projects.board.get', { id })
          }, workspace.uid)
        const credentialDirectory = directory
        // Vite 预览没有 Electron 系统代理解析器，使用开发进程的代理设置。
        const previewProxy = (url: URL) => proxyFor(url, proxyOptionsFromEnvironment(process.env))
        const resolveModelProxy = async (url: URL) => {
          await startCore()
          const settings = await lifecycle.request<{useSystemProxy:boolean}>('preferences.desktop.get')
          return settings.useSystemProxy ? previewProxy(url) : undefined
        }
        const resolveImageGeneration = createDesktopImageGenerationResolver(credentialDirectory, encryption)
        const cloudImage = createDesktopCloudImage({ read: () => remoteSessions.read() }, fetch)
        const cloudVoice = createDesktopCloudVoice({ read: () => remoteSessions.read() }, fetch)
        const audio = createImAudioProcessor(desktopMediaTools(mediaToolsDirectory))
        const transcribeToolAudio = createDesktopVoiceTranscriber(credentialDirectory, encryption, audio, resolveModelProxy, cloudVoice)
        const imVoice = {
          transcribe: createDesktopImVoiceTranscriber(credentialDirectory, encryption, audio, resolveModelProxy,
            code => report('gateway.degraded', { code }), cloudVoice).transcribe,
          report: (error:unknown) => report('gateway.degraded', { code: 'im_voice_failed', error }),
        }
        const model = createDesktopAgentModelService(createDesktopAgentModelStore(credentialDirectory, encryption), resolveModelProxy)
        const host = { async request<T = Record<string,unknown>>(method: string, params:Record<string,unknown> = {}) {
          await startCore()
          return lifecycle.request<T>(method, params)
        } }
        const admit = createDesktopImInbox(host, encryption, directory)
        const imAttachments = createDesktopImAttachmentSender(credentialDirectory, encryption)
        const dispatch = createDesktopImDispatch(host, encryption, model, () => host.request('preferences.desktop.get'), (code, error, rpcMethod) => report('gateway.degraded', { code, error, rpcMethod }), imAttachments.register)
        const callback = createDesktopImCallback(host, model)
        const telegram = createDesktopTelegramGateway(credentialDirectory, encryption, undefined, resolveModelProxy, admit, dispatch, callback)
        const newTransport = () => createNodeProviderTransport(desktopTransportOptions(false, resolveModelProxy))
        const refresh = async (gateway:{refresh():unknown,settled():Promise<unknown>}) => { gateway.refresh(); await gateway.settled() }
        const wechatPairing = createDesktopWechatPairing(credentialDirectory, encryption, randomUUID(), newTransport(), () => refresh(wechat))
        const wechatReach = createDesktopWechatReach(credentialDirectory, encryption)
        const wechat = createDesktopWechatGateway(wechatPairing, admit, dispatch, newTransport, createDesktopWechatCursor(credentialDirectory, encryption), (code, error) => report('gateway.degraded', { code, error }), wechatReach)
        const feishuPairing = createDesktopFeishuPairing(credentialDirectory, encryption, randomUUID(), newTransport(), () => refresh(feishu))
        const feishu = createDesktopFeishuGateway(feishuPairing, admit, dispatch, newTransport, undefined, callback)
        const qqPairing = createDesktopQqPairing(credentialDirectory, encryption, randomUUID(), newTransport(), () => qq.refresh())
        const qq = createDesktopQqGateway(qqPairing, admit, dispatch, newTransport,
          undefined, callback,
          (code, error) => report('gateway.degraded', { code, error }), {
            host, encryption, dataDirectory: directory, voice: imVoice,
            references: createDesktopQqReferences(directory, encryption),
          })
        const scheduledIm = bindDesktopScheduledIm({ feishuPairing, qqPairing, wechatPairing, wechatReach, telegram, transport: newTransport })
        const resolveEmbedding = createDesktopEmbeddingResolver(credentialDirectory, encryption)
        gateways.push(telegram, wechat, feishu, qq)
        let startingIm: Promise<unknown> | undefined
        const getDeviceId = () => getDesktopDeviceId(installationDirectory)
        const projectSyncEpoch = randomUUID()
        let projectSyncRevision = 0
        const projectSync = createDesktopProjectSync(host, fetch, () => {
          projectSyncRevision++
          previewWorkspaceChanges.publish('projects_changed')
        })
        const remoteSessions = {
          ...installationSessions,
          async read() {
            if (!standalone || switching) return null
            const current = await installationSessions.read()
            return !switching && sameDesktopWorkspaceAccount(current, activeAccount) ? current : null
          },
        }
        async function switchWorkspace(next: Account) {
          if (!workspaces) throw new DesktopError('closed', '请在桌面应用切换账号')
          if (sameDesktopWorkspaceAccount(activeAccount, next)) return false
          if (transitioning || switching) throw new DesktopError('closed', '正在切换工作区')
          if (localSeed?.isBusy()) throw new DesktopError('conflict', '请等本地数据同步完成后再切换工作区')
          switching = transitioning = true
          try {
            await workspaces.resolve(next)
            await closeWorkspace()
            try {
              const ready = await openWorkspace(next, true)
              if (next) await installationSessions.write(next)
              else await installationSessions.clear()
              dispatchWorkspace = ready
            } catch (error) {
              report('host.start_failed', { error })
              await closeWorkspace()
              dispatchWorkspace = await openWorkspace(activeAccount, true)
              throw new DesktopError('workspace_switch_failed', '切换工作区失败，已返回原工作区')
            }
            return true
          } finally {
            switching = transitioning = false
          }
        }
        const desktopMail = createDesktopMailService(credentialDirectory, encryption, undefined, undefined, undefined, resolveModelProxy)
        const paidSearch = createDesktopPaidSearchHost(remoteSessions, fetch, id =>
          readDesktopAgentAttachment(host, directory, id, MAX_DESKTOP_SEARCH_IMAGE_BYTES))
        // 有桌面进程时，由桌面宿主负责同步，预览只转发请求。
        const notificationListeners = new Set<()=>void>()
        const preferenceListeners = new Set<()=>void>()
        const preferenceSync = createDesktopPreferenceSync(fetch, () => {
          for (const notify of preferenceListeners) notify()
        }, () => host.request('preferences.desktop.get'))
        memorySync = !process.env.GUGU_DESKTOP_PREVIEW_SOCKET
          ? createDesktopMemorySync(host, fetch, createDesktopMemorySyncStore(credentialDirectory, encryption), {
            deviceId: getDeviceId, compact: model.compactMemory,
          })
          : undefined
        if (!process.env.GUGU_DESKTOP_PREVIEW_SOCKET) {
          const stopMemoryChanges = lifecycle.onAgentMemoryChanged(() => memorySync?.wake())
          projectSyncSchedule = createProjectSyncSchedule()
          const events = createDesktopSyncEvents(fetch, projectSyncSchedule.wake, projectSyncSchedule.setEventsConnected,
            () => {
              projectSyncSchedule?.wake('notices')
              for (const notify of notificationListeners) notify()
            }, preferenceSync.refresh, () => memorySync?.wake())
          const stopPresence = startDesktopPresence(remoteSessions, fetch)
          let changed = false
          function startAccountSync(session: Account) {
            preferenceSync.setSession(session)
            memorySync?.setSession(session)
            events.start(session)
          }
          const unsubscribe = remoteSessions.onChange(session => { changed = true; startAccountSync(session) })
          if (!prepare) void remoteSessions.read().then(session => { if (!changed) startAccountSync(session) }).catch(() => {})
          stopRemoteSync = () => { changed = true; unsubscribe(); stopMemoryChanges(); memorySync?.setSession(null); events.stop(); stopPresence() }
        }
        localSeed = workspaces && workspace.uid ? createLocalWorkspaceSync({
          readSession: remoteSessions.read,
          source: () => workspaces.resolve(null),
          destination: { ...host, ownerId: workspace.uid },
          async launch(database, root, owner) {
            const artifact = await verifyArtifact(artifactRoot)
            return CoreHost.launch(artifact.node, artifact.entry, database, artifact.manifest,
              undefined, root, artifact.workerEntry, artifact.agentRuntimeModule, report, mediaToolsDirectory, owner, true)
          },
        }) : null
        const sessionHandlers = agentSessionHandlers(lifecycle, model, undefined, createDesktopEmbeddingResolver(credentialDirectory, encryption),
            ids => removeDesktopAgentAttachmentFiles(directory, ids))
        const handlers = {
          [DESKTOP_CHANNELS.syncLocalWorkspace]: (target: Parameters<ReturnType<typeof createLocalWorkspaceSync>['sync']>[0]) => {
            if (!localSeed) throw new DesktopError('closed', '请在桌面应用同步本地数据')
            return localSeed.sync(target)
          },
          [DESKTOP_CHANNELS.projectSyncRevision]: () => projectSyncEpoch + ':' + projectSyncRevision,
          ...createRemoteNotificationHandlers(remoteSessions, fetch, createRemoteNotificationCache(credentialDirectory, encryption)),
          ...createRemoteAccountHandlers(remoteSessions, undefined, undefined, getDeviceId, projectSync, projectSyncSchedule?.register,
            createTaskNoticeSync(host, fetch, () => projectSyncSchedule?.wake('notices')), memorySync, switchWorkspace),
          ...desktopLogHandlers(directory),
          ...desktopMail.handlers,
          ...files.handlers,
          ...workspaceHandlers(lifecycle, async () => null, files.globalFileSearch, async id => {
            const file = await files.resolveWorkspaceReference(id)
            return file?.relativePath.split('/').at(-1) ?? null
          }),
          ...sessionHandlers,
          ...desktopAgentAttachmentHandlers(lifecycle, directory,
            createDesktopRecordingTranscriber(credentialDirectory, encryption, resolveModelProxy, cloudVoice)),
          ...auxiliaryModelHandlers(credentialDirectory, encryption, resolveModelProxy,
            () => lifecycle.request('agent.memory.invalidateEmbedding'), cloudVoice, cloudImage),
          ...agentModelHandlers(model),
          ...telegramHandlers(telegram),
          ...pairingHandlers('wechat', wechatPairing, wechat.health),
          ...pairingHandlers('feishu', feishuPairing, feishu.health),
          ...pairingHandlers('qq', qqPairing, qq.health),
          ...resourceHandlers(lifecycle, resolveModelProxy),
          [DESKTOP_CHANNELS.appearance]: async (options?: {refreshRemote?:boolean}) => {
            if (options?.refreshRemote === true) await preferenceSync.refresh()
            return { ...await host.request('preferences.desktop.get'), ...preferenceSync.overlay() }
          },
          [DESKTOP_CHANNELS.updateAppearance]: async (patch: Parameters<typeof preferenceSync.save>[0]) => {
            const local = await preferenceSync.save(patch)
            const saved = local && typeof local === 'object' && !Array.isArray(local) && !Object.keys(local).length
              ? await host.request('preferences.desktop.get')
              : await host.request('preferences.desktop.update', { patch: local })
            return { ...saved, ...preferenceSync.overlay() }
          },
          ...scheduleHandlers(lifecycle, async () => {
            throw new DesktopError('unsupported', '浏览器预览无法发送桌面系统通知')
          }, false),
        }
        if (prepare) await startCore()
        return (req, res, next) => {
          const methods = previewMethods.get(req.url ?? '')
          const content = req.url?.startsWith('/__local-files/content?')
          const upload = req.url?.startsWith('/__local-files/upload?')
          const attachment = req.url === previewAttachmentPath
          if (!methods && !content && !upload && !attachment) return next()
          if (switching) { res.writeHead(503).end(); return }
          const port = req.socket.localPort
          const trusted = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
            && [...loopbackHosts].some(host => req.headers.host === `${host}:${port}`)
            && req.headers.origin === `http://${req.headers.host}`
          const permittedFile = content
            ? ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
              && [...loopbackHosts].some(host => req.headers.host === `${host}:${port}`)
              && req.headers['sec-fetch-site'] === 'same-origin' && req.method === 'GET'
            : upload && trusted && req.method === 'POST' && req.headers['content-type'] === 'application/octet-stream'
          if ((content || upload) && !permittedFile) { res.writeHead(403).end(); return }
          const trustedCall = trusted && req.method === 'POST'
            && (req.headers['content-type'] === 'application/json'
              || (attachment && req.headers['content-type'] === 'application/octet-stream'))
          if (!trustedCall) res.statusCode = 403
          const socketPath = process.env.GUGU_DESKTOP_PREVIEW_SOCKET
          const secret = process.env.GUGU_DESKTOP_PREVIEW_SECRET
          if ((trustedCall || permittedFile) && socketPath && secret) {
            const upstream = request({
              socketPath, path: req.url, method: req.method,
              headers: { ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}),
                ...(content && req.headers.range ? { Range: req.headers.range } : {}),
                ...(req.headers['x-gugu-workspace'] ? { 'x-gugu-workspace': req.headers['x-gugu-workspace'] } : {}),
                ...(attachment && req.headers['content-type'] === 'application/octet-stream' ? {
                  'x-gugu-attachment-name': req.headers['x-gugu-attachment-name'] ?? '',
                  'x-gugu-attachment-type': req.headers['x-gugu-attachment-type'] ?? '',
                  'x-gugu-attachment-voice': req.headers['x-gugu-attachment-voice'] ?? '0',
                } : {}), Accept: req.headers.accept ?? 'application/json', Authorization: secret },
            }, response => {
              res.writeHead(response.statusCode ?? 502, response.headers)
              response.pipe(res)
            })
            res.once('close', () => upstream.destroy())
            upstream.on('error', () => {
              if (res.headersSent) return res.destroy()
              if (content) { res.writeHead(503).end(); return }
              res.setHeader('Content-Type', 'application/json; charset=utf-8')
              res.setHeader('Cache-Control', 'no-store')
              res.end(JSON.stringify({ ok: false, error: { code: 'closed', message: '桌面应用正在启动或已退出' } }))
            })
            req.pipe(upstream)
            return
          }
          if (trustedCall || permittedFile) {
            if (!standalone || !workspace.uid) { res.writeHead(503).end(); return }
            res.setHeader('X-Gugu-Workspace', workspace.uid)
            if (req.headers['x-gugu-workspace'] && req.headers['x-gugu-workspace'] !== workspace.uid) {
              res.writeHead(409).end()
              return
            }
          }
          if (content || upload) {
            void servePreviewFile(req, res, files, content ? 'content' : 'upload')
            return
          }
          if (attachment) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.setHeader('Cache-Control', 'no-store')
            void desktopReply(trustedCall, async () => {
              await startCore()
              return handlePreviewAttachment(req, sessionHandlers)
            }).then(reply => res.end(JSON.stringify(reply)))
            return
          }
          const wantsChatStream = trustedCall && methods?.has('agentSessions') && req.headers.accept === 'text/event-stream'
          if (wantsChatStream) {
            streams.add(res)
            res.once('close', () => streams.delete(res))
          }
          res.setHeader('Content-Type', wantsChatStream ? 'text/event-stream' : 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          if (wantsChatStream) res.setHeader('X-Accel-Buffering', 'no')
          const emit = (event:object) => {
            if (!res.destroyed) res.write(encodeAgentChatSse(event))
          }
          void desktopReply(trustedCall, async () => {
            const { method, args } = await readCall(req, methods!)
            if (req.url === '/__desktop-preview/im') await (startingIm ??= Promise.all(gateways.map(gateway => gateway.start())))
            else if (method !== 'mail' && method !== 'readLogs' && method !== 'files' && method !== 'agentModel' && method !== 'auxiliaryModel' && !method.startsWith('remote')) await startCore()
            const channel = DESKTOP_CHANNELS[method as keyof typeof DESKTOP_CHANNELS]
            const handler = handlers[channel as keyof typeof handlers] as (...args: unknown[]) => unknown
            const command = args[0]
            if (!wantsChatStream || method !== 'agentSessions') return handler(...args)
            if (command?.action === 'watchProjects') return previewWorkspaceChanges.stream(res)
            const listeners = command?.action === 'watchPreferences' ? preferenceListeners :
              command?.action === 'watchNotifications' ? notificationListeners : undefined
            if (listeners) {
              if (res.destroyed) return null
              await new Promise<void>(resolve => {
                const notify = () => {
                  if (res.writableLength >= 65_536) res.destroy()
                  else emit({ type: command.action === 'watchPreferences' ? 'preferences_changed' : 'notifications_changed' })
                }
                listeners.add(notify)
                res.once('close', () => { listeners.delete(notify); resolve() })
                emit({ type: 'ready' })
              })
              return null
            }
            if (command?.action === 'watchRuns') {
              await streamPreviewRunChanges(res, listener => lifecycle.onAgentRunChanged((id, _runId, changed) => listener(id, changed)))
              return null
            }
            if (command?.action === 'events') {
              const { events, ...page } = await handler(command) as {events:object[]}
              for (const event of events) emit(event)
              return page
            }
            if (command?.action !== 'send' && command?.action !== 'resume') return handler(...args)
            if (res.destroyed) return null
            res.flushHeaders()
            const connection = new AbortController()
            const detach = () => connection.abort()
            res.once('close', detach)
            try { return await handler(command, emit, connection.signal) } finally { res.off('close', detach) }
          }).then(reply => {
            if (wantsChatStream) {
              emit({ type: 'reply', reply })
              res.end()
            } else res.end(JSON.stringify(reply))
          })
        }
      }
      dispatchWorkspace = await openWorkspace(initialAccount)
      server.middlewares.use((req, res, next) => dispatchWorkspace(req, res, next))
    },
    async closeBundle() {
      await closeWorkspace()
    },
  }
}
