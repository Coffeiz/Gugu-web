import { createListPinsTool } from './conversations/pins.js'
import { createProjectWorkspaceBindingTool, type ProjectWorkspaceBindingPort } from './workspaces/index.js'
import { CoreError } from '../../contracts/index.js'
import { agentProjectDispatchKey } from './projects/creation-port.js'
import { createPresentFileTool, createListRecentAttachmentsTool, createDeleteFileTool } from './index.js'
import { createGroupContextSearchTool, createImOwnerSessionBindTool, type GroupContextSearchPort, type ImOwnerSessionBindPort } from './index.js'
import { createImReactionTools, type ImReactionPort } from '../../im/reaction-tool.js'
import { createNoteLifecycleTools, createNoteWriteTools, type NoteLifecyclePort, type createNoteWritePort, type ToolDefinition } from './index.js'
import { createLinkButtonsTools, type LinkButtonDeliveryPort } from './index.js'
import { createAskUserTool, createCallToolAdapter, type AskUserAuthorizationPort } from './index.js'
import type { FileDeletePort, RecentAttachmentsPort, FilePresentationPort } from './index.js'
import { createConversationReadTool, createConversationSearchTool, type ConversationReadPort, type ConversationSearchPort } from './index.js'
import { createSessionListTool, createSessionReadTool, createSessionSendTool, type ConversationSessionsPort, type SessionSendGatePort } from './index.js'
import { createMemorySearchTool, createRememberTool, type MemorySearchPort, type RememberMemoryPort } from './index.js'
import { createKnowledgeReadTool, createKnowledgeWriteTools, type KnowledgeReadPort, type KnowledgeWritePort } from './index.js'
import { createCanvasPlacementTools, createCanvasRelationTools, createCanvasEditTools, createCanvasBatchTool, createCanvasDeleteNoteTool, createCanvasDisconnectTool, createCanvasDeleteTool, type CanvasBatchPort, type CanvasDeleteNotePort, type CanvasDisconnectPort, type CanvasDeletePort, type CanvasEditPort } from './index.js'
import { createCanvasPlaceableSearchTool, createCanvasCreateTool, createSkillManagementReadTools } from './index.js'
import type { CanvasCreatePort, SkillMetadataListPort } from './index.js'
import type { createAgentPlaceableSearch } from '../../mind/index.js'
import type { AgentCanvasReader } from './index.js'
import type { createAgentCalendarReader, CalendarEventReadPort } from '../../calendar/index.js'
import type { createAgentMindReader } from '../../mind/index.js'
import type { SqlDataRuntime } from '../../data/index.js'
import type { GlobalSearchOperations } from '@gugu/search'
import type { createAgentWorkspaceQueries } from '../../index.js'
import { createClientTools, createClientDeleteTool, createCanvasReadTools, createWorkspaceUpdateTool, createWorkspaceTool, createNoteReadTools, createSearchToolsTool, createProjectStageTools, createListEventsTool, createCalendarEventCreateTool, createCalendarEventUpdateTool, createCalendarDeleteTool, createWorkspaceReadTools, createProjectMutationTools, createGlobalSearchTool, createUpcomingTool, createGetProjectTool, createListProjectsTool, createListScheduledTasksTool, createProjectCreationPort, createProjectTool, createTimeTool, createToolRegistry, createUseSkillTool, createHttpGetTool } from './index.js'
import type { ClientDeletePort, CalendarDeletePort, CalendarEventCreateToolPort, CalendarEventUpdateToolPort, WorkspaceMutationPort, WorkspaceCreatePort, ProjectMutationPort, ProjectFileOverview, ScheduledTaskListPort, UseSkillPorts } from './index.js'
import type { ProjectCreateRuntime } from '../../projects/project-create.js'

