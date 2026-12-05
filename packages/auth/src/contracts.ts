import { z } from 'zod'

export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(6),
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

export const remoteLoginInputSchema = remoteLoginBodySchema.extend({
  provider: z.enum(['self-hosted', 'official-saas']),
  server: z.string().trim().min(1).max(2048),
  username: z.string().trim().min(1).max(256),
  password: z.string().min(1).max(4096),
})

export const remoteSessionSchema = z.object({
  projectSync: z.literal(true).optional(),
  workspaceSync: z.literal(true).optional(),
  taskNoticeSync: z.literal(true).optional(),
  preferenceSync: z.literal(true).optional(),
  memorySync: z.literal(true).optional(),
  provider: z.enum(['self-hosted', 'official-saas']),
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
export type ProjectSyncAction = { origin: string; accountId: string; action: 'enable-auto' | 'enable-workspace' | 'enable-all' }
export type MemorySyncAction = { origin: string; accountId: string; action: 'set-memory-sync'; enabled: boolean }
export type RemoteAccountAction = ProjectSyncAction | MemorySyncAction | { origin: string; accountId: string; action: 'refresh-profile' }
  | { origin: string; accountId: string; action: 'save-profile'; displayName: string | null }

export type RemoteAccountState =
  | { state: 'signed-out' }
  | { state: 'connected'; origin: string; user: RemoteUser; enterpriseProjects?: true; enterpriseWorkspace?: true; enterpriseTaskNotices?: true; provider?: 'official-saas'; projects?: readonly { id: string; name: string; summary: string | null }[]; projectsUnavailable?: boolean; projectSync?: ProjectSyncStatus; taskNoticesEnabled?: boolean; memorySyncEnabled?: boolean }
  | { state: 'offline' | 'expired'; origin: string }
