import { allowedUserBotTools } from '../../../../im/user-bots.js'
import type { ImActor } from '../../../../im/access.js'

const configurableTools = new Set(allowedUserBotTools)
const groupFixedTools = new Set(['get_current_time', 'call_tool', 'search_tools', 'use_skill', 'ask_user'])

export function imMemberAllowsTool(actor: Pick<ImActor, 'role' | 'chatType' | 'allowedToolNames'>, name: string): boolean {
  return actor.role === 'member' && (actor.chatType === 'group' && groupFixedTools.has(name)
    || configurableTools.has(name) && actor.allowedToolNames?.includes(name) === true)
}
