import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import test from 'node:test'
import { createApp } from '../../../../src/app.js'
import { createUserRepository } from '../../../../src/modules/auth/account/store.js'
import { createPostgresRegistrationOperations } from '../../../../src/modules/auth/registration/store.js'
import { createPostgresWorkspaceDirectoryOperations } from '../../../../src/modules/workspaces/directories.js'
import { createKyselyOnboardingStore } from '@gugu/core/onboarding'
import { createPostgresRuntime } from '@gugu/core/data'

import { migratePostgres } from '@gugu/database/postgres'
import { checkDatabaseReadiness } from '../../../../src/database.js'

const databaseUrl = process.env.GUGU_WEBUI_TEST_DATABASE_URL
const secret = 'synthetic-registration-vite-secret'

test('Vite→Node Host 注册用户并启用引导，不生成示例对象', {
  skip: !databaseUrl && 'set GUGU_WEBUI_TEST_DATABASE_URL to run isolated registration HTTP integration',
}, async () => {
  const schema = `gugu_register_vite_${randomUUID().replaceAll('-', '')}`
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 4 })
  const storageRoot = await mkdtemp(join(tmpdir(), 'gugu-register-vite-'))
  const userRepository = createUserRepository(pool)
  const runtime = await createPostgresRuntime({ url: databaseUrl!, schema })
  const onboarding = createKyselyOnboardingStore(runtime.db, 'postgres')
  const registration = createPostgresRegistrationOperations(pool, {
    registrationCodes: {
      async remainingTtlMs() { return 60_000 },
      async consume() { return false },
      async restore() {},
    },
    onCodeRestoreFailure() {},
  })
  const app = createApp({
    appName: 'Registration Vite integration',
    async isReady() {
      await checkDatabaseReadiness(statement => pool.query(statement))
      return true
    },
    userAuth: { secret, ...userRepository },
    onboarding,
    registration: {
      secret,
      verificationRequired: false,
      rateLimit: async () => {},
      userExists: registration.userExists,
      verifyRegistrationCode: async () => false,
      registerUser: registration.registerUser,
      async initializeGuide(user) { await onboarding.updateGuide(user.id, { enabled: true }) },
    },
    workspaceDirectories: createPostgresWorkspaceDirectoryOperations(pool, {
      localPath: storageRoot,
      async prepareDirectoryAcl(directoryPath) { await mkdir(directoryPath, { recursive: true }) },
      async terminateActivePty() {},
    }),
  })
  let vite: { listen(): Promise<void>; close(): Promise<void>; httpServer?: { address(): string | { port: number } | null } } | undefined
  const previousProxyTarget = process.env.VITE_API_PROXY_TARGET

  try {
    await migratePostgres(pool, 'apply')

    const hostAddress = await app.listen({ host: '127.0.0.1', port: 0 })
    const readiness = await fetch(`${hostAddress}/health/ready`)
    assert.equal(readiness.status, 200)
    assert.deepEqual(await readiness.json(), { status: 'ok' })
    process.env.VITE_API_PROXY_TARGET = hostAddress
    const frontendRoot = resolve(process.cwd(), '../ui')
    const requireFrontend = createRequire(resolve(frontendRoot, 'package.json'))
    const viteModule = requireFrontend('vite') as {
      createServer(options: Record<string, unknown>): Promise<{
        listen(): Promise<void>
        close(): Promise<void>
        httpServer?: { address(): string | { port: number } | null }
      }>
    }
    vite = await viteModule.createServer({
      configFile: resolve(frontendRoot, 'vite.config.js'),
      root: frontendRoot,
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    })
    await vite.listen()
    const address = vite.httpServer?.address()
    assert.ok(address && typeof address !== 'string')
    const base = `http://127.0.0.1:${address.port}/api/v1`

    const registrationResponse = await fetch(`${base}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-auth-transport': 'cookie', 'x-device-id': 'synthetic-device' },
      body: JSON.stringify({
        username: 'sample-user', email: 'Sample.User@example.test', password: 'Synthetic123!',
        emailSubscribed: true, locale: 'zh-CN',
      }),
    })
    assert.equal(registrationResponse.status, 201)
    const registered = await registrationResponse.json() as {
      access_token: string | null
      user: { id: string; username: string; email: string; emailSubscribed: boolean; createdAt: string }
    }
    assert.equal(registered.access_token, null)
    assert.equal(registered.user.username, 'sample-user')
    assert.equal(registered.user.email, 'sample.user@example.test')
    assert.equal(registered.user.emailSubscribed, true)
    const cookies = registrationResponse.headers.getSetCookie()
    const accessCookie = cookies.find((cookie) => cookie.startsWith('gugu_user_access_token='))
    const csrfCookie = cookies.find((cookie) => cookie.startsWith('gugu_user_csrf_token='))
    assert.ok(accessCookie)
    assert.ok(csrfCookie)
    assert.match(accessCookie, /HttpOnly/)

    const cookieHeader = [accessCookie, csrfCookie].map((cookie) => cookie.split(';', 1)[0]).join('; ')
    const currentUserResponse = await fetch(`${base}/auth/me`, { headers: { cookie: cookieHeader } })
    assert.equal(currentUserResponse.status, 200)
    const currentUser = await currentUserResponse.json() as {
      id: string
      username: string
      displayName: string
      email: string
      isActive: boolean
      avatarUrl: string | null
      createdAt: string
      imChannels: unknown[]
      timezone: string | null
      emailSubscribed: boolean
    }
    assert.deepEqual(currentUser, {
      id: registered.user.id,
      username: 'sample-user',
      displayName: 'sample-user',
      email: 'sample.user@example.test',
      isActive: true,
      avatarUrl: null,
      createdAt: registered.user.createdAt,
      imChannels: [],
      timezone: null,
      emailSubscribed: true,
    })
    const workspaceResponse = await fetch(`${base}/workspace-directories`, { headers: { cookie: cookieHeader } })
    assert.equal(workspaceResponse.status, 200)
    assert.deepEqual(await workspaceResponse.json(), [])
    await assert.rejects(stat(join(storageRoot, registered.user.id, 'workspace', 'default')), { code: 'ENOENT' })

    const persisted = await pool.query<{ email: string; locale: string; workspace_count: string }>(
      `SELECT users.email, user_preferences.data_json AS locale,
              (SELECT count(*)::text FROM workspaces WHERE workspaces.user_id=users.id) AS workspace_count
       FROM users JOIN user_preferences ON user_preferences.user_id=users.id WHERE users.id=$1`,
      [registered.user.id],
    )
    assert.equal(persisted.rows[0]?.email, 'sample.user@example.test')
    assert.deepEqual(JSON.parse(persisted.rows[0]!.locale), { locale: 'zh-CN' })
    assert.equal(persisted.rows[0]?.workspace_count, '0')
    const counts = await pool.query(`SELECT
      (SELECT count(*)::integer FROM projects WHERE user_id=$1) AS projects,
      (SELECT count(*)::integer FROM calendar_events WHERE user_id=$1) AS events,
      (SELECT count(*)::integer FROM mind_nodes WHERE user_id=$1) AS notes,
      (SELECT count(*)::integer FROM files WHERE user_id=$1) AS files`, [registered.user.id])
    assert.deepEqual(counts.rows, [{ projects: 0, events: 0, notes: 0, files: 0 }])
    const guideResponse = await fetch(`${base}/onboarding/state`, { headers: { cookie: cookieHeader } })
    assert.equal(guideResponse.status, 200)
    assert.equal((await guideResponse.json()).guide.should_show, true)
    const removedRoute = await fetch(`${base}/onboarding/dev/reseed`, {
      method: 'POST', headers: { cookie: cookieHeader },
    })
    assert.equal(removedRoute.status, 404)

  } finally {
    if (vite) await vite.close()
    await app.close().catch(() => undefined)
    if (previousProxyTarget === undefined) delete process.env.VITE_API_PROXY_TARGET
    else process.env.VITE_API_PROXY_TARGET = previousProxyTarget
    await runtime.close()
    await pool.end()
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined)
    await admin.end()
    await rm(storageRoot, { recursive: true, force: true })
  }
})
