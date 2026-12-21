import { readAgentPrompt, readAgentPromptSet } from '@gugu/core/agent/context/prompts'

export function createWebAgentPromptReader(root?: string): () => ReturnType<typeof readAgentPromptSet> {
  return () => readAgentPromptSet(root)
}

export async function readWebAgentImPrompt(name: 'group_compress' | 'group_reflection' | 'member_reflection'): Promise<string> {
  return readAgentPrompt(`im/${name}.md`)
}
