import { bindModelSecrets } from '../adapters/config/model-secrets.js'
import { shutdownStep } from '../shared/shutdown.js'
import { drainHttpConnections } from '../http/drain.js'
import { createWebRuntimeLog, diagLog } from '../shared/log-files.js'
import { createNodeImHostRuntime } from '../modules/im/gateway/bootstrap.js'
import { readImRuntimeOwnership } from '../modules/im/gateway/host-runtime.js'
import { createAdminEmailTranslator } from '../modules/admin/email.js'
import { createAdminLlmPresetReader } from '../modules/admin/llm.js'
import { createAdminVoicePresetTestOperations, createAdminVoiceTestOperations } from '../modules/admin/voice.js'
import { createAdminSearchTestOperations } from '../modules/admin/search.js'
import { resolveAdminUpdateMode } from '../modules/admin/runtime.js'
import { createMcpRuntime } from '../modules/mcp/runtime.js'
import { Pool } from 'pg'
import { SqlDataRuntime } from '@gugu/core/data'
import { openPostgresKysely } from '@gugu/database/postgres/kysely'
import { createApp } from '../app.js'
import { loadConfig } from '../config.js'
import { resolveConfigOverridePath } from '../adapters/config/config-override-file.js'
import { hasProjectDeleteJournalSchema } from '../modules/undo/journal.js'
import { checkPostgresBaseline, PostgresMigrationError } from '@gugu/database/postgres'
import { agentPromptDefaults } from '@gugu/core/agent/context/prompts'
import { hasProjectExpiryJournalSchema } from '../modules/projects/lifecycle/expiry.js'
import { createRedisEventPublisher } from '../adapters/cache/redis-events.js'
import { createAdminAuth } from './admin.js'
import { createPool } from './postgres.js'
import { booleanSetting } from './settings.js'
import { createWebUiApp } from './app.js'

async function listen(app: ReturnType<typeof createApp>, host: string, port: number): Promise<void> {
  try {
    await app.listen({ host, port })
  } catch (error) {
    diagLog('http.listen_failed', error)
    await app.close().catch(() => undefined)
    throw new Error('gugu-webui HTTP server failed to listen', { cause: error })
  }
}

export async function startServer(env: NodeJS.ProcessEnv = process.env) {
  const schedulerMode = env.GUGU_WEBUI_SCHEDULER_MODE ?? 'inline'
  if (schedulerMode !== 'inline' && schedulerMode !== 'external')
    throw new Error('Web Host 调度运行模式无效')
  return startHost(env, false)
}

/** 在调用方进程内启动独立调度运行时，由调用方管理生命周期。 */
export async function startScheduledTaskWorker(env: NodeJS.ProcessEnv = process.env): Promise<{ close(): Promise<void> }> {
  const { close } = await startHost({ ...env, GUGU_WEBUI_SCHEDULER_MODE: 'worker' }, true)
  return { close }
}

async function startHost(env: NodeJS.ProcessEnv, schedulerOnly: boolean) {
  const release = bindModelSecrets(resolveConfigOverridePath(env), env)
  try {
    const host = await openHost(env, schedulerOnly)
    return { ...host, close: () => host.close().finally(release) }
  } catch (error) {
    release()
    throw error
  }
}