type AuthorizedToolName = 'generate_image' | 'shell' | 'create_project' | 'list_contacts' | 'create_contact' | 'update_contact' | 'delete_contact' | 'list_projects' | 'get_project' | 'get_current_time' | 'use_skill' | 'list_scheduled_tasks' | 'create_scheduled_task' | 'update_scheduled_task' | 'delete_scheduled_task' | 'global_search' | 'get_upcoming' | 'list_trash' | 'restore_file' | 'restore_folder' | 'permanent_delete' | 'list_events' | 'create_event' | 'update_event' | 'delete_event' | 'list_workspaces' | 'create_workspace' | 'set_project_workspace' | 'undo_last_action' | 'update_project' | 'set_color' | 'archive_project' | 'add_stage' | 'remove_stage' | 'rename_stage' | 'set_stages' | 'update_stage' | 'note_search' | 'note_get' | 'search_tools' | 'canvas_list' | 'canvas_get' | 'canvas_search' | 'canvas_focus_node' | 'update_workspace' | 'canvas_search_placeable' | 'canvas_create' | 'canvas_batch' | 'canvas_delete_note' | 'canvas_disconnect' | 'canvas_delete' | 'list_skills' | 'create_skill' | 'update_skill' | 'call_tool' | 'manage_mcp_servers' | 'http_get' | 'web_search' | 'similar_image_search' | 'deep_research' | 'delete_skill' | 'note_create' | 'note_update' | 'canvas_update_node' | 'canvas_remove_node' | 'canvas_update_note' | 'canvas_create_note' | 'canvas_add_node' | 'canvas_update_anchor' | 'canvas_connect' | 'note_delete' | 'note_restore' | 'note_undo' | 'view_media' | 'delete_file' | 'delete_item' | 'send_item' | 'open_item' | 'save_attachment' | 'list_recent_attachments' | 'list_mail' | 'send_email' | 'delete_knowledge' | 'delete_project' | 'web_download' | 'remember' | 'session_list' | 'session_read' | 'session_send'

import type { RunIdentity } from '../models.js'

