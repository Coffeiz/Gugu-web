import type { FastifyInstance,preHandlerHookHandler } from 'fastify'

import { MissingConfigOverrideError, mutateConfigOverride,type ConfigOverrideLock } from '../../adapters/config/config-override-file.js'

import { createPosixConfigFileLock } from '../../adapters/config/posix-config-lock.js'

import { builtinProxy, testProxyConnection, normalizeSandboxProxyUrl } from '@gugu/sandbox/linux/command'

type ShellRuntimeDiagnostics = SandboxReadiness & {
  executionBackend: 'bubblewrap'
  checkAvailable: boolean
  checks?: Record<string, boolean>
  ptySupported?: boolean
}

type SandboxSettings = {
  shellEnabled: boolean
  shellDangerousEnabled: boolean
  sandboxEnabled: boolean
  ptyReady?: boolean
  sandboxReady: boolean
  sandboxReason?: string
  networkProfile: 'none' | 'egress'
  egressProxyUrl?: string
  egressProxyError?: string
}

export interface SandboxDisableRouteOptions {
  requireAdmin: preHandlerHookHandler
  updateDisabled(): Promise<void>
  publishTerminalRefresh(): Promise<void>
  readSettings(): Promise<SandboxSettings>
  readiness(): Promise<ShellRuntimeDiagnostics>
}

/** Shell 命令每秒复核 Shell 策略；先提交停用配置即可在 Host 所有实例撤销运行中授权。 */
export function registerSandboxDisableRoute(app: FastifyInstance, options: SandboxDisableRouteOptions): void {
  app.post('/api/v1/admin/sandbox/disable', { preHandler: options.requireAdmin }, async (_request, reply) => {
    try {
      await options.updateDisabled()
    } catch (error) {
      if (error instanceof MissingConfigOverrideError)
        return reply.code(409).send({ detail: 'Web Host 运行配置文件不存在，请配置有效的覆盖文件后再关闭沙盒。' })
      throw error
    }
    await options.publishTerminalRefresh()
    const [settings, runtime] = await Promise.all([options.readSettings(), options.readiness()])
    return projectSandboxStatus(settings, runtime)
  })
}

export interface SandboxEnableRouteOptions {
  requireAdmin: preHandlerHookHandler
  updateEnabled(enabled: boolean): Promise<void>
  publishTerminalRefresh(): Promise<void>
  readSettings(): Promise<SandboxSettings>
  readiness(): Promise<ShellRuntimeDiagnostics>
}

/** 持锁原子更新 Shell 沙盒开关；启用前要求隔离与代理能力已就绪。 */
export function createSandboxRuntimeUpdater(path: string, lock: ConfigOverrideLock = createPosixConfigFileLock()) {
  if (!path.trim()) throw new TypeError('配置文件路径无效')
  return async (enabled: boolean): Promise<void> => {
    await mutateConfigOverride(path, document => {
      const value = document.sandbox
      if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value)))
        throw new Error('沙盒配置格式无效，已拒绝覆盖')
      document.sandbox = { ...(value as Record<string, unknown> | undefined), enabled }
      if (!enabled) {
        const agentValue = document.agent
        if (agentValue !== undefined && (agentValue === null || typeof agentValue !== 'object' || Array.isArray(agentValue)))
          throw new Error('Agent 配置格式无效，已拒绝覆盖')
        document.agent = { ...(agentValue as Record<string, unknown> | undefined), shell_enabled: false, shell_system_enabled: false, shell_dangerous_enabled: false }
      }
    }, lock)
  }
}

export function registerSandboxEnableRoute(app: FastifyInstance, options: SandboxEnableRouteOptions): void {
  app.post('/api/v1/admin/sandbox/enable', { preHandler: options.requireAdmin }, async (_request, reply) => {
    const [settings, runtime] = await Promise.all([options.readSettings(), options.readiness()])
    if (!(runtime.supported && settings.sandboxReady || runtime.ptySupported && settings.ptyReady)) {
      return reply.code(409).send({ detail: settings.sandboxReason ?? runtime.reason ?? 'Shell 隔离执行环境尚未就绪' })
    }
    await options.updateEnabled(true)
    await options.publishTerminalRefresh()
    const updated = await options.readSettings()
    return projectSandboxStatus(updated, runtime)
  })
}

type SandboxNetworkSettings = {
  networkProfile: 'none' | 'egress'
  egressProxyUrl?: string
  egressProxyError?: string
}
type SandboxReadiness = { supported: boolean; reason?: string; proxyEnforcement?: boolean; proxyEnforcementReason?: string }

/** The update is atomic and preserves every unrelated user override section. */
export function createSandboxEgressConfigUpdater(path: string, lock: ConfigOverrideLock = createPosixConfigFileLock()) {
  if (!path.trim()) throw new TypeError('配置文件路径无效')
  return async (proxyUrl: string): Promise<void> => {
    await mutateConfigOverride(path, document => {
      const value = document.sandbox
      if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value)))
        throw new Error('沙盒配置格式无效，已拒绝覆盖')
      const sandbox: Record<string, unknown> = { ...(value as Record<string, unknown> | undefined), egress_proxy_url: proxyUrl }
      document.sandbox = sandbox
    }, lock)
  }
}

