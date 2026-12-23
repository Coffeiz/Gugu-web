import { isAbsolute } from 'node:path'

export type HostFilePathKind = 'invalid' | 'library' | 'host'

const unsafePathChars = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u
const libraryLogicalPath = /^\/(personal|project|workspace)\//u

export function hasUnsafeHostFilePathChars(path: string) {
  return unsafePathChars.test(path)
}

export function isLibraryLogicalPath(path: string) {
  return libraryLogicalPath.test(path)
}

/** 区分文件库逻辑路径、普通宿主机绝对路径与非法路径；访问授权统一跟随 Shell 权限。 */
export function classifyHostFilePath(path: string): HostFilePathKind {
  if (!path || hasUnsafeHostFilePathChars(path)) return 'invalid'
  if (isLibraryLogicalPath(path)) return 'library'
  if (!isAbsolute(path)) return 'invalid'
  return 'host'
}