export interface OwnerToolOptions {
  imageGeneration?: import('./contracts.js').ToolDefinition
  subagentTools?: ReturnType<typeof import('./subagent/index.js').createSubagentServiceTools>
  groupContext?: GroupContextSearchPort
  imOwnerSession?: ImOwnerSessionBindPort
  imReaction?: { platform: 'feishu'; port: ImReactionPort }
  core: SqlDataRuntime
  /** 没有可信项目创建后端时，不开放创建工具。 */
  projects?: ProjectCreateRuntime
  /** 可信权限服务；模型输出不得决定此权限。 */
  authorize(identity: RunIdentity, name: AuthorizedToolName | 'send_link_buttons' | 'ask_user' | 'restore_file' | 'restore_folder' | 'read_conversation' | 'search_conversations' | 'search_memory' | 'read_knowledge' | 'save_knowledge' | 'update_knowledge'): Promise<boolean>
  /** 历史正文读取必须限定可信 owner；缺少共享读取服务时不开放。 */
  unpinMessage?: import('./contracts.js').ToolDefinition
  conversationPins?: import('../sessions/pins.js').ConversationPins
  conversations?: ConversationReadPort
  /** 会话互通：列表与读取端口（owner 限定）；缺少时不注册。 */
  sessions?: ConversationSessionsPort
  /** 会话发送的事务内投递端口；缺少时不注册 session_send。 */
  sessionSend?: SessionSendGatePort
  /** 必须同时提供 owner 限定的 RAG 与会话定位能力。 */
  conversationSearch?: ConversationSearchPort
  /** Memory 文件、scope ACL、授权和可选 embedding 均须由可信 Host 完整提供。 */
  memorySearch?: MemorySearchPort
  remember?: RememberMemoryPort
  /** 知识正文由 owner FS 读取，关键词召回必须走正式索引和可信 scope 授权。 */
  knowledge?: KnowledgeReadPort
  /** Markdown 主存储、索引失效和持久重建端口；删除工具仍需确认协议。 */
  knowledgeWrites?: KnowledgeWritePort
  knowledgeDelete?: ToolDefinition
  /** Host 已装配普通问题激活和回答消费时显式开放。 */
  askUser?: AskUserAuthorizationPort
  callTool?: boolean
  webSearch?: ToolDefinition
  webDownload?: ToolDefinition
  deepResearch?: ToolDefinition
  similarImageSearch?: ToolDefinition
  mcpManagement?: ToolDefinition
  /** 只读 owner 文件必须由 Host 解析文件记录并使用 packages/fs 授权根打开。 */
  viewMedia?: ToolDefinition
  presentFile?: FilePresentationPort
  shell?: import('./index.js').ToolDefinition
  fileDelete?: FileDeletePort
  saveAttachment?: ToolDefinition
  recentAttachments?: RecentAttachmentsPort
  /** 文件库、附件与安全公网图片的产物准备能力；没有能力时不注册。 */
  sendFile?: ToolDefinition
  sendItemCards?: boolean
  /** 仅提供可信渠道与可恢复投递时开放；不会推断或降级渠道。 */
  linkButtons?: LinkButtonDeliveryPort
  /** 仅由具备持久确认和实际 SMTP 的 Host 注入。 */
  listMail?: ToolDefinition
  sendEmail?: ToolDefinition
  /** 未提供可信用户时区时，不能开放时间工具。 */
  time?: { now(): Date; timezone(identity: RunIdentity): Promise<string> }
  currentTime?: NonNullable<OwnerToolOptions['time']>
  /** 仅在可按用户和项目安全读取文件概览时开放项目详情。 */
  fileOverview?: (identity: RunIdentity, projectId: number, signal: AbortSignal) => Promise<ProjectFileOverview>
  /** 技能来源和用户权限由可信 Host 提供；缺少能力时不开放。 */
  skills?: UseSkillPorts
  /** 平台和授权边界完备的定时任务共享只读服务。 */
  scheduledTasks?: ScheduledTaskListPort
  scheduledTaskWrites?: readonly ToolDefinition[]
  scheduledTaskDelete?: ToolDefinition
  /** 联系人删除需可信确认意图、事务 claim 与持久收据。 */
  publishClientsChanged?: (ownerId: string) => Promise<unknown>
  clientDelete?: ClientDeletePort
  /** 复用共享搜索服务，来源能力由可信 Host 明确装配。 */
  search?: GlobalSearchOperations
  searchAvailableSources?: boolean
  /** 可信日历读取能力；近期待办同时依赖用户时区。 */
  events?: CalendarEventReadPort
  /** 日历事件删除需同时提供目标确认和事务内 claim，缺少时不注册。 */
  calendarDelete?: CalendarDeletePort
  /** 创建事件/内联提醒需提供同事务 Core 写入及可信渠道目标解析能力。 */
  calendarCreate?: CalendarEventCreateToolPort
  /** 事件/提醒更新需同时具备 owner 目标解析、CAS 与共享 Core 写能力。 */
  calendarUpdate?: CalendarEventUpdateToolPort
  /** 必须是 Host 提供的固定公网目标且不跟随重定向的读取端口；缺失时不注册。 */
  httpGet?: Parameters<typeof createHttpGetTool>[0]
  diskTrashTools?: readonly ToolDefinition[]
  canvasPlaceableSearch?: ReturnType<typeof createAgentPlaceableSearch>
  canvasPlacements?: CanvasEditPort
  canvasRelations?: CanvasEditPort
  canvasEdits?: CanvasEditPort
  /** 持久确认及事务内claim未装配时不开放完整批处理工具。 */
  canvasBatch?: CanvasBatchPort
  /** 便签删除须由真实 Host 持久确认及事务内claim；未装配时不注册。 */
  canvasDeleteNote?: CanvasDeleteNotePort
  /** 关系删除须由真实 Host 持久确认及事务内claim；未装配时不注册。 */
  canvasDisconnect?: CanvasDisconnectPort
  /** 画布级联删除须由真实 Host 持久确认及事务内claim；未装配时不注册。 */
  canvasDelete?: CanvasDeletePort
  canvasCreation?: CanvasCreatePort
  skillMetadata?: SkillMetadataListPort
  /** 只有已装配共享写入收据或持久确认的操作才能注册。 */
  skillDelete?: ToolDefinition
  skillManagement?: readonly ToolDefinition[]
  canvases?: AgentCanvasReader
  workspaceMutations?: WorkspaceMutationPort
  workspaceCreation?: WorkspaceCreatePort
  /** 解绑声明必须同时提供持久确认能力。 */
  undoLastAction?: ToolDefinition
  noteWrites?: ReturnType<typeof createNoteWritePort>
  noteLifecycle?: NoteLifecyclePort
  notes?: ReturnType<typeof createAgentMindReader>
  calendar?: ReturnType<typeof createAgentCalendarReader>
  projectWorkspaceBinding?: ProjectWorkspaceBindingPort
  workspaces?: ReturnType<typeof createAgentWorkspaceQueries>
  /** 必须提供收据恢复能力；旧的仅apply桥接不会被Host开放。 */
  projectMutations?: ProjectMutationPort
  projectDelete?: ToolDefinition
}

