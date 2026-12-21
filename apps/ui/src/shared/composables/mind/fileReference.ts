import { decodeFileReferenceId, fileReferenceIdPattern } from '@gugu/core/file-reference'
import type { PathFileRef } from '@/services/api'

const droppedReferenceId = /^drop-[A-Za-z0-9_-]{1,24000}$/u

/** 文件库引用：`<逻辑根>/<逐段编码的相对路径>`，解码后交给现有的文件访问层。 */
export function decodeMindFileReference(id: string | number): PathFileRef | null {
  const decoded = decodeFileReferenceId(id)
  return decoded ? { directoryId: decoded.directoryId, relativePath: decoded.relativePath } : null
}

/** 文件库引用（可读路径）与拖拽引用（加密令牌）都算文件引用。 */
export function isMindFileReference(id: unknown): id is string {
  return typeof id === 'string' && (fileReferenceIdPattern.test(id) || droppedReferenceId.test(id))
}

/** 只认文件库引用；拖拽令牌不能当文件夹引用用。 */
export function isWorkspaceFileReference(id: unknown): id is string {
  return typeof id === 'string' && fileReferenceIdPattern.test(id)
}

export function folderLinkReference(href: string): string | undefined {
  return /^gugu:\/\/open-object\/folder\/(.+)$/iu.exec(href)?.[1]
}
