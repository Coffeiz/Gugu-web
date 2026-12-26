import type { DesktopProject, DesktopClient, DesktopCalendarEvent, DesktopCanvas, DesktopCanvasItem, DesktopNote, DesktopReply } from '@gugu/core/desktop'
import type { DesktopAgentPreferenceKind, DesktopAgentPreferencePatch, DesktopAppearancePreferences } from '@gugu/core/desktop'
import type { DesktopProjectCollection, DesktopProjectDetails, DesktopScheduleCommand, DesktopScheduledTask } from '@gugu/core/desktop'
import { createAgentChatSseDecoder } from '@gugu/core/agent/chat-sse'
import { agentSessionPreviewPath, desktopPreviewRoutes, projectBoardMethods, type DesktopBridge } from '@gugu/desktop-contracts'
export type { DesktopTelegramSnapshot, DesktopAgentMediaDimension, DesktopAgentModelCapabilities, DesktopAgentModel, DesktopAgentModelEntry, DesktopAgentModelList, DesktopAgentMessage, DesktopAgentSession, SandboxStatus } from '@gugu/core/desktop'
export type ProjectRow = DesktopProject
export type ClientRow = DesktopClient
export type CalendarRow = DesktopCalendarEvent
export type CanvasRow = DesktopCanvas
export type CanvasItemRow = DesktopCanvasItem
export type NoteRow = DesktopNote
type DesktopWindow = Window & { guguDesktop?: DesktopBridge }

export function nativeDesktopBridge() {
  return typeof window === 'undefined' ? undefined : (window as DesktopWindow).guguDesktop
}

export class DesktopBridgeError extends Error {
  constructor(readonly code: string, message: string, readonly operationId?: string) {
    super(message)
  }

  get status() {
    return this.code === 'conflict' ? 409 : this.code === 'not_found' ? 404 : undefined
  }
}

export function isDesktopRenderer() {
  return typeof window !== 'undefined' && (document.documentElement.dataset.desktopShell === 'true' || 'guguDesktop' in window)
}

async function call<T>(action: (bridge: DesktopBridge) => Promise<DesktopReply<T>>): Promise<T> {
  const bridge = (window as DesktopWindow).guguDesktop ?? (createPreviewBridge())
  if (!bridge) throw new Error('请在咕咕桌面应用中打开本地工作台')
  const reply = await action(bridge)
  if (reply.ok === false) throw new DesktopBridgeError(reply.error.code, reply.error.message, reply.error.operationId)
  return reply.result
}

export { call as callDesktopBridge }

function callProjectBoard<T>(action: (bridge: DesktopBridge) => Promise<DesktopReply<T>>): Promise<T> {
  return call(bridge => {
    if (projectBoardMethods.some(method => typeof bridge[method] !== 'function'))
      throw new DesktopBridgeError('desktop_update_required', '桌面应用版本过旧，请更新并重新启动后再操作项目')
    return action(bridge)
  })
}

const previewEndpoints = new Map<string, string>(
  desktopPreviewRoutes.flatMap(({ endpoint, methods }) => methods.map(method => [method, endpoint] as const)),
)
let previewBridge: DesktopBridge | undefined
let previewWorkspace: string | null = null

function currentPreviewWorkspace(response: Response) {
  const actual = response.headers.get('X-Gugu-Workspace')
  if (!actual) return true
  if (previewWorkspace === null) previewWorkspace = actual
  if (previewWorkspace === actual) return true
  void reloadPreviewWorkspace()
  return false
}

