import { acceptsPreferenceTextFilename, decodePreferenceTextUpload, MAX_PREFERENCE_TEXT_UPLOAD_BYTES } from '@gugu/core/preferences/text-upload'
import { CoreError, createPreferenceService, parsePreferenceRequest as requestBody } from '@gugu/core'
import type { WebHostPreferenceSync } from './sync.js'
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify'
import type { PreferenceTextFiles, PreferenceTextKind } from './persistence/personality-files.js'
import { registerUserSmtpSettingsRoutes, type UserSmtpSettingsStore, type UserSmtpTestInput } from './smtp.js'
import { sendUserSmtpTestEmail } from '../../adapters/email/smtp-email.js'
import { registerUserSmtpPreviewRoute } from './smtp-preview.js'

export interface PreferencesStore {
  /** Reads the owner-scoped JSON document; null means no preference row exists yet. */
  read(ownerId: string): Promise<unknown>
  /** Replaces the merged owner-scoped JSON document as one durable operation. */
  write(ownerId: string, data: Record<string, unknown>): Promise<void>
  textFiles?: PreferenceTextFiles
  personalityPreferenceAvailable?: boolean
  invalidatePersonalitySnapshots?(ownerId: string): Promise<void>
  bumpPreferencesContextRevision?(ownerId: string): Promise<unknown>
  sync?: WebHostPreferenceSync
  smtp?: UserSmtpSettingsStore
}

export interface PreferencesRouteOptions {
  requireUser: preHandlerHookHandler
  ownerIdFromRequest(request: FastifyRequest): string
  userEmailFromRequest(request: FastifyRequest): string
  isDesktopSession?(request: FastifyRequest): boolean
  smtpTestEmail?(input: UserSmtpTestInput): Promise<void>
  store: PreferencesStore
  textFiles?: PreferenceTextFiles
  personalityPreferenceAvailable?: boolean
  invalidatePersonalitySnapshots?(ownerId: string): Promise<void>
  bumpPreferencesContextRevision?(ownerId: string): Promise<unknown>
  smtpStore?: UserSmtpSettingsStore
  emailChangeAvailable?: boolean
}

async function uploadedText(request: FastifyRequest, kind: PreferenceTextKind): Promise<string> {
  const part = await request.file()
  if (!part) throw new CoreError('invalid_request', '缺少上传文件')
  if (!acceptsPreferenceTextFilename(kind, part.filename || '')) throw Object.assign(new Error(kind === 'reply-style'
    ? '回复风格文件必须是 Markdown 或 TXT 文件' : '人格文件必须是 Markdown（.md）文件'), { statusCode: 415 })
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of part.file) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    length += buffer.length
    if (length <= MAX_PREFERENCE_TEXT_UPLOAD_BYTES) chunks.push(buffer)
  }
  if (part.file.truncated || length > MAX_PREFERENCE_TEXT_UPLOAD_BYTES) throw Object.assign(new Error('偏好文件过大'), { statusCode: 413 })
  let content: string
  try {
    content = decodePreferenceTextUpload(Buffer.concat(chunks))
  } catch {
    throw Object.assign(new Error('偏好文件必须使用 UTF-8 编码'), { statusCode: 400 })
  }
  return content
}

export function registerPreferencesRoutes(app: FastifyInstance, options: PreferencesRouteOptions): void {
  registerUserSmtpPreviewRoute(app, options.requireUser)
  const personalityAvailable = options.personalityPreferenceAvailable
    ?? options.store.personalityPreferenceAvailable
    ?? false
  const service = createPreferenceService(options)
  const sync = options.store.sync
  const write = <T>(owner: string, run: (preferences: typeof service) => Promise<T>) => sync
    ? sync.write(owner, options.store, store => run(createPreferenceService({ ...options, store })))
    : run(service)
  app.get('/api/v1/preferences', { preHandler: options.requireUser }, async (request, reply) => {
    const owner = options.ownerIdFromRequest(request)
    if ((request.query as { sync?: string }).sync === '1') {
      if (!sync) return reply.code(404).send({ detail: '通用设置同步未启用' })
      return sync.read(owner)
    }
    const data = await service.get(owner)
    return sync ? { ...data, timezone: await sync.timezone(owner) } : data
  })
  app.patch('/api/v1/preferences', { preHandler: options.requireUser }, async (request, reply) => {
    const owner = options.ownerIdFromRequest(request)
    const query = request.query as { sync?: string; initialize?: string }
    if (query.sync === '1') {
      if (!sync) return reply.code(404).send({ detail: '通用设置同步未启用' })
      if (query.initialize === '1' && !options.isDesktopSession?.(request))
        return reply.code(403).send({ detail: '初次同步需要桌面设备会话' })
      return sync.patch(owner, options.store, request.body, query.initialize === '1')
    }
    return write(owner, preferences => preferences.patch(owner, request.body))
  })

  app.patch('/api/v1/preferences/reply-style', { preHandler: options.requireUser }, async (request) => {
    const body = requestBody(request.body)
    if (!Object.hasOwn(body, 'content')) throw new CoreError('invalid_request', 'content 无效')
    const owner = options.ownerIdFromRequest(request)
    return write(owner, preferences => preferences.updateText(owner, 'reply-style', body.content))
  })

  for (const kind of ['personality', 'group-personality', 'reply-style'] as const) {
    app.post(`/api/v1/preferences/${kind === 'group-personality' ? 'group-personality' : kind}/upload`,
      { preHandler: options.requireUser }, async (request) => {
        if (kind !== 'reply-style' && !personalityAvailable)
          throw Object.assign(new Error('用户人格偏好当前未开放'), { statusCode: 403 })
        const content = await uploadedText(request, kind)
        const owner = options.ownerIdFromRequest(request)
        return write(owner, preferences => preferences.updateText(owner, kind, content))
      })
  }

  const smtpStore = options.smtpStore ?? options.store.smtp
  if (smtpStore) {
    registerUserSmtpSettingsRoutes(app, {
      requireUser: options.requireUser,
      ownerIdFromRequest: options.ownerIdFromRequest,
      userEmailFromRequest: options.userEmailFromRequest,
      store: smtpStore,
      sendTestEmail: options.smtpTestEmail ?? sendUserSmtpTestEmail,
    })
  }
}
