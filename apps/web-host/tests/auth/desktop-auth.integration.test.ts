import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { Pool } from 'pg'
import { createRemoteAuthClient } from '@gugu/auth/client'
import { revokeUserSessions } from '@gugu/auth/postgres'
import { migratePostgres } from '@gugu/database/postgres'
import { installEnterpriseProjectSync } from '@gugu/sync/postgres'
import { createRedisRegistrationCodeCommands } from '../../src/adapters/cache/redis-events.js'
import { createApp } from '../../src/app.js'
import { createUserRepository } from '../../src/modules/auth/account/store.js'
import { createRedisRegistrationCodeStore } from '../../src/modules/auth/registration/codes.js'
import { createPostgresRegistrationOperations } from '../../src/modules/auth/registration/store.js'
import { enterpriseSessionIsRevoked } from '../../src/modules/sync/projects.js'
import { createPoolErrorTracker } from '../helpers/postgres-pool.js'

const databaseUrl = process.env.GUGU_DESKTOP_AUTH_TEST_DATABASE_URL
const redisUrl = process.env.GUGU_DESKTOP_AUTH_TEST_REDIS_URL

test('桌面发现 WebHost 后完成邮箱验证、注册、登录和单设备退出', {
  skip: (!databaseUrl || !redisUrl) && '需要独立的测试 PostgreSQL 数据库和 Redis 实例',
}, async () => {
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  const database = `gugu_desktop_auth_${randomUUID().replaceAll('-', '')}`
  const tracker = createPoolErrorTracker()
  tracker.track(admin)
  const isolatedUrl = new URL(databaseUrl!)
  isolatedUrl.pathname = `/${database}`
  const pool = new Pool({ connectionString: isolatedUrl.toString() })
  tracker.track(pool)
  const secret = randomUUID() + randomUUID()
  const codeStore = createRedisRegistrationCodeStore(createRedisRegistrationCodeCommands(redisUrl!), secret)
  const registration = createPostgresRegistrationOperations(pool, {
    registrationCodes: codeStore,
    onCodeRestoreFailure() {},
  })
  let mail: { email: string; code: string } | undefined
  const app = createApp({
    appName: 'Desktop auth integration',
    async isReady() { return true },
    userAuth: {
      secret, ...createUserRepository(pool), isSessionRevoked: enterpriseSessionIsRevoked(pool),
      revokeUserSessions: async owner => { await revokeUserSessions(pool, owner) },
      async publishAuthStateChanged() {},
    },
    registration: {
      secret, verificationRequired: true, async rateLimit() {},
      userExists: registration.userExists, verifyRegistrationCode: codeStore.verify,
      registerUser: registration.registerUser, async initializeGuide() {},
    },
    registrationCode: {
      registrationVerificationEnabled: true, systemEmailAvailable: true, codeStore,
      async rateLimit() {}, async emailIsOccupied() { return false },
      async sendRegistrationVerification(email, code) { mail = { email, code }; return true },
    },
    enterpriseProjectSync: { pool, storageRoot: tmpdir(), async publish() {} },
  })
  let failure: unknown
  try {
    await admin.query(`CREATE DATABASE "${database}"`)
    await migratePostgres(pool, 'apply')
    await installEnterpriseProjectSync(pool)
    const server = await app.listen({ host: '127.0.0.1', port: 0 })
    const client = createRemoteAuthClient()
    assert.deepEqual(await client.discover(server), {
      version: 1, profile: 'self-hosted', registration: 'email-code',
      sync: { projects: true, workspace: true, contacts: true, taskNotices: true },
    })
    const username = `desktop_${randomUUID().slice(0, 8)}`
    const email = `${username}@example.test`
    const password = 'Synthetic-verification-123!'
    const input = { server, username, email, password }
    await assert.rejects(client.register(input), { code: 'verification_failed' })
    await client.sendRegistrationCode(server, email)
    assert.equal(mail?.email, email)
    assert.ok(mail?.code)
    const wrongCode = mail.code === '000000' ? '000001' : '000000'
    await assert.rejects(client.register({ ...input, verificationCode: wrongCode }), { code: 'verification_failed' })
    await client.register({ ...input, verificationCode: mail.code })
    assert.equal(await codeStore.remainingTtlMs(email), 0)
    await assert.rejects(client.register({ ...input, verificationCode: mail.code }), { code: 'registration_conflict' })

    const first = await client.login({ server, username: email, password }, randomUUID())
    const second = await client.login({ server, username, password }, randomUUID())
    assert.equal(first.user.id, second.user.id)
    await client.logout(first.session)
    await assert.rejects(client.restore(first.session), { code: 'session_expired' })
    assert.equal((await client.restore(second.session)).id, second.user.id)
    await client.logout(second.session)
  } catch (error) {
    failure = error
  } finally {
    tracker.beginCleanup()
    try {
      await app.close()
      await pool.end()
      await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`)
    } catch (error) {
      tracker.recordCleanupFailure(error)
    }
    try { await admin.end() } catch (error) { tracker.recordCleanupFailure(error) }
    await tracker.finish(failure)
  }
})
