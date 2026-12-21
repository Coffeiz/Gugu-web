import type { ChatMessage } from '../chatTypes'
import type { InjectionKey } from 'vue'
import type { ChatCommandOption } from '../composer/chatCommands'

export interface ChatModelCatalog {
  selectionKey: string | (() => string | null)
  supportsServerDefault?: boolean
  modelSource?: (id: string) => 'cloud' | 'server' | 'custom'
  select(sessionId: number, id: string | null): Promise<void>
  read(sessionId: number): Promise<string | null>
  snapshot?(sessionId: number | null | undefined): {
    defaultId: string | null
    items: Array<{ id: string; model: string; provider?: string; free?: boolean; reasoningEfforts?: string[] }>
  } | undefined
  list: (waitForRefresh?: boolean) => Promise<{
    defaultId?: string | null
    items: Array<{ id: string; model: string; provider?: string; free?: boolean; reasoningEfforts?: string[] }>
    refreshing?: true
  }>
}

export const chatModelCatalogKey: InjectionKey<ChatModelCatalog> = Symbol('chatModelCatalog')

export const chatToolDetailsKey: InjectionKey<(
  sessionId: number, source: { kind: 'timeline'; messageId: number; index: number }
) => Promise<{ toolInput?: unknown; toolResult?: unknown }>> = Symbol('chatToolDetails')

export const chatSubagentSnapshotKey: InjectionKey<{
  read(sessionId: number, runId: string, childId: string): Promise<unknown>
  subscribe(listener: (sessionId?: number) => void): () => void
}> = Symbol('chatSubagentSnapshot')

export const chatCommandCatalogKey: InjectionKey<() => Promise<ChatCommandOption[]>> = Symbol('chatCommandCatalog')

export const chatBillingUrlKey: InjectionKey<() => string | undefined> = Symbol('chatBillingUrl')

export const chatAttachmentImageKey: InjectionKey<(id: string) => Promise<Blob>> = Symbol('chatAttachmentImage')
export const chatCitationSiteKey: InjectionKey<(url: string) => Promise<{ name: string | null }>> = Symbol('chatCitationSite')

export type ChatCalendarEvent = {
  id: number; title: string; date: string; time?: string | null; endTime?: string | null
}
export const chatCalendarEventsKey: InjectionKey<() => Promise<ChatCalendarEvent[]>> = Symbol('chatCalendarEvents')

export const chatRetryKey: InjectionKey<{
  available(message: ChatMessage): boolean
  retry(message: ChatMessage): Promise<void>
}> = Symbol('chatRetry')

export function isUnconfirmedOutcome(outcome: ChatMessage['runOutcome']) {
  return outcome?.status === 'unknown' || outcome?.errorCode === 'interaction_resume_timeout'
    || outcome?.errorCode === 'tool_result_unknown'
}

// 先定位最后一次发送，再检查结果，避免新消息成功后回退到旧失败记录。
export function latestRetryCandidate(messages: readonly ChatMessage[]) {
  const message = messages.findLast(item => item.role === 'user')
  if (!message || message.runOutcome?.status !== 'failed' || message.platformUserId) return
  if (isUnconfirmedOutcome(message.runOutcome) || /unknown|insufficient/.test(message.runOutcome.errorCode ?? '')) return
  if (message.quotedText || message.text.startsWith('/')) return
  if (message.files?.length && (message.dbId == null || message.files.some(file => !file.attach_id || file.unavailable || file.quoted))) return
  if (message.text.trim() || message.files?.length || message.references?.length) return message
}
