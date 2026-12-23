export type ErrorCode =
  | 'invalid_request'
  | 'not_found'
  | 'conflict'
  | 'storage_error'
  | 'schema_upgrade_required'
  | 'closed'
  | 'cancelled'
  | 'busy'
  | 'database_in_use'

export class CoreError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'CoreError'
  }
}

/**
 * 桌面打包版中宿主 RPC（dist）与 agent-runtime（#core-source）分属不同 bundle，
 * 跨边界传递的 CoreError 无法通过 instanceof 判断，需兼容 name + code 结构识别。
 */
export function isCoreError(error: unknown): error is CoreError {
  return error instanceof CoreError
    || (error instanceof Error && error.name === 'CoreError' && typeof (error as { code?: unknown }).code === 'string')
}
