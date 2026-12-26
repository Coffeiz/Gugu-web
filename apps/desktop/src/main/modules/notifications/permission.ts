import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

export type SystemNotificationPermission = 'granted' | 'denied' | 'default' | 'unsupported'

interface NativeNotificationPermission {
  getNotificationAuthorizationStatus?: () => Promise<unknown>
  requestNotificationAuthorization?: () => Promise<unknown>
}

function normalize(value: unknown): SystemNotificationPermission {
  return value === 'granted' || value === 'denied' || value === 'default' || value === 'unsupported'
    ? value : 'default'
}

let loadedNative: NativeNotificationPermission | undefined

function loadNative(preload: string): NativeNotificationPermission {
  if (loadedNative !== undefined) return loadedNative
  let value: NativeNotificationPermission = {}
  if (process.platform === 'darwin') {
    try {
      value = createRequire(import.meta.url)(join(dirname(preload), '..', 'native', 'notification-permission.node'))
    } catch {
      console.warn('无法加载系统通知权限模块，将依赖系统通知首次发送时申请权限')
    }
  }
  loadedNative = value
  return value
}

export function createNotificationPermission(preload: string) {
  const native = loadNative(preload)
  return {
    async status(): Promise<SystemNotificationPermission> {
      if (process.platform !== 'darwin') return 'granted'
      if (!native.getNotificationAuthorizationStatus) return 'unsupported'
      try { return normalize(await native.getNotificationAuthorizationStatus()) } catch { return 'default' }
    },
    async request(): Promise<SystemNotificationPermission> {
      if (process.platform !== 'darwin') return 'granted'
      if (!native.requestNotificationAuthorization) return 'unsupported'
      try { return normalize(await native.requestNotificationAuthorization()) } catch { return 'default' }
    },
  }
}
