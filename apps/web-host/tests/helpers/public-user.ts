import type { PublicUserRecord } from '../../src/modules/auth/session/token.js'

const defaults: Omit<PublicUserRecord, 'id'> = {
  username: 'synthetic', displayName: null, email: '', avatarUrl: null,
  createdAt: null, timezone: null, emailSubscribed: false, imChannels: [],
  isActive: true, securityVersion: 1,
}

export function publicUser(id: string): PublicUserRecord {
  return { ...defaults, id }
}