async function callPreviewCore(endpoint: string, method: string, args: unknown[], checkingWorkspace = false): Promise<DesktopReply<unknown>> {
  const response = await fetch(endpoint, {
    method: 'POST',
    ...(method === 'appearance' ? { signal: AbortSignal.timeout(10_000) } : {}),
    headers: { 'Content-Type': 'application/json',
      ...(!checkingWorkspace && previewWorkspace ? { 'X-Gugu-Workspace': previewWorkspace } : {}) },
    body: JSON.stringify({ method, args }),
  })
  if (!checkingWorkspace && !currentPreviewWorkspace(response))
    throw new DesktopBridgeError('session_changed', '桌面工作区已切换')
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new DesktopBridgeError('preview_unavailable', '本机预览服务未就绪，请通过桌面开发服务打开预览')
  }
  return response.json()
}

function createPreviewBridge(): DesktopBridge | undefined {
  if (!import.meta.env.DEV || new URLSearchParams(location.search).get('desktopPreview') !== '1') return undefined
  if (previewBridge) return previewBridge
  const defaults = {
    appearance: { theme: 'system', palette: 'neutral' },
    sandboxStatus: { supported: false, methods: [], checkAvailable: false, reason: '浏览器预览模式' },
  }
  previewBridge = new Proxy({} as DesktopBridge, {
    get: (_target, key: string) => {
      const endpoint = previewEndpoints.get(key)
      if (endpoint) return (...args: unknown[]) => callPreviewCore(endpoint, key, args)
      return async () => ({ ok: true, result: key in defaults ? defaults[key as keyof typeof defaults] : null })
    },
  })
  return previewBridge
}

export function hasRemoteAccountBridge() {
  return typeof ((window as DesktopWindow).guguDesktop ?? createPreviewBridge())?.remoteAccount === 'function'
}

export function hasRemoteRegistrationBridge() {
  return typeof ((window as DesktopWindow).guguDesktop ?? createPreviewBridge())?.remoteRegister === 'function'
}

export function desktopRemoteByok(...args: Parameters<DesktopBridge['remoteByok']>) {
  return call(bridge => bridge.remoteByok(...args))
}

const previewWorkspaceChannel = typeof window !== 'undefined' && !(window as DesktopWindow).guguDesktop && import.meta.env.DEV
  && new URLSearchParams(location.search).get('desktopPreview') === '1' && typeof BroadcastChannel !== 'undefined'
  ? new BroadcastChannel('gugu-desktop-preview-workspace') : undefined
previewWorkspaceChannel?.addEventListener('message', event => {
  if (event.data === 'workspace-changed') void reloadPreviewWorkspace()
})

let previewWorkspaceReloading = false

