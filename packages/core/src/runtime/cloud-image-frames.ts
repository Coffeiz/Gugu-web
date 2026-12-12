// 生图的参考图和结果已是 Base64。只分片业务载荷，不能通过重组改变 RPC 方法或请求编号。
const chunkBytes = 144 * 1024
type Direction = 'image_request_chunk' | 'image_response_chunk'

function limit(event: Direction) {
  // 服务端允许 64 MiB 参考图、24 MiB 结果；预留 JSON 和提示词空间。
  return Math.ceil((event === 'image_request_chunk' ? 64 : 24) * 1024 * 1024 / 3) * 4 + 256 * 1024
}

export function* cloudImageFrames(event: Direction, requestId: number, payload: unknown) {
  const bytes = Buffer.from(JSON.stringify(payload))
  if (bytes.length > limit(event)) throw new Error('生图数据超过传输上限')
  for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
    yield { v: 2, event, requestId, index: offset / chunkBytes, last: offset + chunkBytes >= bytes.length,
      data: bytes.subarray(offset, offset + chunkBytes).toString('base64') }
  }
}

export class CloudImageParts {
  private chunks: Buffer[] = []
  constructor(private readonly direction: Direction) {}
  append(frame: Record<string, unknown>): Record<string, unknown> | undefined {
    if (frame.event !== this.direction || frame.index !== this.chunks.length ||
        typeof frame.last !== 'boolean' || typeof frame.data !== 'string') throw new Error('生图分片顺序无效')
    const bytes = Buffer.from(frame.data, 'base64')
    if (!bytes.length || bytes.length > chunkBytes || (!frame.last && bytes.length !== chunkBytes)
      || bytes.toString('base64') !== frame.data || this.chunks.length * chunkBytes + bytes.length > limit(this.direction))
      throw new Error('生图分片无效')
    this.chunks.push(bytes)
    if (!frame.last) return
    const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(this.chunks)))
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('生图数据无效')
    return payload
  }
}
