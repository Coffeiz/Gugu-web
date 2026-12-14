const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS'])

/** 数据替换期间仅阻断用户写请求，保留迁移控制接口。 */
export function requiresDataReplacementWriteGate(method: string, pathname: string): boolean {
  return !safeMethods.has(method.toUpperCase()) && !pathname.startsWith('/api/v1/data-portability/')
}