function parseProxy(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (Object.keys(body).some(key => key !== 'proxy_url') || typeof body.proxy_url !== 'string' || body.proxy_url.length > 2048) return null
  const raw = body.proxy_url.trim()
  if (!raw) return ''
  try { return normalizeSandboxProxyUrl(raw) ?? '' } catch { return null }
}

function status(settings: SandboxNetworkSettings, readiness: SandboxReadiness) {
  const configured = Boolean(settings.egressProxyUrl && settings.egressProxyUrl !== builtinProxy)
  const error = settings.egressProxyError
    ?? (!readiness.supported ? readiness.reason || 'Bubblewrap 执行平台不可用'
        : readiness.proxyEnforcement !== true ? readiness.proxyEnforcementReason || 'Bubblewrap 代理专用出站未就绪' : undefined)
  return {
    network_profile: settings.networkProfile,
    egress_proxy_configured: configured,
    egress_proxy_url: configured ? settings.egressProxyUrl : '',
    egress_network_ready: readiness.proxyEnforcement === true,
    egress_config_error: error ?? null,
    egress_available: !error,
    egress_enabled: settings.networkProfile === 'egress' && !error,
  }
}

export interface SandboxEgressRouteOptions {
  requireAdmin: preHandlerHookHandler
  probe?: typeof testProxyConnection
  updateProxy(proxyUrl: string): Promise<void>
  readSettings(): Promise<SandboxNetworkSettings>
  readiness(): Promise<SandboxReadiness>
}

/** 只有管理员主动测试时才连接固定公网目标。 */
export function registerSandboxEgressRoutes(app: FastifyInstance, options: SandboxEgressRouteOptions): void {
  app.post('/api/v1/admin/sandbox/egress/config', { preHandler: options.requireAdmin }, async (request, reply) => {
    const proxyUrl = parseProxy(request.body)
    if (proxyUrl === null) return reply.code(422).send({ detail: '代理地址必须是无凭据的本机回环 HTTP(S) 地址，且不能包含路径、查询参数或片段' })
    await options.updateProxy(proxyUrl)
    const [settings, readiness] = await Promise.all([options.readSettings(), options.readiness()])
    return status(settings, readiness)
  })

  app.post('/api/v1/admin/sandbox/egress/validate', { preHandler: options.requireAdmin }, async (_request, reply) => {
    const [settings, readiness] = await Promise.all([options.readSettings(), options.readiness()])
    const current = status(settings, readiness)
    if (!current.egress_available) return reply.code(409).send({ detail: current.egress_config_error })
    try { await (options.probe ?? testProxyConnection)(settings.egressProxyUrl ?? builtinProxy) }
    catch { return reply.code(502).send({ detail: '连接测试站点失败，请检查 DNS、网络或上游代理。' }) }
    return {
      ok: true,
      message: '已通过受控通道连接 example.com 并验证 TLS 证书。',
      network_name: 'bubblewrap',
      proxy_configured: current.egress_proxy_configured,
    }
  })
}

export interface SandboxStatusRouteOptions {
  requireAdmin: preHandlerHookHandler
  readSettings(): Promise<SandboxSettings>
  readiness(): Promise<ShellRuntimeDiagnostics>
}

export function projectSandboxStatus(settings: SandboxSettings, runtime: ShellRuntimeDiagnostics) {
  const network = status(settings, runtime)
  const { egress_available: egressAvailable, egress_config_error: egressConfigError } = network
  const state = !runtime.supported && !runtime.ptySupported ? 'runtime_unavailable'
    : settings.networkProfile === 'egress' && !egressAvailable ? 'egress_unready'
      : !settings.sandboxEnabled ? 'disabled' : 'ready'
  const message = state === 'runtime_unavailable' ? runtime.reason ?? 'Bubblewrap 执行环境不可用'
    : state === 'egress_unready' ? egressConfigError ?? 'Bubblewrap 代理专用出站未就绪'
      : state === 'disabled' ? 'Shell 沙盒已关闭'
        : 'Bubblewrap 执行环境已就绪'
  return {
    enabled: settings.sandboxEnabled,
    sandbox_ready: settings.sandboxReady,
    shell_enabled: settings.shellEnabled,
    shell_dangerous_enabled: settings.shellDangerousEnabled,
    runtime_supported: runtime.supported,
    runtime_checks: runtime.checks,
    pty_ready: settings.ptyReady === true,
    execution_backend: runtime.executionBackend,
    readiness_checked: runtime.checkAvailable,
    state,
    message,
    ...network,
  }
}

/** Admin 页面展示 Host 实际使用的执行后端和 Shell 策略。 */
export function registerSandboxStatusRoute(app: FastifyInstance, options: SandboxStatusRouteOptions): void {
  app.get('/api/v1/admin/sandbox/status', { preHandler: options.requireAdmin }, async () => {
    const [settings, runtime] = await Promise.all([options.readSettings(), options.readiness()])
    return projectSandboxStatus(settings, runtime)
  })
}