async function reloadPreviewWorkspace() {
  if (previewWorkspaceReloading) return
  previewWorkspaceReloading = true
  // 开发预览可能跨 Electron 或 Vite 重启。等新工作区就绪再加载页面。
  for (let attempt = 0; attempt < 60; attempt++) {
    const reply = await callPreviewCore('/__desktop-preview/preferences', 'appearance', [], true).catch(() => undefined)
    if (reply?.ok) break
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  for (const key of ['gugu-chat-drafts', 'gugu_chat_reasoning', 'gugu_chat_card_snapshots_v1', 'gugu_last_session_id',
    'gugu-desktop-chat-window-handoff', 'gugu.desktop.pending-operation']) window.localStorage.removeItem(key)
  for (const key of ['gugu_session_id', 'gugu-chat-pending-queue-id-v1',
    'gugu-chat-pending-queue-recovery-v1']) window.sessionStorage.removeItem(key)
  window.location.reload()
}

type DesktopAccountState = import('@gugu/auth/contracts').RemoteAccountState
let cachedAccount: Extract<DesktopAccountState, { state: 'connected' }> | undefined
let accountRevision = 0
let statusRevision = 0
let confirmedSyncStatus: { account: NonNullable<typeof cachedAccount>; at: number } | undefined

async function trackDesktopAccount(operation: () => Promise<DesktopAccountState>, changingAccount = false, isStatusRead = false) {
  if (changingAccount) {
    accountRevision++
    statusRevision++
    cachedAccount = undefined
    confirmedSyncStatus = undefined
  }
  const revision = accountRevision
  const currentStatusRevision = statusRevision
  const result = await operation()
  if (revision === accountRevision && (!isStatusRead || currentStatusRevision === statusRevision)) {
    if (changingAccount) {
      accountRevision++
      statusRevision++
    }
    cachedAccount = result.state === 'connected' && !result.workspaceChanged ? result : undefined
  }
  return result
}

async function withAccountWorkspace(operation: Promise<import('@gugu/auth/contracts').RemoteAccountState>) {
  const result = await operation
  if (result.workspaceChanged && !(window as DesktopWindow).guguDesktop) {
    previewWorkspaceChannel?.postMessage('workspace-changed')
    await reloadPreviewWorkspace()
    return await new Promise<never>(() => {})
  }
  return result
}

export function desktopLoginAccountKey(address: string | undefined): string | null {
  if (address === undefined) return 'gugu.desktop.last-login:cloud'
  try {
    return 'gugu.desktop.last-login:' + new URL(address).origin
  } catch {
    return null
  }
}

export const desktopRemoteAccount = {
  cachedStatus: () => cachedAccount,
  cachedProfile: () => call(bridge => bridge.remoteAccount({ action: 'cached-profile' })),
  cachedSyncStatus: () => call(bridge => bridge.remoteAccount({ action: 'cached-sync-status' })),
  recentSyncStatus() {
    const confirmed = confirmedSyncStatus
    if (confirmed && cachedAccount?.origin === confirmed.account.origin
      && cachedAccount.user.id === confirmed.account.user.id
      && Date.now() - confirmed.at < 15_000) return confirmed.account
  },
  status: async () => {
    const result = await withAccountWorkspace(trackDesktopAccount(() => call(bridge => bridge.remoteAccount()), false, true))
    if (result.state === 'connected' && result.projectSync && result === cachedAccount)
      confirmedSyncStatus = { account: result, at: Date.now() }
    return result
  },
  profile: async (action: import('@gugu/auth/contracts').RemoteAccountAction) => {
    const result = await call(bridge => bridge.remoteAccount(action))
    // 资料响应只更新同一服务器、同一账号的用户信息，保留已有同步状态；仅推进 statusRevision 避免覆盖并发的 sync 操作。
    const next = result.state === 'connected' && cachedAccount?.origin === result.origin && cachedAccount.user.id === result.user.id
      ? { ...cachedAccount, ...result }
      : result
    statusRevision++
    cachedAccount = next.state === 'connected' && !next.workspaceChanged ? next : undefined
    return next
  },
  projectSync: (action: import('@gugu/auth/contracts').ProjectSyncAction) => {
    confirmedSyncStatus = undefined
    return withAccountWorkspace(trackDesktopAccount(() => call(bridge => bridge.remoteAccount(action))))
  },
  memorySync: (action: import('@gugu/auth/contracts').MemorySyncAction) => {
    confirmedSyncStatus = undefined
    return call(bridge => bridge.remoteAccount(action))
  },
  capabilities: (input: Parameters<DesktopBridge['remoteCapabilities']>[0]) => call(bridge => bridge.remoteCapabilities(input)),
  checkLocalNetworkPermission: () => call(async bridge => {
    if (typeof bridge.checkLocalNetworkPermission !== 'function')
      return { ok: true as const, result: 'unsupported' as const }
    return bridge.checkLocalNetworkPermission()
  }),
  openLocalNetworkSettings: () => call(bridge => {
    if (typeof bridge.openLocalNetworkSettings !== 'function')
      throw new DesktopBridgeError('unsupported', '请更新桌面应用后打开系统设置')
    return bridge.openLocalNetworkSettings()
  }),
  startAppBundleDrag: () => call(bridge => {
    if (typeof bridge.startAppBundleDrag !== 'function')
      throw new DesktopBridgeError('unsupported', '请更新桌面应用后拖拽应用图标')
    return bridge.startAppBundleDrag()
  }),
  sendRegistrationCode: (input: Parameters<DesktopBridge['remoteRegistrationCode']>[0]) => call(bridge => bridge.remoteRegistrationCode(input)),
  rememberedLogin: (server?: string) => call(bridge => bridge.remoteAccount({ action: 'remembered-login', server })),
  login: (input: Parameters<DesktopBridge['remoteLogin']>[0]) =>
    withAccountWorkspace(trackDesktopAccount(() => call(bridge => bridge.remoteLogin(input)), true)),
  register: (input: Parameters<DesktopBridge['remoteRegister']>[0]) => call(bridge => bridge.remoteRegister(input)),
  feedback: (input: Parameters<DesktopBridge['remoteFeedback']>[0]) => call(bridge => bridge.remoteFeedback(input)),
  changePassword: (input: import('@gugu/auth/contracts').RemotePasswordChange) =>
    withAccountWorkspace(trackDesktopAccount(() => call(bridge => bridge.remoteAccount(input)), true)),
  deleteAccount: (input: import('@gugu/auth/contracts').RemoteAccountDelete) =>
    withAccountWorkspace(trackDesktopAccount(() => call(bridge => bridge.remoteAccount(input)), true)),
  logout: () => withAccountWorkspace(trackDesktopAccount(() => call(bridge => bridge.remoteLogout()), true)),
}

export function requestDesktopTerminal(command: Parameters<DesktopBridge['terminal']>[0]) {
  return call(bridge => {
    if (typeof bridge.terminal !== 'function')
      throw new DesktopBridgeError('unsupported', '请使用支持终端的咕咕桌面应用')
    return bridge.terminal(command)
  })
}

export function requestDesktopMail(command: Parameters<DesktopBridge['mail']>[0]) {
  return call(bridge => {
    if (typeof bridge.mail !== 'function') throw new DesktopBridgeError('unsupported', '请使用支持邮箱的咕咕桌面应用')
    return bridge.mail(command)
  })
}

export async function requestDesktopFile(command: Parameters<DesktopBridge['files']>[0]) {
  if (command.action === 'upload' && !(window as DesktopWindow).guguDesktop && createPreviewBridge()) {
    const params = new URLSearchParams({ path: command.path, overwrite: command.overwrite ? '1' : '0' })
    if (command.directoryId) params.set('directoryId', command.directoryId)
    if (command.identity) params.set('identity', command.identity)
    const response = await fetch(`/__local-files/upload?${params}`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' },
      body: new Uint8Array(command.data).buffer,
    })
    const reply = await response.json() as DesktopReply<unknown>
    if (reply.ok === false) throw new DesktopBridgeError(reply.error.code, reply.error.message)
    return reply.result
  }
  return call(bridge => {
    if (typeof bridge.files !== 'function')
      throw new DesktopBridgeError('desktop_update_required', '请更新并重启咕咕后使用文件库')
    return bridge.files(command)
  })
}

