import type { RemoteCreditBalances, DeviceListResult, RemoteAccountAction, RemoteAccountState, RemoteLoginInput, RemoteRegistrationInput, RemoteCapabilities } from '@gugu/auth/contracts'
import type { DesktopBridge as CoreDesktopBridge, DesktopNotification, DesktopReply } from '@gugu/core/desktop'

export type DesktopOnlineDevices = DeviceListResult

export interface DesktopAccountBridge {
  remoteCreditBalances(): Promise<DesktopReply<RemoteCreditBalances | null>>
  onlineDevices(page: number): Promise<DesktopReply<DesktopOnlineDevices>>
  onProjectsChanged?(callback: () => void): () => void
  onPreferencesChanged?(callback: () => void): () => void
  onRemoteNotificationsChanged?(callback: () => void): () => void
  remoteNotifications(command: { action: 'list'; cachedOnly?: boolean } | { action: 'count'; systemOnly?: boolean } | { action: 'read'; ids: number[]; scope: string } | { action: 'dismiss'; id?: number; scope: string }):
    Promise<DesktopReply<{ count: number } | { scope: string; notices: DesktopNotification[] } | null>>
  remoteAccount(action?: RemoteAccountAction): Promise<DesktopReply<RemoteAccountState>>
  remoteFeedback(input: { origin: string; accountId: string; category: string; content: string }): Promise<DesktopReply<null>>
  remoteCapabilities(input: { server?: string }): Promise<DesktopReply<RemoteCapabilities>>
  checkLocalNetworkPermission?(): Promise<DesktopReply<'granted' | 'denied' | 'unsupported'>>
  openLocalNetworkSettings?(): Promise<DesktopReply<null>>
  startAppBundleDrag?(): Promise<DesktopReply<null>>
  remoteRegistrationCode(input: { server?: string; email: string }): Promise<DesktopReply<null>>
  remoteLogin(input: RemoteLoginInput): Promise<DesktopReply<RemoteAccountState>>
  remoteRegister(input: RemoteRegistrationInput): Promise<DesktopReply<null>>
  remoteLogout(): Promise<DesktopReply<RemoteAccountState>>
}

export type DesktopBridge = CoreDesktopBridge & DesktopAccountBridge
