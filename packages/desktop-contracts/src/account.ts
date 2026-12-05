import type { RemoteAccountAction, RemoteAccountState, RemoteLoginInput } from '@gugu/auth/contracts'
import type { DesktopBridge as CoreDesktopBridge, DesktopNotification, DesktopReply } from '@gugu/core/desktop'

export interface DesktopDeviceInfo {
  deviceId: string
  platform: string
}

export interface DesktopAccountBridge {
  deviceInfo(): Promise<DesktopReply<DesktopDeviceInfo>>
  onProjectsChanged?(callback: () => void): () => void
  onPreferencesChanged?(callback: () => void): () => void
  onRemoteNotificationsChanged?(callback: () => void): () => void
  remoteNotifications(command: { action: 'list'; cachedOnly?: boolean } | { action: 'count'; systemOnly?: boolean } | { action: 'read'; ids: number[]; scope: string } | { action: 'dismiss'; id?: number; scope: string }):
    Promise<DesktopReply<{ count: number } | { scope: string; notices: DesktopNotification[] } | null>>
  remoteAccount(action?: RemoteAccountAction): Promise<DesktopReply<RemoteAccountState>>
  remoteFeedback(input: { origin: string; accountId: string; category: string; content: string }): Promise<DesktopReply<null>>
  remoteLogin(input: RemoteLoginInput): Promise<DesktopReply<RemoteAccountState>>
  remoteLogout(): Promise<DesktopReply<RemoteAccountState>>
}

export type DesktopBridge = CoreDesktopBridge & DesktopAccountBridge