export function hasDesktopFileDrag() {
  return typeof (window as DesktopWindow).guguDesktop?.startFileDrag === 'function'
}

export function startDesktopFileDrag(directoryId: import('@gugu/core/desktop').DesktopFileDirectory, path: string | string[], preview?: string) {
  return call(bridge => {
    if (!bridge.startFileDrag) throw new DesktopBridgeError('unsupported', '请在咕咕桌面应用中拖出文件')
    return bridge.startFileDrag(directoryId, path, preview)
  })
}

export function hasDesktopQqPairing() {
  return typeof ((window as DesktopWindow).guguDesktop ?? createPreviewBridge())?.qqPairing === 'function'
}

export function requestDesktopQqPairing(command: Parameters<DesktopBridge['qqPairing']>[0]) {
  return call(bridge => bridge.qqPairing(command))
}

export function hasDesktopFeishuPairing() {
  return typeof ((window as DesktopWindow).guguDesktop ?? createPreviewBridge())?.feishuPairing === 'function'
}

export function requestDesktopFeishuPairing(command: Parameters<DesktopBridge['feishuPairing']>[0]) {
  return call(bridge => bridge.feishuPairing(command))
}

export function hasDesktopWechatPairing() {
  return typeof ((window as DesktopWindow).guguDesktop ?? createPreviewBridge())?.wechatPairing === 'function'
}

