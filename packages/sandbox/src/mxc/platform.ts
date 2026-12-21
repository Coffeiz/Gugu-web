import { ExecutionError } from '../contracts.js'
import { MxcExecutor } from './executor.js'

export interface MxcSupportSnapshot {
  isSupported: boolean
  availableMethods: readonly string[]
}

export interface MxcWindowsProbeSnapshot {
  error?: string
  tier?: string
  needsDaclAugmentation?: boolean
}

export interface MxcPlatformDecision {
  supported: boolean
  methods: string[]
  reason?: string
}

export interface MxcDiagnostics extends MxcPlatformDecision {
  checkAvailable: boolean
}

/** 只报告能够兑现本产品执行边界的后端；Windows 保留既有 ProcessContainer 条件。 */
export function decideMxcPlatformSupport(
  platform: NodeJS.Platform,
  support: MxcSupportSnapshot,
  probe?: MxcWindowsProbeSnapshot,
): MxcPlatformDecision {
  if (platform === 'win32') {
    const available = support.isSupported && support.availableMethods.includes('processcontainer')
      && !probe?.error && probe?.tier === 'base-container' && probe.needsDaclAugmentation === false
    return available
      ? { supported: true, methods: ['processcontainer'] }
      : { supported: false, methods: [], reason: '当前环境不能落实严格隔离策略，未修改系统权限' }
  }
  return { supported: false, methods: [], reason: '当前平台尚无已接入的原生隔离后端' }
}

export async function mxcDiagnostics(): Promise<MxcDiagnostics> {
  if (process.platform !== 'win32')
    return { supported: false, methods: [], checkAvailable: false, reason: 'ProcessContainer 仅适用于 Windows' }
  try {
    const sdk = await import('@microsoft/mxc-sdk/v1')
    const decision = decideMxcPlatformSupport(process.platform, sdk.getPlatformSupport(), sdk.probe())
    return { ...decision, checkAvailable: true }
  } catch {
    return { supported: false, methods: [], checkAvailable: false, reason: '原生 SDK 加载或探测失败，严格执行能力已禁用' }
  }
}

export async function createMxcExecutor(): Promise<MxcExecutor> {
  if (!(await mxcDiagnostics()).supported)
    throw new ExecutionError('unsupported', '严格 MXC 隔离不可用')
  const sdk = await import('@microsoft/mxc-sdk/v1')
  return new MxcExecutor(request => sdk.spawn(request, { telemetry: { enabled: false } }))
}
