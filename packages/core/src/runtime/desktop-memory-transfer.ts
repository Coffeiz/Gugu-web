import { CoreError, type Fields } from '../contracts/index.js'
import { desktopMemoryFiles, type DesktopMemoryFiles } from '../agent/memory/desktop-files.js'

/** 分片只在 Core 进程内暂存，由最后一片触发一次文件比较和原子替换。 */
export function createDesktopMemoryTransfer(files: DesktopMemoryFiles) {
  let pending: { target: string; expected: string | null; chunks: string[]; size: number; expires: number } | undefined

  return async function transfer(fields: Fields) {
    const { target, expected, chunk, offset, final } = fields
    const invalid = () => new CoreError('invalid_request', '记忆同步分片无效')
    if (typeof target !== 'string' || !Object.hasOwn(desktopMemoryFiles, target)) throw invalid()
    if (fields.action === 'read') {
      await files.flush()
      const data = await files.readTarget(target)
      return data === undefined ? null : Buffer.from(data).toString('base64')
    }

    if (fields.action !== 'apply' || (expected !== null && (typeof expected !== 'string' || !/^[0-9a-f]{64}$/u.test(expected)))
      || typeof final !== 'boolean')
      throw invalid()
    if (chunk === null && offset === 0 && final) return files.compareAndApply(target, expected, null)
    if (typeof chunk !== 'string' || chunk.length > 48_000 || typeof offset !== 'number'
      || (chunk === '' && !final) || !/^[A-Za-z0-9+/]*={0,2}$/u.test(chunk) || (!final && chunk.includes('=')))
      throw invalid()

    const now = Date.now()
    if (offset === 0) pending = { target, expected, chunks: [], size: 0, expires: now + 60_000 }
    if (!pending || pending.expires <= now || pending.target !== target || pending.expected !== expected
      || offset !== pending.size || pending.size + chunk.length > 2_666_668) throw invalid()
    pending.chunks.push(chunk)
    pending.size += chunk.length
    if (!final) return null
    const encoded = pending.chunks.join('')
    pending = undefined
    const bytes = Buffer.from(encoded, 'base64')
    if (bytes.toString('base64') !== encoded || bytes.length > 2_000_000) throw invalid()
    return files.compareAndApply(target, expected, new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  }
}
