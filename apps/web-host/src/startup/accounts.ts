import bcrypt from 'bcryptjs'
import { createProfileUpdater } from '../modules/auth/account/profile-update.js'
import { createPostgresProfileUpdateStore } from '@gugu/users/postgres'
import { Pool } from 'pg'
import { createApp } from '../app.js'
import { type WebUiConfig } from '../config.js'
import { createUserRepository } from '../modules/auth/account/store.js'
import { notifyWebHostPreferences } from '../modules/preferences/sync.js'
import { createKyselyOnboardingStore } from '@gugu/core/onboarding'
import { createRedisRegistrationCodeStore } from '../modules/auth/registration/codes.js'
import { createPostgresRegistrationOperations } from '../modules/auth/registration/store.js'
import { createPostgresPasswordResetStore } from '../modules/auth/password-reset.js'
import { createPostgresEmailChangeStore } from '../modules/auth/email-change.js'
import { createAuthEmailSender } from '../adapters/email/smtp-email.js'
import { createRedisRegistrationCodeCommands, createRedisPasswordResetCommands, type RedisEventPublisher } from '../adapters/cache/redis-events.js'
import { createRedisRateLimiter } from '../modules/auth/rate-limit.js'

export function createAccountRoutes(
  config: WebUiConfig, pool: Pool, publisher: RedisEventPublisher,
  userRepository: ReturnType<typeof createUserRepository>, rateLimit: ReturnType<typeof createRedisRateLimiter>,
  onboarding: ReturnType<typeof createKyselyOnboardingStore>, syncPreferences: boolean,
): Pick<Parameters<typeof createApp>[0], 'registration' | 'registrationCode' | 'passwordReset' | 'emailChange' | 'profile'> {
  const registrationCodeStore = config.redisUrl
    ? createRedisRegistrationCodeStore(
      createRedisRegistrationCodeCommands(config.redisUrl),
      config.secretKey,
    )
    : undefined
  const passwordResetRedis = config.redisUrl
    ? createRedisPasswordResetCommands(config.redisUrl)
    : null
  const authEmailSender = createAuthEmailSender(config.smtp)
  const registrationOperations = createPostgresRegistrationOperations(pool, {
    // 关闭验证码时不会调用此端口；启用验证码但 Redis 不可用时保持 fail-closed。
    registrationCodes: registrationCodeStore ?? {
      async remainingTtlMs() { throw new Error('Registration code store is unavailable') },
      async consume() { return false },
      async restore() { throw new Error('Registration code store is unavailable') },
    },
    onCodeRestoreFailure() {
      console.error('gugu-webui registration code recovery failed')
    },
  })
  return {
    registration: {
      secret: config.secretKey,
      verificationRequired: config.publicSiteConfig.registrationVerificationEnabled,
      rateLimit,
      userExists: registrationOperations.userExists,
      async verifyRegistrationCode(email, code) {
        if (!registrationCodeStore) throw new Error('Registration code store is unavailable')
        return registrationCodeStore.verify(email, code)
      },
      registerUser: registrationOperations.registerUser,
      async initializeGuide(user) {
        await onboarding.updateGuide(user.id, { enabled: true })
      },
      tokenExpiresMinutes: config.accessTokenExpiresMinutes,
    },
    registrationCode: {
      registrationVerificationEnabled: config.publicSiteConfig.registrationVerificationEnabled,
      systemEmailAvailable: config.publicSiteConfig.passwordResetEnabled,
      rateLimit,
      async emailIsOccupied(email) {
        const result = await pool.query<{ present: boolean }>(
          `SELECT EXISTS (SELECT 1 FROM users WHERE lower(email) = lower($1)) AS present`,
          [email],
        )
        return result.rows[0]?.present ?? false
      },
      codeStore: registrationCodeStore,
      ...(authEmailSender ? { sendRegistrationVerification: async (email: string, code: string) =>
        authEmailSender.sendRegistrationVerification({ to: email, code }) } : {}),
    },
    passwordReset: {
      store: createPostgresPasswordResetStore(pool),
      redis: passwordResetRedis,
      rateLimit,
      systemEmailAvailable: config.publicSiteConfig.passwordResetEnabled,
      publicAppUrl: config.publicAppUrl,
      sendResetEmail: authEmailSender?.sendResetEmail ?? (async () => false),
      async publishAuthStateChanged(userId) {
        await publisher.publishAuthStateChanged(userId)
      },
    },
    emailChange: {
      store: createPostgresEmailChangeStore(pool),
      rateLimit,
      systemEmailAvailable: config.publicSiteConfig.passwordResetEnabled,
      publicAppUrl: config.publicAppUrl,
      mail: authEmailSender ? {
        sendVerification: ({ to, username, link }) =>
          authEmailSender.sendEmailChangeVerification({ to, username, link }),
        sendNotice: ({ to, username, kind }) =>
          authEmailSender.sendEmailChangeNotice({ to, username, kind }),
      } : null,
      async publishAuthStateChanged(userId) {
        await publisher.publishAuthStateChanged(userId)
      },
    },
    profile: {
      updateProfile: createProfileUpdater({
        ...createPostgresProfileUpdateStore(pool),
        verifyPassword: (password, hash) => bcrypt.compare(password, hash),
        hashPassword: (password) => bcrypt.hash(password, 12),
      }),
      secret: config.secretKey,
      tokenExpiresMinutes: config.accessTokenExpiresMinutes,
      lookupUser: userRepository.lookupUser,
      async bumpContextRevision(userId, resource) {
        await publisher.bumpContextRevision(userId, resource)
        if (syncPreferences) await Promise.allSettled([
          notifyWebHostPreferences(pool, userId),
          publisher.publishResourceChanged({ ownerId: userId, resource: 'preferences', operation: 'refresh' }),
        ])
      },
      async publishAuthStateChanged(userId) {
        await publisher.publishAuthStateChanged(userId)
      },
    },
  }
}