async function openHost(env: NodeJS.ProcessEnv, schedulerOnly: boolean) {
  const configOverridePath = resolveConfigOverridePath(env)
  const config = loadConfig(env, configOverridePath)
  const report = createWebRuntimeLog(config.logFile)
  const gatewayLog = createWebRuntimeLog(config.logFile, 'gateway')
  const ownership = readImRuntimeOwnership(env)
  const pool = createPool(config)
  const redisEvents = config.redisUrl ? createRedisEventPublisher(config.redisUrl) : undefined
  let core: SqlDataRuntime
  try {
    core = new SqlDataRuntime(openPostgresKysely(await import('pg'), {
      url: config.databaseUrl, maxConnections: config.postgresPoolMax,
    }), 'postgres')
  } catch (error) {
    if (schedulerOnly) { await pool.end(); throw error }
    // 保留 Admin 登录和配置入口，让用户可以修正数据库连接；业务 API 仍由未就绪状态阻断。
    const app = createApp({
      appName: config.appName,
      staticRoot: config.staticRoot,
      isReady: async () => false,
      adminAuth: createAdminAuth(pool, config),
      adminUpdateMode: resolveAdminUpdateMode(env.GUGU_UPDATE_DEPLOYMENT_MODE),
      adminConfig: config.configOverridePath ? { path: config.configOverridePath, env } : undefined,
      adminLlmPresetList: config.configOverridePath ? { read: createAdminLlmPresetReader(config.configOverridePath) } : undefined,
      adminEmailTranslate: config.configOverridePath ? { translate: createAdminEmailTranslator(env, config.configOverridePath) } : undefined,
      adminVoiceTest: { test: createAdminVoiceTestOperations(config.configOverridePath, env) },
      adminVoicePresetTest: createAdminVoicePresetTestOperations(config.configOverridePath, env),
      adminSearchTest: { test: createAdminSearchTestOperations(config.configOverridePath, env) },
    })
    app.get('/health/im', async (_request, reply) => ownership.runtime === 'disabled'
      ? { ownership: 'disabled', status: 'disabled' }
      : reply.code(503).send({ ownership: 'node', status: 'unavailable' }))
    try {
      await listen(app, config.host, config.port)
    } catch (listenError) {
      await pool.end().catch(() => undefined)
      throw listenError
    }
    report('host.database_unavailable', { error })
    let closePromise: Promise<void> | undefined
    return {
      app,
      pool,
      close() {
        closePromise ??= (async () => {
          await shutdownStep(report, 'http', () => app.close())
          await shutdownStep(report, 'postgres_pool', () => pool.end())
        })()
        return closePromise
      },
    }
  }
  async function checkFeatureMigration(
    event: 'host.trash_purge_unavailable' | 'host.search_usage_unavailable' | 'host.rag_unavailable',
    check: (pool: Pool) => Promise<'applied' | 'pending'>,
  ) {
    try {
      if (await check(pool) === 'applied') return true
      report(event, { code: 'migration_pending' })
    } catch (error) {
      const code = error instanceof PostgresMigrationError && error.code === 'incompatible'
        ? 'migration_incompatible' : 'migration_unavailable'
      report(event, { code, error })
    }
    return false
  }

  let canRebuildAgentMemoryIndex = false
  let searchUsageSchemaApplied = false
  let projectJournalPool: Pool | undefined
  let imRuntime: ReturnType<typeof createNodeImHostRuntime> | undefined
  let sharedMcp: ReturnType<typeof createMcpRuntime> | undefined
  let imDeliveryPool: Pool | undefined
  let web: Awaited<ReturnType<typeof createWebUiApp>>
  try {
    searchUsageSchemaApplied = await checkFeatureMigration('host.search_usage_unavailable', checkPostgresBaseline)
    // 日志跨事务持有会话锁，使用独立连接池，避免占用本次确认仍需使用的业务连接。
    if (process.platform === 'linux' && core.receipts && await hasProjectDeleteJournalSchema(pool))
      projectJournalPool = createPool(config, 2)
    if (!schedulerOnly && booleanSetting(env.GUGU_WEBUI_PROJECT_EXPIRY_WORKER_ENABLED, undefined, false)
      && (!projectJournalPool || !await hasProjectExpiryJournalSchema(pool)))
      throw new Error('项目过期清理 Worker 需要已迁移的项目日志结构')
    web = await createWebUiApp(config, pool, core, redisEvents, env, () => canRebuildAgentMemoryIndex,
      projectJournalPool, searchUsageSchemaApplied, {
        bindMcp(runtime) { sharedMcp = runtime },
        async clearOwner(ownerId, remove) {
          if (imRuntime) await imRuntime.clearOwner(ownerId, remove)
          else await remove()
        },
        removeSession(ownerId, sessionId, ports, legacy) {
          return imRuntime ? imRuntime.removeSession(ownerId, sessionId, ports, legacy) : legacy()
        },
      })
  } catch (error) {
    await projectJournalPool?.end().catch(() => undefined)
    await core.close().catch(() => undefined)
    await pool.end().catch(() => undefined)
    throw error
  }
  const app = web.app
  drainHttpConnections(app)
  canRebuildAgentMemoryIndex = await checkFeatureMigration('host.rag_unavailable', checkPostgresBaseline)
  try {
    if (schedulerOnly) {
      await app.ready()
      await web.startScheduledWorkers()
      console.info('独立定时任务 Worker 已启动')
    } else {
      if (ownership.runtime === 'node') imDeliveryPool = createPool(config, 4)
      const gateway = createNodeImHostRuntime({ pool, deliveryPool: imDeliveryPool ?? pool, core, redisUrl: config.redisUrl,
        secretKey: config.secretKey, storageRoot: config.storageLocalPath, configOverridePath, environment: env,
        promptRoot: agentPromptDefaults, publicAppUrl: config.publicAppUrl, ownership, mcpRuntime: sharedMcp, imOwnerTools: web.imOwnerTools, registerImSubagentParentBinder: web.registerImSubagentParentBinder, mcpDirectory: web.imMcpDirectory,
        filesystemAuthorization: web.imFilesystemAuthorization, harnessSandbox: web.imHarnessSandbox,
        automaticModeEnabled: config.workspaceRuntimeSettings.automaticModeEnabled,
        runAgent: web.runAgent, observation: web.loopScopeTrace?.forSource('im'), log: web.agentRunLog,
        diagnose(code, error) {
          if (code === 'im_rag_timeout') gatewayLog('gateway.rag_timeout', { error })
          else if (code === 'im_rag_late_completion') gatewayLog('gateway.rag_late_completion', { error })
          else gatewayLog('gateway.degraded', { code, error })
        },
      })
      imRuntime = gateway
      app.get('/health/im', async (_request, reply) => {
        const health = gateway.health()
        const supervisor = health.supervisor as { configuration?: string; notifications?: string; cleanupUnknown?: number; retrying?: number } | null
        const ready = health.status === 'disabled' || health.status === 'running'
          && Object.values(health.loops).every(state => state === 'running')
          && supervisor?.configuration === 'ready' && supervisor.notifications === 'connected'
          && supervisor.cleanupUnknown === 0 && supervisor.retrying === 0
        return ready ? health : reply.code(503).send(health)
      })
      app.addHook('onClose', async () => {
        try {
          await shutdownStep(report, 'gateway', () => gateway.stop())
          if (ownership.runtime === 'node') gatewayLog('gateway.stopped')
        } catch (error) {
          gatewayLog('gateway.stop_failed', { error })
          throw error
        }
      })
      try {
        await gateway.start()
        if (gateway.health().status === 'running') gatewayLog('gateway.started')
      } catch (error) {
        gatewayLog('gateway.start_failed', { error })
        throw error
      }
      await listen(app, config.host, config.port)
      await web.startWorkers()
      report('host.started', { pid: process.pid })
    }
  } catch (error) {
    diagLog('host.start_failed', error)
    await app.close().catch(() => undefined)
    await imDeliveryPool?.end().catch(() => undefined)
    await projectJournalPool?.end().catch(() => undefined)
    await core.close().catch(() => undefined)
    await pool.end().catch(() => undefined)
    throw error
  }

  let closePromise: Promise<void> | undefined
  return {
    app,
    pool,
    close() {
      closePromise ??= (async () => {
        try {
          await shutdownStep(report, 'http', () => app.close())
        } finally {
          if (imDeliveryPool) await shutdownStep(report, 'im_delivery_pool', () => imDeliveryPool.end())
          if (projectJournalPool) await shutdownStep(report, 'project_journal_pool', () => projectJournalPool.end())
          await shutdownStep(report, 'core', () => core.close())
          await shutdownStep(report, 'postgres_pool', () => pool.end())
        }
      })()
      return closePromise
    },
  }
}
