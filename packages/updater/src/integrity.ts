import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

export async function digest(file: string, algorithm: 'sha256' | 'sha512' = 'sha256') {
  const hash = createHash(algorithm)
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  return hash.digest(algorithm === 'sha256' ? 'hex' : 'base64')
}
