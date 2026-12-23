import { z } from 'zod'

export const newPasswordSchema = z.string().min(8).max(128)

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: newPasswordSchema,
}).strict()

export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>

export const remoteLoginBodySchema = z.object({
  username: z.string(),
  password: z.string(),
})

/** 设备标识用于标记会话，认证仍由服务端验证凭据。 */
export const deviceIdSchema = z.uuid()
export const onlineDevicePlatformSchema = z.enum(['darwin', 'win32', 'linux'])
export const onlineDevicesSchema = z.object({
  page: z.number().int().min(1),
  page_size: z.number().int().min(1).max(50),
  total: z.number().int().nonnegative(),
  items: z.array(z.object({
    client: z.enum(['desktop', 'web']),
    device_id: deviceIdSchema.nullable(),
    platform: onlineDevicePlatformSchema.nullish(),
    last_seen_at: z.iso.datetime({ offset: true }),
    current: z.boolean(),
  })).max(50),
})
export type OnlineDevices = z.infer<typeof onlineDevicesSchema>
export type DeviceListResult = OnlineDevices | {
  localDevice: Pick<OnlineDevices['items'][number], 'device_id' | 'platform'>
}

export const remoteCreditBalancesSchema = z.object({
  membership: z.object({ plan: z.enum(['free', 'plus', 'pro', 'max']) }).optional(),
  balance: z.object({ balance: z.number().nonnegative() }),
  monthly: z.object({
    monthlyCredits: z.number().int().nonnegative(),
    used: z.number().nonnegative(),
    remaining: z.number().nonnegative(),
  }),
}).transform(({ balance, monthly, membership }) => ({
  ...(membership && { plan: membership.plan }),
  paid: balance.balance,
  monthlyFree: monthly.monthlyCredits,
  freeRemaining: monthly.remaining,
}))
export type RemoteCreditBalances = z.output<typeof remoteCreditBalancesSchema>

export const saasLoginBodySchema = remoteLoginBodySchema.extend({
  device_id: deviceIdSchema.optional(),
})

export const remoteUserSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  displayName: z.string().nullable(),
  email: z.string(),
  isActive: z.boolean(),
  avatarUrl: z.string().nullable(),
  createdAt: z.string(),
  imChannels: z.array(z.string()),
  timezone: z.string().nullable(),
  emailSubscribed: z.boolean(),
})

const bearerSchema = z.string().max(8192).regex(/^[A-Za-z0-9._~+/=-]+$/)

export const remoteLoginResponseSchema = z.object({
  access_token: bearerSchema.nullable(),
  token_type: z.literal('bearer'),
  user: remoteUserSchema,
})

export const remoteServerTargetSchema = z.object({
  server: z.string().trim().min(1).max(2048).optional(),
})

export const remoteCapabilitiesSchema = z.object({
  version: z.literal(1),
  profile: z.enum(['self-hosted', 'managed']),
  registration: z.enum(['closed', 'password', 'email-code']),
  sync: z.object({
    projects: z.literal(true).optional(),
    workspace: z.literal(true).optional(),
    contacts: z.literal(true).optional(),
    taskNotices: z.literal(true).optional(),
    preferences: z.literal(true).optional(),
    memory: z.literal(true).optional(),
  }),
})
export type RemoteCapabilities = z.infer<typeof remoteCapabilitiesSchema>

export const remoteLoginInputSchema = remoteLoginBodySchema.extend({
  rememberPassword: z.boolean().optional(),
  server: remoteServerTargetSchema.shape.server,
  username: z.string().trim().min(1).max(256),
  password: z.string().min(1).max(4096),
}).strict()

export const remoteRegistrationInputSchema = z.object({
  server: remoteServerTargetSchema.shape.server,
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,32}$/u),
  email: z.string().trim().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/u),
  password: z.string().min(8).max(128),
  verificationCode: z.string().regex(/^\d{6}$/u).optional(),
}).strict()

export const remoteRegistrationCodeInputSchema = remoteServerTargetSchema.extend({
  email: remoteRegistrationInputSchema.shape.email,
}).strict()

export type RemoteRegistrationInput = z.infer<typeof remoteRegistrationInputSchema>

export const remoteSessionSchema = z.object({
  projectSync: z.literal(true).optional(),
  contactSync: z.literal(true).optional(),
  workspaceSync: z.literal(true).optional(),
  taskNoticeSync: z.literal(true).optional(),
  preferenceSync: z.literal(true).optional(),
  memorySync: z.literal(true).optional(),
  provider: z.enum(['self-hosted', 'managed']),
  origin: z.string(),
  accountId: remoteUserSchema.shape.id,
  token: bearerSchema,
})

export type RemoteLoginInput = z.infer<typeof remoteLoginInputSchema>
export type RemoteLoginResponse = Omit<z.infer<typeof remoteLoginResponseSchema>, 'user'> & {
  user: RemoteUser
}
export type RemoteUser = Omit<z.infer<typeof remoteUserSchema>, 'imChannels'> & { imChannels: readonly string[] }
export type RemoteSession = z.infer<typeof remoteSessionSchema>
export type ProjectSyncStatus = {
  membershipRequired?: boolean
  bound: boolean
  blocked?: boolean
  initialized?: boolean
  automatic?: boolean
  conflicts?: { id: number; name: string; deleted: boolean }[]
  unavailable?: boolean
  rejected?: { id: number; name: string }[]
  rejectedCount?: number
  canvasEnabled?: boolean
  workspace?: Pick<ProjectSyncStatus, 'bound' | 'initialized' | 'unavailable' | 'rejectedCount' | 'canvasEnabled'>
}
export type ProjectSyncAction = { origin: string; accountId: string; action: 'enable-auto' | 'enable-workspace' | 'enable-all' | 'disable-all' }
export type MemorySyncAction = { origin: string; accountId: string; action: 'set-memory-sync'; enabled: boolean }
export const remoteAccountDeleteSchema = z.strictObject({
  action: z.literal('delete-account'), origin: z.string().min(1).max(2048),
  accountId: z.uuid(), password: z.string().min(1).max(128),
})
export type RemoteAccountDelete = z.infer<typeof remoteAccountDeleteSchema>

export const remotePasswordChangeSchema = changePasswordBodySchema.extend({
  action: z.literal('change-password'), origin: z.string().min(1).max(2048), accountId: z.uuid(),
}).strict()
export type RemotePasswordChange = z.infer<typeof remotePasswordChangeSchema>

export type RemoteAccountAction = { action: 'remembered-login'; server?: string } | { action: 'cached-profile' | 'cached-sync-status' } | RemoteAccountDelete | RemotePasswordChange | ProjectSyncAction | MemorySyncAction | { origin: string; accountId: string; action: 'refresh-profile' }
  | { origin: string; accountId: string; action: 'save-profile'; displayName?: string | null; emailSubscribed?: boolean }

export type RemoteAccountState = (
  | { state: 'signed-out'; lastCustomServer?: string; rememberedUsername?: string; rememberedPassword?: string }
  | { state: 'connected'; origin: string; user: RemoteUser; enterpriseProjects?: true; enterpriseWorkspace?: true; workspaceSeedAvailable?: true; enterpriseTaskNotices?: true; provider?: 'managed'; projects?: readonly { id: string; name: string; summary: string | null }[]; projectsUnavailable?: boolean; projectSync?: ProjectSyncStatus; taskNoticesEnabled?: boolean; memorySyncEnabled?: boolean }
  | { state: 'offline' | 'expired'; origin: string }
) & { workspaceChanged?: true }