export function requestDesktopWechatPairing(command: Parameters<DesktopBridge['wechatPairing']>[0]) {
  return call(bridge => bridge.wechatPairing(command))
}

export function hasDesktopTelegramGateway() {
  return typeof ((window as DesktopWindow).guguDesktop ?? createPreviewBridge())?.telegramGateway === 'function'
}

export function requestDesktopTelegram(command: Parameters<DesktopBridge['telegramGateway']>[0]) {
  return call(bridge => bridge.telegramGateway(JSON.parse(JSON.stringify(command))))
}

function requestSchedule(command: DesktopScheduleCommand) {
  return call(bridge => {
    if (typeof bridge.scheduleTask !== 'function')
      throw new DesktopBridgeError('desktop_update_required', '请更新并重启咕咕后管理定时任务')
    return bridge.scheduleTask(command)
  })
}

function scheduleFields(data: Record<string, unknown>) {
  const { name, payload, schedule_kind, cron, interval_minutes, start_at, end_at, enabled, channels, execution_mode, model_id, reminder_lead_minutes, im_delivery } = data
  return Object.fromEntries(Object.entries({ name, payload, schedule_kind, cron, interval_minutes, start_at, end_at, enabled, channels, execution_mode, model_id, reminder_lead_minutes, im_delivery })
    .filter(([, value]) => value !== undefined))
}

function watchPreviewChanges(action: string, listeners: Record<string, () => void>, background = false) {
  if (!createPreviewBridge()) return
  const controller = new AbortController()
  let retry: number | undefined
  let delay = 1_000
  const pending = new Set<() => void>()
  const flush = () => {
    if (!background && document.visibilityState !== 'visible') return
    for (const listener of pending) listener()
    pending.clear()
  }
  async function connect() {
    try {
      const response = await fetch(agentSessionPreviewPath, {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ method: 'agentSessions', args: [{ action }] }),
      })
      if (!currentPreviewWorkspace(response) || !response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
        await response.body?.cancel()
        return
      }
      const reader = response.body.getReader()
      const decoder = createAgentChatSseDecoder()
      try {
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read()
          if (done || controller.signal.aborted) break
          for (const raw of decoder.push(value)) {
            const event = JSON.parse(raw)
            if (!Object.hasOwn(listeners, event.type)) continue
            delay = 1_000
            pending.add(listeners[event.type]!)
            flush()
          }
        }
      } finally {
        await reader.cancel().catch(() => {})
        reader.releaseLock()
      }
    } catch { /* 重连后重新读取当前数据。 */ }
    finally {
      if (!controller.signal.aborted) {
        retry = window.setTimeout(() => void connect(), delay)
        delay = Math.min(delay * 2, 30_000)
      }
    }
  }
  document.addEventListener('visibilitychange', flush)
  void connect()
  return () => {
    controller.abort()
    window.clearTimeout(retry)
    document.removeEventListener('visibilitychange', flush)
  }
}

export const desktopRemoteNotifications = {
  async countUnread() {
    const result = await call(bridge => bridge.remoteNotifications?.({ action: 'count', systemOnly: true }) ?? Promise.resolve({ ok: true, result: null } as const))
    return result && 'count' in result ? result.count : 0
  },
  async list(cachedOnly = false) {
    const result = await call(bridge => bridge.remoteNotifications?.({ action: 'list', cachedOnly }) ?? Promise.resolve({ ok: true, result: null } as const))
    return result && 'notices' in result ? result : null
  },
  markRead: (ids: number[], scope: string) => call(bridge => bridge.remoteNotifications({ action: 'read', ids, scope })),
  dismiss: (scope: string, id?: number) => call(bridge => bridge.remoteNotifications({ action: 'dismiss', scope, id })),
  onChanged(listener: () => void) {
    const native = nativeDesktopBridge()
    if (native) return native.onRemoteNotificationsChanged?.(listener)
    return watchPreviewChanges('watchNotifications', { ready: listener, notifications_changed: listener })
  },
}

