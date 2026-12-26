import { consumeDesktopImText } from '../interactions/text.js'
import { rm } from 'node:fs/promises'
import { writeDesktopAgentAttachment } from '../../../agent/attachments.js'
import { createHash, randomUUID } from 'node:crypto'
import type { safeStorage } from 'electron'
import { imAdmissionKeys, receiveMessage, rollbackImMedia, IM_MEDIA_MAX_FILE_BYTES, type ImConnectionIdentity, type ImConversationScope, type ImReceivedMessage } from '@gugu/gateway'
import type { IpcHost } from '../../../../adapters/ipc/types.js'
import type { createDesktopAgentModelService } from '../../../agent/model.js'
import { parseImControlCommand } from '@gugu/core/im/shortcut'
import { DesktopError } from '../../../../core-host.js'

export function desktopImEventKey({ scope, eventId }: { scope: ImConversationScope; eventId: string }): string {
  return imAdmissionKeys({ ...scope, eventId }, value =>
    createHash('sha256').update(JSON.stringify(['desktop-im', 'message.received', value])).digest('hex'),
  ).eventHash
}

export interface DesktopImEnvelope {
  event: ImReceivedMessage
  replyContext?: string
  attachments?: string[]
  sourceAttentionKind?: string
  pendingAskResume?: boolean
}

export type DesktopImFile = { name: string; ext: string; mime: string; voice: boolean; transcript?: string; quoted?: boolean; sourceIndex?: number; bytes: Uint8Array }

