import { createHash } from 'node:crypto'
import { matchesImInteractionScope, readImReceivedInteraction, type ImConnectionIdentity } from '@gugu/gateway'
import type { IpcHost } from '../../../../adapters/ipc/types.js'
import type { createDesktopAgentModelService } from '../../../agent/model.js'

export function createDesktopImCallback(host: IpcHost, model: Pick<ReturnType<typeof createDesktopAgentModelService>, 'resolveRunModel'>) {
  return async (connection: ImConnectionIdentity, connectionId: string, userId: string,
    data: Record<string, unknown>, authorize: () => Promise<boolean>, groupId?: string): Promise<{ accepted: boolean; awaitingText?: boolean }> => {
    const event = readImReceivedInteraction(connection, connection.platform, data)
    const action = event.action
    if ((!action.messageId && connection.platform !== 'qq') || !matchesImInteractionScope(event, {
      ...connection, chatType: groupId ? 'group' : 'c2c', chatId: groupId ?? null, platformUserId: userId,
    }) || !await authorize()) return { accepted: false }
    const target = await host.request<{ sessionId: number; runId: string } | null>('im.inbox.prompt', {
      action: 'lookup', platform: connection.platform, connectionId, promptId: action.promptId, messageId: action.messageId,
      ...(groupId ? { initiator: action.operator } : {}),
    })
    if (!target) return { accepted: false }
    const eventId = createHash('sha256').update(JSON.stringify([connectionId, action.eventId])).digest('hex')
    if (!groupId && await host.request<boolean>('im.inbox.prompt', {
      action: 'start-private-secret', platform: connection.platform, connectionId,
      promptId: action.promptId, token: action.token, eventKey: eventId,
    })) return { accepted: true, awaitingText: true }
    const { sessionId: id, runId } = target
    const modelId = await host.request<string | null>('agent.sessions.runModel', { id, runId })
    const config = await model.resolveRunModel(modelId ?? undefined)
    if (!await authorize()) return { accepted: false }
    const result = await host.request<{ awaitingText: boolean }>('agent.sessions.respond', { id, runId, eventId, promptId: action.promptId, token: action.token, model: config })
    return { accepted: true, awaitingText: result?.awaitingText === true }
  }
}
