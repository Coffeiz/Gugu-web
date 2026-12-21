/** 文件库可解压的归档。兼容已保存附件在 .tar 与 .gz 间插入的 16 位摘要。 */
export function parseArchiveName(name: string) {
  const match = /\.(zip|tgz|tar|tar(?:-([a-f0-9]{16}))?\.gz|gz)$/iu.exec(name)
  if (!match) return null
  const base = name.slice(0, match.index)
  if (match[1]!.toLowerCase() === 'gz') {
    if (!base || base === '.' || base === '..') return null
    return { format: 'gzip' as const, stem: base, extension: match[0] }
  }
  return {
    format: match[1]!.toLowerCase() === 'zip' ? 'zip' as const : 'tar' as const,
    stem: match[2] ? base + '-' + match[2] : base,
    extension: match[2] ? '.tar.gz' : match[0],
  }
}

/**
 * 文件库引用 ID：`<逻辑根>[/<逐段百分号编码的相对路径>]`。
 *
 * 只表达「哪个根里的哪个路径」。不含文件身份，也不含文件/文件夹类型——
 * 类型由链接里的 `file` / `folder` 段决定，文件是否还在由本地文件系统实时判定。
 * 路径写错就是打不开，不会静默变成另一个对象。
 */
export type FileReferenceDirectory = 'personal' | `project:${number}` | `desktop:${string}` | number

const rootPattern = /^(?:personal|project:[1-9]\d{0,14}|desktop:[a-f0-9-]{36}|[1-9]\d{0,14})$/u
const segmentPattern = /^(?:[A-Za-z0-9\-._~%]|\p{L}|\p{N}|\p{M}){1,3072}$/u
/** 引用 ID 的完整形态；根之后是 0 至 128 个已编码的路径段。 */
export const fileReferenceIdPattern = /^(?:personal|project:[1-9]\d{0,14}|desktop:[a-f0-9-]{36}|[1-9]\d{0,14})(?:\/(?:[A-Za-z0-9\-._~%]|\p{L}|\p{N}|\p{M}){1,3072}){0,128}$/u

/** 逐段编码：只保留 unreserved 字符，括号、空格、`#`、`?` 等一律转义，链接可安全放进 Markdown。 */
const encodeSegment = (value: string) => encodeURIComponent(value)
  .replace(/[!'()*]/gu, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)

export function encodeFileReferenceId(file: { directoryId: FileReferenceDirectory; relativePath: string }): string {
  const relativePath = file.relativePath
  if (typeof relativePath !== 'string' || relativePath.length > 4096) throw new TypeError('文件路径无效')
  const parts = relativePath ? relativePath.split('/') : []
  if (parts.some(part => !part || part === '.' || part === '..')) throw new TypeError('文件路径无效')
  const root = String(file.directoryId)
  if (!rootPattern.test(root)) throw new TypeError('文件目录无效')
  return [root, ...parts.map(encodeSegment)].join('/')
}

export function decodeFileReferenceId(id: unknown): { directoryId: FileReferenceDirectory; relativePath: string } | null {
  if (typeof id !== 'string' || id.length > 16384 || !fileReferenceIdPattern.test(id)) return null
  const boundary = id.indexOf('/')
  const root = boundary === -1 ? id : id.slice(0, boundary)
  const parts = boundary === -1 ? [] : id.slice(boundary + 1).split('/')
  let directoryId: FileReferenceDirectory
  if (root === 'personal' || root.startsWith('project:') || root.startsWith('desktop:')) directoryId = root as FileReferenceDirectory
  else {
    const numeric = Number(root)
    if (!Number.isSafeInteger(numeric) || numeric < 1) return null
    directoryId = numeric
  }
  const decoded: string[] = []
  for (const part of parts) {
    if (!segmentPattern.test(part)) return null
    let value: string
    try { value = decodeURIComponent(part) } catch { return null }
    if (!value || value === '.' || value === '..' || value.includes('/') || value.includes('\\') || /[\x00-\x1f]/u.test(value)) return null
    decoded.push(value)
  }
  return { directoryId, relativePath: decoded.join('/') }
}

/** 拖拽进聊天的本机文件引用：加密令牌，与可读路径引用不互通。 */
export const droppedFileReferenceIdPattern = /^drop-[A-Za-z0-9_-]{1,24000}$/u

/** 工具入参用的合并正则：可读路径引用或拖拽令牌。放进 JSON Schema 能让模型直接看到合法形状。 */
export const fileReferenceIdRegex = new RegExp(
  `^(?:${fileReferenceIdPattern.source.slice(1, -1)}|${droppedFileReferenceIdPattern.source.slice(1, -1)})$`, 'u')

export function isWorkspaceFileReferenceId(value: unknown): value is string {
  return typeof value === 'string' && fileReferenceIdPattern.test(value)
}

export function isFileReferenceId(value: unknown): value is string {
  return typeof value === 'string' && (fileReferenceIdPattern.test(value) || droppedFileReferenceIdPattern.test(value))
}
