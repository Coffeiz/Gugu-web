import { login, logout } from '@gugu/auth'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { deviceIdSchema, type RemoteLoginResponse } from '@gugu/auth/contracts'
import { createCsrfToken, createUserToken, verifyUserToken, type PublicUserRecord } from './token.js'
import type { UserAuthOptions } from '../contracts.js'
import { RateLimitError } from '../rate-limit.js'
import { validateDto } from '../../../http/dto.js'
import { loginBodySchema } from '../../../http/dtos.js'
import { userResponse } from '../user-response.js'
import { registerProtectedDomain } from '../../../http/user.js'

export function registerLoginRoute(app: FastifyInstance, auth: UserAuthOptions): void {
  const authenticateCredentials = auth.authenticateCredentials
  const recordLogin = auth.recordLogin
  if (!authenticateCredentials || !recordLogin) return
  app.post('/api/v1/auth/login', async (request, reply) => {
    const result = validateDto(loginBodySchema, request.body)
    if (!result.ok) return reply.code(422).send({ detail: '登录请求字段无效' })
    const input = result.value
    try {
      await auth.rateLimit?.(request, {
        bucket: 'login',
        limit: 10,
        windowSeconds: 300,
        extra: input.username,
      })
    } catch (error) {
      if (!(error instanceof RateLimitError)) throw error
      return reply.code(error.statusCode).send({ detail: error.message })
    }

    const device = request.headers['x-auth-transport'] === 'bearer'
      ? deviceIdSchema.safeParse(request.headers['x-device-id'])
      : undefined
    if (device && !device.success)
      return reply.code(422).send({ detail: '设备标识必须通过 X-Device-ID 提交，格式为 UUID' })
    const expiresMinutes = auth.tokenExpiresMinutes ?? 10080
    const outcome = await login(input, {
      authenticateCredentials,
      recordLogin,
      issueCredential: user => createUserToken(user.id, user.securityVersion || 1, auth.secret, Date.now(), expiresMinutes, device?.success ? device.data : undefined),
    })
    if (outcome.status === 'invalid_credentials') return reply.code(401).send({ detail: '用户名或密码错误' })
    if (outcome.status !== 'authenticated')
      return reply.code(403).send({ detail: '账号已停用，请联系管理员' })
    const { user, credential: token } = outcome
    const maxAge = expiresMinutes * 60
    const forwardedProtocol = request.headers['x-forwarded-proto']
    const secure = request.protocol === 'https'
      || (typeof forwardedProtocol === 'string'
        && forwardedProtocol.split(',', 1)[0]?.trim().toLowerCase() === 'https')
    const secureSuffix = secure ? '; Secure' : ''
    if (device?.success) return {
      access_token: token, token_type: 'bearer', user: userResponse(user),
    } satisfies RemoteLoginResponse
    const csrfToken = createCsrfToken()
    reply.header('set-cookie', [
      `gugu_user_access_token=${token}; Max-Age=${maxAge}; Path=/; HttpOnly${secureSuffix}; SameSite=Lax`,
      `gugu_user_csrf_token=${csrfToken}; Max-Age=${maxAge}; Path=/${secureSuffix}; SameSite=Lax`,
    ])
    return {
      access_token: request.headers['x-auth-transport'] === 'cookie' ? null : token,
      token_type: 'bearer',
      user: userResponse(user),
    } satisfies RemoteLoginResponse
  })
}

export function registerCurrentUserRoute(
  app: FastifyInstance,
  userFromRequest: (request: FastifyRequest) => PublicUserRecord,
): void {
  app.get('/api/v1/auth/me', (request) => userResponse(userFromRequest(request)))
  app.get('/api/v1/users/me', (request) => userResponse(userFromRequest(request)))
}

export interface LogoutUser {
  readonly id: string
  readonly deviceToken?: string
}

export interface LogoutRouteOptions {
  authenticate: (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => Promise<LogoutUser | null>
  /** Resolves only after the new security version has been committed. */
  revokeUserSessions: (userId: string) => Promise<void>
  /** The notifier owns diagnostic logging; notification failure is non-fatal. */
  publishAuthStateChanged: (userId: string) => Promise<unknown>
  removePush?: (userId: string, subscriptionId: unknown) => Promise<void>
  revokeSession?: (token: string) => Promise<void>
}

export function registerLogoutRoute(app: FastifyInstance, options: LogoutRouteOptions): void {
  app.post('/api/v1/auth/logout', async (request, reply) => {
    const user = await options.authenticate(request, reply)
    if (!user) return

    if (user.deviceToken) {
      if (!options.revokeSession)
        return reply.code(503).send({ detail: '设备会话撤销暂不可用' })
      await options.revokeSession(user.deviceToken)
      return reply.code(204).send()
    }
    await options.removePush?.(user.id, request.headers['x-gugu-push-subscription'])
    await logout(user.id, options)

    reply.header('set-cookie', [
      'gugu_user_access_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax',
      'gugu_user_csrf_token=; Max-Age=0; Path=/; SameSite=Lax',
    ])
    return { ok: true }
  })
}

export function registerSessionRoutes(app: FastifyInstance, auth: UserAuthOptions): void {
  registerLoginRoute(app, auth)
  registerProtectedDomain(app, auth, (routes, userFromRequest) => {
    registerCurrentUserRoute(routes, userFromRequest)
    const onlineDevices = auth.onlineDevices
    if (onlineDevices) {
      routes.post('/api/v1/auth/presence', async (request, reply) => {
        await onlineDevices(request, reply)
        return reply.code(204).send()
      })
      routes.get<{ Querystring: { page?: string } }>('/api/v1/auth/online-devices', async (request, reply) => {
        const raw = request.query.page ?? '1'
        const page = Number(raw)
        if (typeof raw !== 'string' || !/^\d+$/u.test(raw) || !Number.isSafeInteger(page) || page < 1 || page > 100_000)
          return reply.code(422).send({ detail: '页码无效' })
        reply.header('cache-control', 'no-store')
        return onlineDevices(request, reply, page)
      })
    }
  })
}

export function registerSessionLogout(app: FastifyInstance, auth: UserAuthOptions, removePush?: LogoutRouteOptions['removePush'], revokeSession?: LogoutRouteOptions['revokeSession']): void {
  if (auth.revokeUserSessions && auth.publishAuthStateChanged) {
    registerProtectedDomain(app, auth, (routes, userFromRequest) => {
      registerLogoutRoute(routes, {
        async authenticate(request) {
          const token = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1]
          const deviceToken = token && verifyUserToken(token, auth.secret).deviceId ? token : undefined
          return { id: userFromRequest(request).id, deviceToken }
        },
        revokeUserSessions: auth.revokeUserSessions!,
        removePush, revokeSession,
        publishAuthStateChanged: auth.publishAuthStateChanged!,
      })
    })
  }
}