export const desktopNotifications = {
  async countUnread() {
    const result = await requestSchedule({ action: 'count-unread-notifications' })
    if (!result || !('unreadCount' in result))
      throw new DesktopBridgeError('invalid_response', '未收到通知未读数量')
    return result.unreadCount
  },
  async list() {
    const items: import('@gugu/core/desktop').DesktopNotification[] = []
    let before: number | undefined
    for (;;) {
      const page = await requestSchedule({ action: 'list-notifications', ...(before === undefined ? {} : { before }) }) as typeof items
      items.push(...page)
      if (page.length < 20 || items.length >= 2000) return items
      before = page.at(-1)!.id
    }
  },
  markRead: (ids: number[]) => requestSchedule({ action: 'read-notifications', ids }),
  onChanged: (listener: () => void) => (window as DesktopWindow).guguDesktop?.onScheduleChanged?.(listener),
}

export const desktopSchedules = {
  listDeliveryTargets: (platform: string) => requestSchedule({ action: 'targets', platform }) as Promise<{ groups: { chat_id: string; title: string }[]; private_available: boolean }>,
  channels: () => requestSchedule({ action: 'channels' }) as Promise<{ channels: string[] }>,
  async list(eventId?: number) {
    const tasks: DesktopScheduledTask[] = []
    let before: number | null = null
    do {
      const command: DesktopScheduleCommand = { action: 'list', ...(before === null ? {} : { before }), ...(eventId === undefined ? {} : { eventId }) }
      const page = await requestSchedule(command) as { tasks: DesktopScheduledTask[]; nextBefore: number | null }
      tasks.push(...page.tasks)
      before = page.nextBefore
    } while (before !== null)
    return { tasks }
  },
  create: (data: Record<string, unknown>, eventId?: number) =>
    requestSchedule({ action: 'create', fields: scheduleFields(data), ...(eventId === undefined ? {} : { eventId }) }) as Promise<DesktopScheduledTask>,
  update: (id: number, data: Record<string, unknown>, eventId?: number) =>
    requestSchedule({ action: 'update', id, fields: scheduleFields(data), ...(eventId === undefined ? {} : { eventId }) }) as Promise<DesktopScheduledTask>,
  delete: (id: number, eventId?: number) => requestSchedule({ action: 'delete', id, ...(eventId === undefined ? {} : { eventId }) }),
  run: (id: number) => requestSchedule({ action: 'run', id }) as Promise<{ msg: string }>,
  onChanged: (listener: () => void) => (window as DesktopWindow).guguDesktop?.onScheduleChanged?.(listener),
}