/** 复用 Core 注册器和 Host 项目事务；危险工具未接确认门前不注册。 */
export function createOwnerToolRegistry(options: OwnerToolOptions) {
  const currentTime = options.currentTime ?? options.time
  const createProject = options.projects
    ? createProjectCreationPort({
      runtime: options.projects,
      keyForCall({ identity, roundId, toolCallId }) {
        const numericId = Number(identity.sessionId)
        const taskId = /^scheduled-task:([1-9]\d*)$/u.exec(identity.sessionId)?.[1]
        let sessionId: number | `scheduled-task:${number}`
        if (taskId && Number.isSafeInteger(Number(taskId))) sessionId = `scheduled-task:${Number(taskId)}`
        else if (/^[1-9]\d*$/u.test(identity.sessionId) && Number.isSafeInteger(numericId)) sessionId = numericId
        else throw new CoreError('invalid_request', '工具运行身份无效')
        const key = agentProjectDispatchKey({ sessionId, runId: identity.runId, roundId, toolCallId })
        if (!key) throw new CoreError('invalid_request', '工具运行身份无效')
        return key
      },
    })
    : null
  function publishContactMutation(tool: import('./contracts.js').ToolDefinition): import('./contracts.js').ToolDefinition {
    if (!options.publishClientsChanged || tool.effect !== 'write') return tool
    return { ...tool, async execute(input, scope, call) {
      const result = await tool.execute(input, scope, call)
      if (result.kind === 'completed' && result.successful && result.mutated)
        await Promise.resolve().then(() => options.publishClientsChanged!(scope.identity.ownerId)).catch(() => {})
      return result
    } }
  }
  const clientDelete = options.clientDelete?.confirmation
    ? publishContactMutation(createClientDeleteTool(options.clientDelete)) : undefined
  const groups: import('./contracts.js').ToolGroupDefinition[] = [
      ...(options.imageGeneration ? [{ id: 'media_generation', name: '生图', tools: [options.imageGeneration] }] : []),
      ...(options.conversationPins ? [{ id: 'conversation_pins', name: '会话置顶', tools: [createListPinsTool(options.conversationPins)] }] : []),
      ...(options.subagentTools ? [{ id: 'subagents', name: '子 Agent', tools: options.subagentTools }] : []),
      { id: 'files', name: '文件和附件', tools: [
        ...(options.viewMedia ? [options.viewMedia] : []),
        ...(options.presentFile ? [createPresentFileTool(options.presentFile)] : []),
        ...(options.saveAttachment ? [options.saveAttachment] : []),
        ...(options.recentAttachments ? [createListRecentAttachmentsTool(options.recentAttachments)] : []),
        ...(options.fileDelete && !options.diskTrashTools?.some(tool => tool.definition.name === 'delete_item') ? [createDeleteFileTool(options.fileDelete)] : []),
        ...(options.sendFile ? [options.sendFile] : options.sendItemCards && options.presentFile ? [createPresentFileTool(options.presentFile, 'send_item')] : []),
      ] },
      ...(options.diskTrashTools ? [{ id: 'trash', name: '磁盘回收站', tools: options.diskTrashTools.filter(tool => !tool.destructive) }] : []),
      { id: 'clients', name: '联系人', tools: [...createClientTools(options.core).map(publishContactMutation), ...(clientDelete && !clientDelete.destructive ? [clientDelete] : [])] },
      ...(options.conversations || options.conversationSearch || options.sessions ? [{ id:'conversations', name:'会话', tools:[
        ...(options.conversations?[createConversationReadTool(options.conversations)]:[]),
        ...(options.conversationSearch?[createConversationSearchTool(options.conversationSearch)]:[]),
        ...(options.sessions?[createSessionListTool(options.sessions), createSessionReadTool(options.sessions)]:[]),
      ] }] : []),
      ...(options.memorySearch || options.remember ? [{ id: 'memory', name: '记忆', tools: [
        ...(options.memorySearch ? [createMemorySearchTool(options.memorySearch)] : []),
        ...(options.remember ? [createRememberTool(options.remember, () => (options.time?.now() ?? new Date()).getTime() / 1000)] : []),
      ] }] : []),
      ...(options.knowledge || options.knowledgeWrites || options.knowledgeDelete ? [{ id:'knowledge', name:'知识', tools:[...(options.knowledge?[createKnowledgeReadTool(options.knowledge)]:[]),...(options.knowledgeWrites?createKnowledgeWriteTools(options.knowledgeWrites):[]),...(options.knowledgeDelete && !options.knowledgeDelete.destructive ? [options.knowledgeDelete] : [])] }] : []),
      ...(options.webSearch || options.deepResearch || options.similarImageSearch ? [{
        id: 'web_search', name: '联网搜索', tools: [
          ...(options.webSearch ? [options.webSearch] : []),
          ...(options.deepResearch ? [options.deepResearch] : []),
          ...(options.similarImageSearch ? [options.similarImageSearch] : []),
        ],
      }] : []),
      ...(options.mcpManagement ? [{ id: 'mcp_management', name: 'MCP 管理', tools: [options.mcpManagement] }] : []),
      ...(options.linkButtons ? [{ id:'link_buttons', name:'链接按钮', tools:createLinkButtonsTools(options.linkButtons) }] : []),
      { id: 'projects', name: '项目', tools: [
        createListProjectsTool(options.core),
        ...(options.fileOverview ? [createGetProjectTool({ core: options.core, fileOverview: options.fileOverview })] : []),
        ...(createProject ? [createProjectTool(createProject)] : []),
        ...(options.projectDelete ? [options.projectDelete] : []),
        ...(options.projectMutations?.reconcile ? [...createProjectMutationTools(options.projectMutations),...createProjectStageTools(options.projectMutations)] : []),
      ] },
      ...(options.time && options.events ? [{ id: 'overview', name: '总览', tools: [
        createUpcomingTool({ core: options.core, events: options.events, time: options.time }),
      ] }] : []),
      ...(options.calendar || options.calendarCreate || options.calendarUpdate || options.calendarDelete?.confirmation ? [{ id: 'calendar', name: '日历', tools: [
        ...(options.calendar ? [createListEventsTool(options.calendar)] : []),
        ...(options.calendarCreate ? [createCalendarEventCreateTool(options.calendarCreate)] : []),
        ...(options.calendarUpdate ? [createCalendarEventUpdateTool(options.calendarUpdate)] : []),
        ...(options.calendarDelete?.confirmation ? [createCalendarDeleteTool(options.calendarDelete)] : []),
      ] }] : []),
      ...(options.httpGet || options.webDownload ? [{ id: 'web', name: '联网读取', tools: [
        ...(options.httpGet ? [createHttpGetTool(options.httpGet)] : []),
        ...(options.webDownload ? [options.webDownload] : []),
      ] }] : []),
      ...(options.workspaces || options.workspaceMutations || options.workspaceCreation || options.projectWorkspaceBinding ? [{ id: 'workspaces', name: '工作区', tools: [
        ...(options.projectWorkspaceBinding ? [createProjectWorkspaceBindingTool(options.projectWorkspaceBinding)] : []),
        ...(options.workspaces ? createWorkspaceReadTools(options.workspaces) : []),
        ...(options.workspaceCreation ? [createWorkspaceTool(options.workspaceCreation)] : []),
        ...(options.workspaceMutations ? [createWorkspaceUpdateTool(options.workspaceMutations)] : []),
      ] }] : []),
      ...(options.undoLastAction ? [{ id: 'undo', name: '撤销', tools: [options.undoLastAction] }] : []),
      ...(options.canvases || options.canvasPlaceableSearch || options.canvasCreation || options.canvasEdits || options.canvasPlacements || options.canvasRelations || options.canvasBatch?.confirmation || options.canvasDeleteNote?.confirmation || options.canvasDisconnect?.confirmation || options.canvasDelete?.confirmation ? [{id:'canvas',name:'画布',tools:[
        ...(options.canvases ? createCanvasReadTools(options.canvases) : []),
        ...(options.canvasEdits ? createCanvasEditTools(options.canvasEdits) : []),
        ...(options.canvasBatch?.confirmation ? [createCanvasBatchTool(options.canvasBatch)] : []),
        ...(options.canvasDeleteNote?.confirmation ? [createCanvasDeleteNoteTool(options.canvasDeleteNote)] : []),
        ...(options.canvasDisconnect?.confirmation ? [createCanvasDisconnectTool(options.canvasDisconnect)] : []),
        ...(options.canvasDelete?.confirmation ? [createCanvasDeleteTool(options.canvasDelete)] : []),
        ...(options.canvasPlacements ? createCanvasPlacementTools(options.canvasPlacements) : []),
        ...(options.canvasRelations ? createCanvasRelationTools(options.canvasRelations) : []),
        ...(options.canvasPlaceableSearch ? [createCanvasPlaceableSearchTool(options.canvasPlaceableSearch)] : []),
        ...(options.canvasCreation ? [createCanvasCreateTool(options.canvasCreation)] : []),
      ]}] : []),
      ...(options.skillMetadata || options.skillManagement || options.skillDelete ? [{id:'skill_management',name:'技能管理',tools:[...(options.skillMetadata?createSkillManagementReadTools(options.skillMetadata):[]),...(options.skillManagement??[]),...(options.skillDelete && !options.skillDelete.destructive ? [options.skillDelete] : [])]}] : []),
      ...(options.search ? [{ id: 'global_search', name: '站内搜索', tools: [createGlobalSearchTool(options.search, options.searchAvailableSources)] }] : []),
      ...(currentTime ? [{ id: 'time', name: '时间', tools: [createTimeTool(currentTime)] }] : []),
      ...(options.imOwnerSession ? [{ id: 'im_owner_session', name: '私聊会话绑定', tools: [createImOwnerSessionBindTool(options.imOwnerSession)] }] : []),
      ...(options.imReaction ? [{ id: 'im_reaction', name: '表情回应', tools: createImReactionTools('feishu', options.imReaction.port) }] : []),
      ...(options.groupContext ? [{ id: 'group_context', name: '当前群上下文', tools: [createGroupContextSearchTool(options.groupContext)] }] : []),
      { id: 'meta', name: '元工具', tools: [createSearchToolsTool(identity=>registry.capabilities(identity)),...(options.skills?[createUseSkillTool(options.skills)]:[]),...(options.askUser?[createAskUserTool(options.askUser)]:[]),...(options.callTool?[createCallToolAdapter()]:[])] },
      ...(options.notes || options.noteLifecycle || options.noteWrites ? [{id:'mind',name:'思维笔记',tools:[...(options.notes?createNoteReadTools(options.notes):[]),...(options.noteLifecycle?createNoteLifecycleTools(options.noteLifecycle):[]),...(options.noteWrites?createNoteWriteTools(options.noteWrites):[])]}] : []),
      ...(options.listMail || options.sendEmail && !options.sendEmail.destructive ? [{ id: 'email', name: '邮件', tools: [
        ...(options.listMail ? [options.listMail] : []),
        ...(options.sendEmail && !options.sendEmail.destructive ? [options.sendEmail] : []),
      ] }] : []),
      ...(options.scheduledTasks || options.scheduledTaskWrites?.length || options.scheduledTaskDelete ? [{
        id: 'scheduled_tasks', name: '定时任务', tools: [
          ...(options.scheduledTasks ? [createListScheduledTasksTool(options.scheduledTasks)] : []),
          ...(options.scheduledTaskWrites ?? []),
          ...(options.scheduledTaskDelete ? [options.scheduledTaskDelete] : []),
        ],
      }] : []),
    ]
  const registry: ReturnType<typeof createToolRegistry> = createToolRegistry({
    confirmationGatedDestructiveTool: options.shell,
    confirmationGatedDestructiveTools: [
      ...(options.unpinMessage ? [options.unpinMessage] : []),
      ...(options.diskTrashTools?.filter(tool => tool.destructive) ?? []),
      ...(options.knowledgeDelete?.destructive ? [options.knowledgeDelete] : []),
      ...(options.skillDelete?.destructive ? [options.skillDelete] : []),
      ...(clientDelete?.destructive ? [clientDelete] : []),
      ...(options.sendEmail?.destructive ? [options.sendEmail] : []),
    ],
    preauthorizedDestructiveTools: [
      ...(options.sessions && options.sessionSend ? [createSessionSendTool(options.sessions, options.sessionSend)] : []),
    ],
    groups,
    authorize: (identity, name) => options.authorize(identity, name as AuthorizedToolName | 'send_link_buttons' | 'ask_user' | 'restore_file' | 'restore_folder' | 'read_conversation' | 'search_conversations' | 'search_memory' | 'read_knowledge' | 'save_knowledge' | 'update_knowledge'),
  })
  return Object.assign(registry, { definitions: groups.flatMap(group => group.tools) })
}
