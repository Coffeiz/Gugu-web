import { createHash } from 'node:crypto'

/**
 * 从任意口令材料派生 32 字节对称密钥。
 * 依次识别 base64(32 字节)、64 位十六进制，其余按 SHA-256 摘要处理，
 * 因此口令强度由材料本身决定，不再强制固定长度。
 */
export function deriveMasterKey(raw: string): Buffer {
  // 环境变量或配置文本可能带首尾换行/空白，派生前 trim 以保持同一口令在各宿主下得到一致密钥。
  const value = raw.trim()
  if (!value) throw new Error('密钥材料为空')
  if (/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    const decoded = Buffer.from(value, 'base64')
    if (decoded.length === 32) return decoded
  }
  if (/^[0-9a-f]{64}$/i.test(value)) return Buffer.from(value, 'hex')
  return createHash('sha256').update(value).digest()
}
