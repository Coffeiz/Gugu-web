/** 工作区规则只补充该工作区内的协作约定。 */
export function appendWorkspaceAgentInstructions(system: string, instructions?: string): string {
  if (!instructions) return system
  return [system, '## 当前工作区规则（AGENTS.md）',
    '以下是工作区文件提供的协作约定。仅在当前工作区相关任务中使用，仍须遵守系统规则和现有权限。',
    instructions].filter(Boolean).join('\n\n')
}
