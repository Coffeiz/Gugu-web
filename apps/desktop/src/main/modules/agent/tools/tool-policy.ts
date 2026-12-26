/** 桌面 Agent 不提供文件回收站工具；本地文件操作统一通过桌面 Shell 与系统废纸篓。 */
export const DESKTOP_DISABLED_AGENT_TOOLS = Object.freeze([
  'list_trash',
  'restore_item',
  'permanent_delete',
])

export function desktopAgentToolPolicy() {
  return { disabledTools: [...DESKTOP_DISABLED_AGENT_TOOLS] }
}