export function createDesktopImInbox(host: IpcHost, encryption: Pick<typeof safeStorage, 'isAsyncEncryptionAvailable' | 'encryptStringAsync'>,
  dataDirectory?: string, model?: Pick<ReturnType<typeof createDesktopAgentModelService>, 'resolveRunModel'>) {
  return async (connection: ImConnectionIdentity, connectionId: string, event: ImReceivedMessage, replyContext?: string,
    media?: { files: DesktopImFile[]; sourceMessageId?: string; recordOnly?: boolean; ownerPlatformUserId?: string;
      sourceAttentionKind?: string; formatText?(ids: readonly string[]): string; authorize(): Promise<boolean>; onAccepted?(ids: readonly string[]): Promise<void>
      onCredentialStatus?(status: 'not_started' | 'awaiting' | 'saved' | 'cancelled' | 'unconfirmed'): Promise<void> }): Promise<boolean> => {
    const receipt = await receiveMessage(connection, event, {
      async recordInbound(event) {
        const eventKey = desktopImEventKey(event)
        if (event.scope.chatType === 'c2c') {
          const text = event.text.trim()
          const start = text === '输入凭据'
          const secret = await host.request<{ pending: boolean; awaiting?: number; replayed?: number; field?: string | null;
            sessionId: number; runId: string; promptId: number }>('im.inbox.prompt', {
            action: 'has-private-secret', platform: event.scope.platform, connectionId, eventKey,
          })
          if (secret?.pending) {
            if (secret.replayed) return { status: 'duplicate' }
            if (!model || !secret.field || !text || text.length > 4096 || media?.files.length ||
                media?.recordOnly || media && !await media.authorize()) return { status: 'ignored' }
            if (!secret.awaiting) {
              if (!start) {
                await media?.onCredentialStatus?.('not_started')
                return { status: 'ignored' }
              }
              const armed = await host.request<boolean>('im.inbox.prompt', {
                action: 'start-private-secret', platform: event.scope.platform, connectionId, eventKey,
              })
              if (armed) await media?.onCredentialStatus?.('awaiting')
              return { status: armed ? 'recorded' : 'ignored' }
            }
            if (start) return { status: 'ignored' }
            const cancel = text === '取消' || text.toLowerCase() === 'cancel'
            const { sessionId: id, runId, promptId } = secret
            try {
              const modelId = await host.request<string | null>('agent.sessions.runModel', { id, runId })
              const config = await model.resolveRunModel(modelId ?? undefined)
              if (media && !await media.authorize()) return { status: 'ignored' }
              await host.request('agent.sessions.respond', {
                id, runId, promptId, eventId: `im-secret:${eventKey.slice(0, 54)}`,
                secrets: cancel ? null : { [secret.field]: text }, model: config,
              })
            } catch {
              await media?.onCredentialStatus?.('unconfirmed')
              return { status: 'ignored' }
            }
            await media?.onCredentialStatus?.(cancel ? 'cancelled' : 'saved')
            return { status: 'recorded' }
          }
          if (start) return { status: 'ignored' }
        }
        if (model && event.scope.chatType === 'c2c' && !media?.recordOnly && !media?.files.length && event.text.trim() && !parseImControlCommand(event.text.trim())) {
          if (media && !await media.authorize()) return { status: 'ignored' }
          const answer = await consumeDesktopImText(host, model, event, connectionId, eventKey, media?.authorize ?? (async () => true))
          if (answer) return { status: answer.status === 'replay' ? 'duplicate' : 'recorded' }
        }
        if (!media?.recordOnly && !await encryption.isAsyncEncryptionAvailable())
          throw new DesktopError('credential_store', '无法加密本机 IM 收件')
        const attachments = media?.files.map(({ bytes, ...file }) => ({
          ...file, attachId: randomUUID().replaceAll('-', ''), size: bytes.byteLength,
        }))
        const normalizedText = !event.text.trim() && !event.quotedText && media?.files.length
          && media.files.every(file => !file.transcript?.trim() && !/^(?:image\/|text\/)/u.test(file.mime))
          ? event.scope.platform === 'qq'
            ? '[QQ 附件]'
            : media.files.every(file => file.voice)
              ? '[语音消息，未能转为文字]'
              : '[附件]'
          : event.text
        const positionedText = normalizedText === event.text
          ? media?.formatText?.(attachments?.map(file => file.attachId) ?? []) ?? normalizedText
          : normalizedText
        const sealedEvent = media?.recordOnly ? null : await encryption.encryptStringAsync(JSON.stringify({
          event: { ...event, text: positionedText }, replyContext, attachments: attachments?.map(file => file.attachId),
          ...(media?.sourceAttentionKind ? { sourceAttentionKind: media.sourceAttentionKind } : {}),
        } satisfies DesktopImEnvelope))
        const written: string[] = []
        let retain = false
        let committed = false
        try {
          if (media && attachments?.length) {
            if (!dataDirectory) throw new DesktopError('storage_error', 'IM 附件存储目录不可用')
            for (const [index, attachment] of attachments.entries())
              written.push(await writeDesktopAgentAttachment(dataDirectory, attachment.attachId, media.files[index]!.bytes, IM_MEDIA_MAX_FILE_BYTES))
          }
          if (media && !await media.authorize()) return { status: 'ignored' }
          retain = true
          const scope = { platform: event.scope.platform, connectionId, eventKey }
          const files = attachments ? { attachments } : {}
          const accepted = sealedEvent
            ? await host.request<boolean>('im.inbox.admit', { ...scope, sealedEvent: sealedEvent.toString('base64'), ...files, ...(media?.sourceMessageId ? { sourceMessageId: media.sourceMessageId } : {}) })
            : await host.request<boolean>('im.inbox.recordGroup', { ...scope, text: positionedText, platformUserId: event.scope.platformUserId, platformUserName: event.platformUserName,
              quotedText: event.quotedText ?? undefined, platformBotUserId: event.platformBotUserId, otherBotNames: event.otherBotNames,
              platformSentMs: event.platformSentMs, eventReceivedMs: event.eventReceivedMs,
              ownerPlatformUserId: media?.ownerPlatformUserId, ...files })
          committed = accepted === true
          retain = accepted
          if (accepted && attachments) await media?.onAccepted?.(attachments.map(file => file.attachId))
          return { status: accepted ? (sealedEvent ? 'queued' : 'recorded') : 'duplicate' }
        } catch (error) {
          if (!committed && error instanceof DesktopError && (error.code === 'invalid_request' || error.code === 'busy')) retain = false
          throw error
        } finally {
          if (!retain) await rollbackImMedia(written, path => rm(path, { force: true }))
        }
      },
    })
    return receipt.status === 'queued' || receipt.status === 'recorded'
  }
}
