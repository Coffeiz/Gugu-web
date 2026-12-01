import type { InjectionKey } from 'vue'
import type { calendarSyncApi, eventsApi } from '@/api/calendar'

export interface CalendarSyncAccess {
  importIcs: typeof eventsApi.importIcs
  refreshOnFocus?: boolean
  onChanged?(listener: () => void): (() => void) | undefined
  subscribeFeed?(label: string, url: string): Promise<{ id: string }>
  authorizeEventKit?(): Promise<{ id: string }>
  api: Omit<typeof calendarSyncApi, 'authorize' | 'subscribeFeed'> & { authorize(): Promise<{ authorizationUrl?: string }> }
  openAuthorization(url: string): void | Promise<void>
  consumeAuthorization(): { code: string | null; state: string } | undefined
}

export const calendarSyncAccessKey: InjectionKey<CalendarSyncAccess> = Symbol('calendarSyncAccess')