export const desktopData = {
  createDroppedFileReference: (file: File) => call(bridge => bridge.createDroppedFileReference!(file)),
  openDroppedFileReference: (id: string) => call(bridge => {
    if (typeof bridge.openDroppedFileReference !== 'function')
      throw new DesktopBridgeError('unsupported', '请更新桌面应用后打开本机文件')
    return bridge.openDroppedFileReference(id)
  }),
  search: (queries: string[], expansion?: Parameters<DesktopBridge['search']>[1]) => call(bridge => expansion === undefined ? bridge.search(queries) : bridge.search(queries, expansion)),
  readLogs: (kind: Parameters<DesktopBridge['readLogs']>[0]) => call(bridge => bridge.readLogs(kind)),
  appearance: (options?: { refreshRemote?: boolean }) => call(bridge => options ? bridge.appearance(options) : bridge.appearance()),
  onPreferencesChanged(listener: () => void) {
    const native = nativeDesktopBridge()
    if (native) return native.onPreferencesChanged?.(listener)
    return watchPreviewChanges('watchPreferences', { ready: listener, preferences_changed: listener }, true)
  },
  agentUsage: () => call(bridge => bridge.agentUsage()),
  agentPreference: (kind: DesktopAgentPreferenceKind, patch?: DesktopAgentPreferencePatch) => call(bridge => patch === undefined ? bridge.agentPreference(kind) : bridge.agentPreference(kind, patch)),
  clearAgentMemory: () => call(bridge => bridge.clearAgentMemory()),
  clearAgentAttachments: () => call(bridge => bridge.clearAgentAttachments()),
  updateAppearance: (patch: Partial<DesktopAppearancePreferences>) => call(bridge => bridge.updateAppearance(patch)),
  onboarding: (patch?: Record<string, unknown>, reopen?: true) => call(bridge => bridge.onboarding(patch, reopen)),
  projects: () => call(bridge => bridge.projects()),
  createProject: (name: string) => call(bridge => bridge.createProject(name)),
  renameProject: (id: number, version: number, name: string) => call(bridge => bridge.renameProject(id, version, name)),
  async projectBoard(collection: DesktopProjectCollection) {
    const projects: DesktopProjectDetails[] = []
    let offset: number | null = 0
    while (offset !== null) {
      const currentOffset: number = offset
      const page = await callProjectBoard(bridge => bridge.projectBoard(collection, currentOffset))
      for (const project of page.items) projects.push(project)
      offset = page.nextOffset
    }
    return projects
  },
  projectDetails: (id: number) => callProjectBoard(bridge => bridge.projectDetails(id)),
  createBoardProject: (fields: Record<string, unknown>, operationId?: string) =>
    callProjectBoard(bridge => bridge.createBoardProject(JSON.parse(JSON.stringify(fields)), operationId)),
  updateBoardProject: (id: number, version: number, fields: Record<string, unknown>) =>
    callProjectBoard(bridge => bridge.updateBoardProject(id, version, JSON.parse(JSON.stringify(fields)))),
  deleteBoardProject: (id: number) => callProjectBoard(bridge => bridge.deleteBoardProject(id)),
  purgeBoardProject: (id: number) => callProjectBoard(bridge => {
    if (typeof bridge.purgeBoardProject !== 'function')
      throw new DesktopBridgeError('desktop_update_required', '请更新并重新启动桌面应用后再永久删除项目')
    return bridge.purgeBoardProject(id)
  }),
  restoreBoardProject: (id: number) => callProjectBoard(bridge => bridge.restoreBoardProject(id)),
  onWorkspaceChanged(projects: () => void, mind: () => void) {
    const native = nativeDesktopBridge()
    if (native) {
      const stopProjects = native.onProjectsChanged?.(projects)
      const stopMind = native.onMindChanged?.(mind)
      return () => { stopProjects?.(); stopMind?.() }
    }
    // 项目同步和重连都需要刷新整个工作区，笔记变更只刷新笔记与画布。
    return watchPreviewChanges('watchProjects', { ready: projects, projects_changed: projects, mind_changed: mind })
  },
  onClientsChanged: (listener: () => void) => (window as DesktopWindow).guguDesktop?.onClientsChanged?.(listener),
  clients: () => call(bridge => bridge.clients()),
  clientRelated: (id: number) => call(bridge => bridge.clientRelated(id)),
  createClient: (fields: Parameters<DesktopBridge['createClient']>[0]) => call(bridge => bridge.createClient(fields)),
  renameClient: (id: number, fields: Parameters<DesktopBridge['renameClient']>[1]) => call(bridge => bridge.renameClient(id, fields)),
  deleteClient: (id: number) => call(bridge => bridge.deleteClient(id)),
  calendar: () => call(bridge => bridge.calendar()),
  createCalendarEvent: (title: string, date: string, details?: { time?: string | null; endTime?: string | null; description?: string | null }) => call(bridge => bridge.createCalendarEvent(title, date, details)),
  updateCalendarEvent: (id: number, body: { version: number; title?: string; date?: string; time?: string | null; endTime?: string | null; description?: string | null }) => call(bridge => bridge.updateCalendarEvent(id, body)),
  deleteCalendarEvent: (id: number, version: number) => call(bridge => bridge.deleteCalendarEvent(id, version)),
  canvases: () => call(bridge => bridge.canvases()),
  createCanvas: (title: string) => call(bridge => bridge.createCanvas(title)),
  // 画布数据可能来自响应式 Store，Electron IPC 只能接收可克隆的普通数据。
  updateCanvas: (id: number, body: { title?: string; data?: Record<string, unknown> }) =>
    call(bridge => bridge.updateCanvas(id, JSON.parse(JSON.stringify(body)))),
  deleteCanvas: (id: number) => call(bridge => bridge.deleteCanvas(id)),
  canvasItems: (canvasId: number) => call(bridge => bridge.canvasItems(canvasId)),
  canvasRelations: (canvasId: number) => call(bridge => bridge.canvasRelations(canvasId)),
  addCanvasItem: (canvasId: number, body: Parameters<DesktopBridge['addCanvasItem']>[1]) => call(bridge => bridge.addCanvasItem(canvasId, body)),
  bringCanvasItemToFront: (canvasId: number, id: number, body: { x: number; y: number }) => call(bridge => bridge.bringCanvasItemToFront(canvasId, id, body)),
  createCanvasRelation: (body: { canvasId: number; srcNodeId: number; dstNodeId: number; allowParallel?: boolean }) => call(bridge => bridge.createCanvasRelation(body)),
  deleteCanvasRelation: (canvasId: number, id: number) => call(bridge => bridge.deleteCanvasRelation(canvasId, id)),
  createRefNode: (refType: 'project' | 'file' | 'event' | 'client' | 'note', refId: number) => call(bridge => bridge.createRefNode(refType, refId)),
  canvasNoteLocation: (nodeId: number) => call(bridge => bridge.canvasNoteLocation(nodeId)),
  createCanvasNote: (canvasId: number, body: { title?: string; contentMd?: string; color?: string | null; x?: number; y?: number; w?: number | null; h?: number | null; z?: number }) => call(bridge => bridge.createCanvasNote(canvasId, body)),
  updateCanvasNote: (id: number, fields: { version: number; contentMd?: string; title?: string | null; color?: string | null }) => call(bridge => bridge.updateCanvasNote(id, fields)),
  updateCanvasItem: (canvasId: number, id: number, body: { x?: number; y?: number; w?: number | null; h?: number | null; z?: number; collapsed?: boolean; data?: Record<string, unknown> }) => call(bridge => bridge.updateCanvasItem(canvasId, id, body)),
  deleteCanvasItem: (canvasId: number, id: number) => call(bridge => bridge.deleteCanvasItem(canvasId, id)),
  notes: () => call(bridge => bridge.notes()),
  createNote: (contentMd: string, color?: string) => call(bridge => bridge.createNote(contentMd, color)),
  updateNote: (id: number, fields: { version: number; contentMd?: string; title?: string | null; color?: string | null }) => call(bridge => bridge.updateNote(id, fields)),
  deleteNote: (id: number) => call(bridge => bridge.deleteNote(id)),
  undoPreview: (contextId: string) => call(bridge => bridge.undoPreview(contextId)),
  undoApply: (contextId: string, undoId: string, operationId: string) => call(bridge => bridge.undoApply(contextId, undoId, operationId)),
  undoRedo: (contextId: string, undoId: string, operationId: string) => call(bridge => bridge.undoRedo(contextId, undoId, operationId)),
  sandboxStatus: () => call(bridge => bridge.sandboxStatus()),
  receipt: (operationId: string) => call(bridge => bridge.receipt(operationId)),
}
