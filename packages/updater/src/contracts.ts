export type DesktopUpdateCommand = 'status' | 'check' | 'download' | 'install'
export interface DesktopUpdateStatus {
  state: 'disabled' | 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'installing' | 'failed'
  currentVersion: string
  releaseNotes?: string
  downloadOnly?: boolean
  version?: string
  progress?: number
}

export function updatePercent(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)))
}

export interface DeltaState {
  id: string
  bytes: number
  size: number
  phase: 'ready' | 'running' | 'done' | 'failed'
}

export function parseDeltaState(input: unknown): DeltaState {
  if (!input || typeof input !== 'object') throw Error('无效更新状态')
  const { id, bytes, size, phase } = input as Record<string, unknown>
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)
    || typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0
    || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0
    || (phase !== 'ready' && phase !== 'running' && phase !== 'done' && phase !== 'failed'))
    throw Error('无效更新状态')
  return { id, bytes, size, phase }
}
