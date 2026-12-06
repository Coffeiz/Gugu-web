import type { LocalPreferencesAccess } from '@/services/localPreferencesAccess'
import { callDesktopBridge, desktopData, DesktopBridgeError, desktopRemoteAccount } from '../bridge/bridge'

import { createDesktopCapabilityAccess } from './capabilityAccess'

export const desktopPreferencesAccess: LocalPreferencesAccess = {
  applyBusinessArchive: id => callDesktopBridge(bridge => bridge.applyBusinessArchive(id)),
  async connectedWorkspace() {
    const account = await desktopRemoteAccount.status()
    return account.state === 'connected' ? { origin: account.origin, accountId: account.user.id, username: account.user.username } : null
  },
  syncLocalWorkspace: target => callDesktopBridge(bridge => bridge.syncLocalWorkspace(target)),
  preflightBusinessArchive: () => callDesktopBridge(bridge => bridge.preflightBusinessArchive()),
  exportBusinessArchive: options => callDesktopBridge(bridge => bridge.exportBusinessArchive(options)),
  dataInventory: () => callDesktopBridge(bridge => bridge.dataInventory()),
  capabilities: createDesktopCapabilityAccess,
  appearance: desktopData.appearance,
  updateAppearance: desktopData.updateAppearance,
  async isSaasConnected() {
    const account = await desktopRemoteAccount.status()
    return account.state === 'connected' && account.provider === 'managed'
  },
  agentUsage: desktopData.agentUsage,
  agentPreference: desktopData.agentPreference,
  clearAgentMemory: desktopData.clearAgentMemory,
  clearAgentAttachments: desktopData.clearAgentAttachments,
  isMemoryBusy: error => error instanceof DesktopBridgeError && error.code === 'busy',
}
