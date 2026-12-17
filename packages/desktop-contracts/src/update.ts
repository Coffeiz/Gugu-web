import type { DesktopUpdateCommand, DesktopUpdateStatus } from '@gugu/updater/contracts'
export type { DesktopUpdateCommand, DesktopUpdateStatus } from '@gugu/updater/contracts'
import type { DesktopReply } from '@gugu/core/desktop'

export const desktopUpdateChannels = {
  command: 'gugu:desktop-update:command',
  changed: 'gugu:desktop-update:changed',
} as const

export interface DesktopUpdateBridge {
  command(command: DesktopUpdateCommand): Promise<DesktopReply<DesktopUpdateStatus>>
  onStatusChanged(listener: (status: DesktopUpdateStatus) => void): () => void
}
