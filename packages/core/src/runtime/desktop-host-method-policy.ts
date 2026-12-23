/** 桌面宿主 RPC 的传输契约。Worker 只能调用标为 worker 的方法，Core 可以直连宿主。 */
const desktopHostMethods = {
  'agent.chat.reply': 'worker',
  'agent.clients.changed': 'worker',
  'agent.mind.changed': 'worker',
  'agent.cloud.authorize': 'worker',
  'agent.email.accounts': 'worker',
  'agent.email.attachments': 'worker',
  'agent.email.list': 'worker',
  'agent.email.send': 'worker',
  'agent.files.acquireSkillLock': 'worker',
  'agent.files.commitDownload': 'worker',
  'agent.files.deleteItem': 'worker',
  'agent.files.downloadTarget': 'worker',
  'agent.files.globalSearch': 'worker',
  'agent.files.libraryFileReference': 'worker',
  'agent.files.openFolder': 'worker',
  'agent.files.overview': 'worker',
  'agent.files.present': 'worker',
  'agent.files.projectOverview': 'worker',
  'agent.files.projectPath': 'worker',
  'agent.files.projectWorkspaceBinding': 'worker',
  'agent.files.recordSkillHistory': 'worker',
  'agent.files.releaseSkillLock': 'worker',
  'agent.files.resolve': 'worker',
  'agent.files.resolveDroppedReference': 'worker',
  'agent.files.resolveWorkspaceReference': 'worker',
  'agent.files.saveAttachment': 'worker',
  'agent.files.searchReferences': 'core',
  'agent.files.workspaceInstructions': 'worker',
  'agent.files.workspaceList': 'worker',
  'agent.files.workspaceRoot': 'worker',
  'agent.projects.delete': 'worker',
  'agent.projects.restoreDirectory': 'worker',
  'agent.im.authorizeGroupTool': 'worker',
  'agent.im.readGroupMemoryContext': 'worker',
  'agent.im.sendAttachment': 'worker',
  'agent.im.sendLinks': 'worker',
  'agent.im.snapshot': 'worker',
  'agent.log.append': 'worker',
  'agent.media.generateCloudImage': 'worker',
  'agent.media.imageGeneration': 'worker',
  'agent.media.transcribe': 'core',
  'agent.memory.compaction.delegated': 'core',
  'agent.memory.history.changed': 'core',
  'agent.memory.resolveEmbedding': 'worker',
  'agent.memory.resolveReflectionModel': 'worker',
  'agent.schedules.im.authorize': 'worker',
  'agent.schedules.im.decodeGroup': 'worker',
  'agent.schedules.im.deliver': 'worker',
  'agent.schedules.im.groupCatalog': 'worker',
  'agent.schedules.im.privateTarget': 'worker',
  'agent.sessions.deliveryModel': 'worker',
  'agent.schedules.model': 'worker',
  'agent.schedules.modelCatalog': 'worker',
  'agent.search.deep_research': 'worker',
  'agent.search.deep_research.available': 'worker',
  'agent.search.similar_image_search': 'worker',
  'agent.search.similar_image_search.available': 'worker',
  'agent.shell.trash': 'worker',
  'agent.tools.policy': 'worker',
  'network.resolveProxy': 'worker',
} as const

type DesktopHostRpcMethod = keyof typeof desktopHostMethods
type DesktopHostRpcHandler = (
  params: Record<string, unknown>, signal: AbortSignal, method: DesktopHostRpcMethod,
) => unknown

export type DesktopHostRpcHandlers = Record<DesktopHostRpcMethod, DesktopHostRpcHandler>

function isDesktopHostRpcMethod(method: string): method is DesktopHostRpcMethod {
  return Object.hasOwn(desktopHostMethods, method)
}

/** 这里只校验 RPC 传输边界。会话工具授权仍由工具策略及处理器校验。 */
export function isAllowedDesktopAgentHostRequest(method: string): boolean {
  return isDesktopHostRpcMethod(method) && desktopHostMethods[method] === 'worker'
}

export function createDesktopHostRpcDispatcher(handlers: Partial<DesktopHostRpcHandlers>, unsupported: () => never) {
  for (const method of Object.keys(handlers)) {
    if (!isDesktopHostRpcMethod(method)) throw new Error('桌面宿主绑定了未声明的 RPC 方法')
  }
  return async ({ method, params, signal }: { method: string; params: Record<string, unknown>; signal: AbortSignal }) => {
    if (!isDesktopHostRpcMethod(method) || !Object.hasOwn(handlers, method)) return unsupported()
    const handler = handlers[method]
    return handler ? handler(params, signal, method) : unsupported()
  }
}

export { cloudImageFrames, CloudImageParts } from './cloud-image-frames.js'
