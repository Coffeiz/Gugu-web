const contactToolAliases = new Map([
  ['list_clients', 'list_contacts'],
  ['create_client', 'create_contact'],
  ['update_client', 'update_contact'],
  ['delete_client', 'delete_contact'],
])

export function canonicalAgentToolName(name: string): string {
  return contactToolAliases.get(name) ?? name
}

const CONFIGURED_AGENT_TOOL_NAMES = new Set([
  'shell', 'background_task', 'view_media', 'generate_image', 'open_item', 'send_item', 'save_attachment', 'list_recent_attachments', 'delete_item', 'list_trash', 'restore_item', 'permanent_delete',
  'session_search', 'session_list', 'session_read', 'session_send', 'search_memory', 'group_context_search', 'remember', 'list_pins', 'unpin_message', 'get_current_time', 'get_upcoming',
  'list_events', 'list_scheduled_tasks', 'create_scheduled_task', 'update_scheduled_task', 'delete_scheduled_task', 'list_workspaces', 'get_workspace',
  'list_contacts', 'create_contact', 'update_contact', 'list_projects', 'get_project', 'create_project', 'update_project', 'delete_project', 'delete_contact',
  'set_color', 'archive_project', 'add_stage', 'remove_stage', 'rename_stage', 'set_stages', 'update_stage',
  'canvas_list', 'canvas_get', 'canvas_search', 'canvas_focus_node', 'canvas_search_placeable', 'canvas_create', 'canvas_create_note', 'canvas_add_node', 'canvas_update_node', 'canvas_remove_node',
  'canvas_update_note', 'canvas_update_anchor', 'canvas_connect', 'canvas_delete', 'canvas_delete_note', 'canvas_disconnect', 'canvas_batch',
  'note_search', 'note_get', 'note_delete', 'note_restore', 'note_undo', 'use_skill', 'list_skills', 'create_skill', 'update_skill', 'delete_skill', 'note_create', 'note_update', 'ask_user',
  'search_tools', 'call_tool', 'manage_mcp_servers', 'web_search', 'web_download', 'http_get', 'similar_image_search', 'deep_research', 'send_link_buttons', 'list_mail', 'organize_mail', 'send_email',
  'read_knowledge', 'save_knowledge', 'update_knowledge', 'delete_knowledge', 'global_search', 'create_workspace', 'update_workspace', 'set_project_workspace',
  'agent_message', 'agent_wait', 'agent_inbox', 'agent_cancel', 'agent_inspect',
  'undo_last_action', 'create_event', 'update_event', 'delete_event',
])

/** Web 和桌面共享静态 Agent 工具白名单；动态 MCP 名称仍需由当前 Host 注册器验证。 */
export function filterConfiguredAgentTools(names: readonly string[]): string[] {
  return [...new Set(names.map(canonicalAgentToolName))].filter(name => CONFIGURED_AGENT_TOOL_NAMES.has(name)
    || (name.length <= 64 && /^mcp_[A-Za-z0-9_]+_[A-Za-z0-9_]+$/u.test(name)))
}

/** 动态工具只接受已经由当前身份注册器校验的名称。禁用策略在规范化后执行。 */
export function selectHostAgentTools(names: readonly string[], disabled: ReadonlySet<string>, registered: boolean) {
  const candidates = registered ? [...new Set(names.map(canonicalAgentToolName))] : filterConfiguredAgentTools(names)
  return candidates.filter(name => !disabled.has(name))
}
