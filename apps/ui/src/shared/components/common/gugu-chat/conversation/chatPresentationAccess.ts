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
    items: Array<{ id: string; model: string; free?: boolean }>
  } | undefined
  list: (waitForRefresh?: boolean) => Promise<{
    defaultId?: string | null
    items: Array<{ id: string; model: string; free?: boolean }>
    refreshing?: true
  }>
}

export const chatModelCatalogKey: InjectionKey<ChatModelCatalog> = Symbol('chatModelCatalog')

export const chatToolDetailsKey: InjectionKey<(
  sessionId: number, source: { kind: 'timeline'; messageId: number; index: number }
) => Promise<{ toolInput?: unknown; toolResult?: unknown }>> = Symbol('chatToolDetails')

export const chatHideSuccessfulShellResultKey: InjectionKey<boolean> = Symbol('chatHideSuccessfulShellResult')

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
