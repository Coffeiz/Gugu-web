import { randomUUID } from 'node:crypto'
import { mkdir, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLocalFile } from '@gugu/fs/node'
import { DesktopError } from '../../core-host.js'

type Audio = { bytes: Uint8Array; mime: string; ext: string }
const maxAudioBytes = 25 * 1024 * 1024
const directoryFor = (id: string) => join(tmpdir(), `gugu-agent-audio-${id}`)

export async function stageDesktopToolAudio(input: Audio, submit: (params: Record<string, unknown>) => Promise<unknown>) {
  if (!input.bytes.byteLength || input.bytes.byteLength > maxAudioBytes) return null
  const id = randomUUID()
  const directory = directoryFor(id)
  const path = join(directory, 'audio')
  await mkdir(directory, { mode: 0o700 })
  try {
    await writeFile(path, input.bytes, { flag: 'wx', mode: 0o600 })
    return await submit({ id, mime: input.mime, ext: input.ext, size: input.bytes.byteLength })
  } finally {
    try { await unlink(path) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    finally { await rmdir(directory) }
  }
}

export async function transcribeDesktopToolAudio(params: Record<string, unknown>, signal: AbortSignal,
  transcribe: (input: Audio, signal: AbortSignal) => Promise<string | null>,
) {
  const { id, mime, ext, size } = params
  const invalid = () => new DesktopError('invalid_request', '音频转写参数无效')
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id)
    || typeof mime !== 'string' || !/^audio\/[a-z0-9.+-]{1,40}$/u.test(mime)
    || typeof ext !== 'string' || !/^[a-z0-9]{1,12}$/u.test(ext)
    || typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 || size > maxAudioBytes) throw invalid()
  signal.throwIfAborted()
  const file = await openLocalFile(tmpdir(), `gugu-agent-audio-${id}/audio`)
  if (!file) throw invalid()
  let bytes: Buffer
  try {
    if (file.size !== size) throw invalid()
    bytes = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      signal.throwIfAborted()
      const { bytesRead } = await file.handle.read(bytes, offset, size - offset, offset)
      if (!bytesRead) throw invalid()
      offset += bytesRead
    }
  } finally { await file.handle.close() }
  signal.throwIfAborted()
  return transcribe({ bytes, mime, ext }, signal)
}
