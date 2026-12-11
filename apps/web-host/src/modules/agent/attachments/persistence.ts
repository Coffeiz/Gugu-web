import { constants } from 'node:fs'
import { chmod, copyFile, link, lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { execFile as execFileCallback } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { tmpdir } from 'node:os'
import type { Pool, PoolClient, QueryResultRow } from 'pg'
import { imageSizeFromFile } from 'image-size/fromFile'
import { CoreError } from '@gugu/core'
import { removeLocalTree } from '@gugu/fs/node'
import { assertChatAttachmentCapacity, chatAttachmentStorageKey, CHAT_ATTACHMENT_STAGING_BYTES, classifyChatAttachment, planChatAttachmentProcessing } from '@gugu/core/agent/attachments/staging'
import type { AgentAttachmentUploadOperations, AgentAttachmentUploadInput } from './upload.js'
import type { ChatAttachmentDraftDeletePorts } from '@gugu/core/agent/attachments/delete-draft'
import type { ChatAttachmentDraftClearPorts } from '@gugu/core/agent/attachments/clear-drafts'
import { normalizeFileOwnerId } from '../../files/store.js'

export async function copyOldWebChatAttachmentFiles(storageRoot: string) {
  const owners = await readdir(storageRoot, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  for (const owner of owners) {
    if (!owner.isDirectory() || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(owner.name)) continue
    const legacy = path.join(storageRoot, owner.name, '.chat_staging')
    const directory = await lstat(legacy).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!directory?.isDirectory()) continue
    for (const file of await readdir(legacy, { withFileTypes: true })) {
      if (!file.isFile()) continue
      const target = await stagingPath(storageRoot, `${owner.name}/.chat_attachments/${file.name}`, true)
      const source = path.join(legacy, file.name)
      try { await link(source, target) }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        const [before, after] = await Promise.all([lstat(source), lstat(target)])
        if (before.dev !== after.dev || before.ino !== after.ino) throw error
      }
    }
  }
}

const execFile = promisify(execFileCallback)
const inside = (root: string, candidate: string) => candidate === root || candidate.startsWith(`${root}${path.sep}`)

interface UsedBytesRow extends QueryResultRow { used: string | number }
interface DraftAttachmentRow extends QueryResultRow { state: string; storage_key: string }

async function stagingPath(rootPath: string, key: string, allowExisting = false): Promise<string> {
  const segments = key.split('/')
  if (segments.length !== 3 || segments.some(segment => !segment || segment === '.' || segment === '..' || segment.includes('\\') || segment.includes('\0')))
    throw new Error('附件存储位置无效')
  await mkdir(rootPath, { recursive: true, mode: 0o700 })
  const root = await realpath(rootPath)
  let current = root
  for (const [index, segment] of segments.entries()) {
    current = path.resolve(current, segment)
    if (!inside(root, current)) throw new Error('附件存储位置无效')
    const last = index === segments.length - 1
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink() || (!last && !info.isDirectory()) || (last && !info.isFile())) throw new Error('附件存储位置无效')
      if (last && !allowExisting) throw Object.assign(new Error('附件暂存标识冲突'), { code: 'EEXIST' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      if (!last) await mkdir(current, { mode: 0o700 })
    }
    if (!last) {
      const canonical = await realpath(current)
      if (!inside(root, canonical) || canonical !== current) throw new Error('附件存储位置无效')
    }
  }
  return current
}

async function probeImage(filePath: string, ext: string): Promise<{ width: number | null; height: number | null }> {
  if (ext === 'svg') return { width: null, height: null }
  try {
    const result = await imageSizeFromFile(filePath)
    return { width: result.width ?? null, height: result.height ?? null }
  } catch { return { width: null, height: null } }
}

async function probeDuration(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFile('ffprobe', ['-v', 'quiet', '-show_entries', 'format=duration', '-of', 'default=nk=1:nw=1', filePath], { timeout: 30_000, maxBuffer: 1024 * 1024 })
    const value = Number(stdout.trim())
    return Number.isFinite(value) && value > 0 ? Math.round(value * 10) / 10 : null
  } catch { return null }
}

async function transcodeAudio(filePath: string, ext: string, content: Buffer): Promise<Buffer | null> {
  const directory = await mkdtemp(path.join(tmpdir(), 'gugu-audio-'))
  const output = path.join(directory, 'converted.mp3')
  try {
    const isSilk = ['silk', 'sil', 'slk'].includes(ext)
    const args = ['-y']
    if (isSilk) {
      // Python pilk 与 SILK-WASM 都接受腾讯的 0x02 前缀，解码采样率固定为 24kHz。
      const decoder = await import('silk-wasm')
      const pcmPath = path.join(directory, 'decoded.pcm')
      const decoded = Buffer.from((await decoder.decode(content, 24_000)).data)
      if (decoded.length === 0 || decoded.length % 2 !== 0) return null
      await writeFile(pcmPath, decoded, { mode: 0o600 })
      args.push('-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcmPath)
    } else args.push('-i', filePath)
    args.push('-codec:a', 'libmp3lame', '-q:a', '4', output)
    await execFile('ffmpeg', args, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 })
    const info = await stat(output)
    return info.isFile() && info.size > 0 ? await import('node:fs/promises').then(fs => fs.readFile(output)) : null
  } catch { return null }
  finally { await rm(directory, { recursive: true, force: true }).catch(() => undefined) }
}

async function copyStagedFile(source: string, destination: string): Promise<void> {
  await copyFile(source, destination, constants.COPYFILE_EXCL)
  await chmod(destination, 0o600)
}

async function attachGeneratedImage(client: PoolClient, owner: string, attachId: string,
  run: NonNullable<AgentAttachmentUploadInput['generatedFor']>) {
  const { sessionId, runId, messageId, token, fence } = run
  const attached = await client.query(`UPDATE chat_attachments a SET message_id=m.id,state='attached',attached_at=CURRENT_TIMESTAMP,
      extra=COALESCE(a.extra,'{}'::jsonb) || jsonb_build_object('generated_image_run_id',$5::text)
    FROM conversation_messages m JOIN conversation_sessions s ON s.id=m.session_id
    JOIN agent_run_dispatch d ON d.user_id=s.user_id AND d.session_id=s.id AND d.run_id=s.active_run_id
    WHERE a.user_id=$1 AND a.attach_id=$2 AND a.state='draft' AND m.id=$3 AND s.user_id=$1 AND s.id=$4
      AND s.active_run_id=$5 AND d.state='selected' AND d.token=$6 AND d.fence=$7 AND d.lease_expires_at>clock_timestamp()`,
  [owner, attachId, messageId, sessionId, runId, token, fence])
  if (attached.rowCount !== 1) throw new CoreError('conflict', '会话附件写入授权已变化')
}

/** PostgreSQL 事务串行化同 owner 的容量检查，并在提交前写入私有附件字节。 */
export function createPostgresAgentAttachmentUploadOperations(pool: Pick<Pool, 'connect' | 'query'>, storageRoot: string,
  transcribe?: (ownerId: string, input: { bytes: Uint8Array; mime: string; ext: string }) => Promise<string | null>,
): AgentAttachmentUploadOperations {
  async function usedBytes(owner: string, client?: PoolClient): Promise<number> {
    const query = client ?? pool
    const result = await query.query<UsedBytesRow>(`SELECT COALESCE(SUM(size),0)::bigint AS used FROM chat_attachments
      WHERE user_id=$1 AND state IN ('draft','attached')`, [owner])
    const used = Number(result.rows[0]?.used ?? 0)
    if (!Number.isSafeInteger(used) || used < 0) throw new Error('附件暂存容量记录无效')
    return used
  }

  return {
    async capacity(ownerId) {
      const owner = normalizeFileOwnerId(ownerId)
      return Math.max(CHAT_ATTACHMENT_STAGING_BYTES - await usedBytes(owner), 0)
    },
    async stage(ownerId, input: AgentAttachmentUploadInput) {
      const owner = normalizeFileOwnerId(ownerId)
      const processing = planChatAttachmentProcessing({ ext: input.ext, mime: input.mime, size: input.size, voice: input.voice })
      const attachId = randomUUID().replaceAll('-', '').slice(0, 16)
      let ext = input.ext.toLowerCase().slice(0, 10)
      let mime = ext === 'mp3' ? 'audio/mpeg' : input.mime
      let size = input.size
      let image = { width: null as number | null, height: null as number | null }
      let duration: number | null = null
      let content: Buffer | null = null

      if (processing.materialize) {
        content = await import('node:fs/promises').then(fs => fs.readFile(input.path))
        if (processing.transcode) {
          const converted = await transcodeAudio(input.path, ext, content!)
          if (converted) { content = converted; ext = 'mp3'; mime = 'audio/mpeg' }
        }
        size = content!.length
      }
      const transcript = input.voice && transcribe
        ? (await transcribe(owner, { bytes: content ?? await readFile(input.path), mime: mime ?? 'application/octet-stream', ext }))?.trim().slice(0, 8_000)
        : undefined
      if (input.voice && transcribe && !transcript) throw new CoreError('invalid_request', '语音转写失败或未识别到语音，请检查语音模型后重试')
      const kind = input.voice ? 'voice' : classifyChatAttachment(ext)
      const storageKey = input.voice ? `${owner}/.voice/${attachId}.${ext || 'bin'}`
        : chatAttachmentStorageKey(owner, attachId, ext)
      let target: string | null = null
      let ownsTarget = false
      let client: PoolClient | undefined
      try {
        client = await pool.connect()
        await client.query('BEGIN')
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [owner])
        assertChatAttachmentCapacity(await usedBytes(owner, client), size, CHAT_ATTACHMENT_STAGING_BYTES)
        target = await stagingPath(storageRoot, storageKey)
        if (content === null) { await copyStagedFile(input.path, target); ownsTarget = true }
        else {
          const handle = await open(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o600)
          ownsTarget = true
          try { await handle.writeFile(content); await handle.sync() }
          finally { await handle.close() }
        }
        if (kind === 'image') image = await probeImage(target, ext)
        if (input.voice) duration = await probeDuration(target)
        await client.query(`INSERT INTO chat_attachments
          (attach_id,user_id,message_id,storage_key,platform,platform_message_id,attachment_index,name,ext,mime,kind,size,duration,img_width,img_height,state,extra,created_at,attached_at)
          VALUES($1,$2,NULL,$3,'web',NULL,NULL,$4,$5,$6,$7,$8,$9,$10,$11,'draft',$12,CURRENT_TIMESTAMP,NULL)`,
        [attachId, owner, storageKey, input.name, ext, mime, kind, size, duration, image.width, image.height, transcript ? JSON.stringify({ transcript }) : null])
        if (input.generatedFor) await attachGeneratedImage(client, owner, attachId, input.generatedFor)
        await client.query('COMMIT')
        return { attach_id: attachId, name: input.name, ext, size, kind, duration, ...(transcript ? { transcript } : {}), img_width: image.width, img_height: image.height, qq_face: null }
      } catch (error) {
        await client?.query('ROLLBACK').catch(() => undefined)
        if (target && ownsTarget) await rm(target, { force: true }).catch(() => undefined)
        throw error
      } finally { client?.release() }
    },
  }
}

/** PostgreSQL owner/状态事务及与 Python 共享的 storage_key advisory lock；物理字节在行提交后清理。 */
export function createPostgresChatAttachmentDraftDeletePorts(
  pool: Pick<Pool, 'connect'>,
  storageRoot: string,
  options: { strictCleanup?: boolean } = {},
): ChatAttachmentDraftDeletePorts & Pick<ChatAttachmentDraftClearPorts, 'deleteDraftRows'> {
  return {
    async deleteDraftRows(ownerId) {
      const owner = normalizeFileOwnerId(ownerId)
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const deleted = await client.query<{ storage_key: string } & QueryResultRow>(`DELETE FROM chat_attachments
          WHERE user_id=$1 AND state='draft' RETURNING storage_key`, [owner])
        await client.query('COMMIT')
        return deleted.rows.map(row => row.storage_key)
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined)
        throw error
      } finally { client.release() }
    },
    async removeDraft(ownerId, attachmentId) {
      const owner = normalizeFileOwnerId(ownerId)
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const selected = await client.query<DraftAttachmentRow>(`SELECT state,storage_key FROM chat_attachments
          WHERE user_id=$1 AND attach_id=$2 FOR UPDATE`, [owner, attachmentId])
        const row = selected.rows[0]
        if (!row) {
          await client.query('ROLLBACK')
          return null
        }
        if (row.state !== 'draft') {
          await client.query('ROLLBACK')
          return 'already-used'
        }
        const deleted = await client.query(`DELETE FROM chat_attachments
          WHERE user_id=$1 AND attach_id=$2 AND state='draft'`, [owner, attachmentId])
        if (deleted.rowCount !== 1) {
          await client.query('ROLLBACK')
          return 'already-used'
        }
        await client.query('COMMIT')
        return { storageKey: row.storage_key }
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined)
        throw error
      } finally { client.release() }
    },
    async removeUnreferenced(ownerId, storageKey) {
      const owner = normalizeFileOwnerId(ownerId)
      if (!storageKey.startsWith(`${owner}/`)) return false
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`chat-attachment:${owner}:${storageKey}`])
        const referenced = await client.query(`SELECT 1 FROM chat_attachments
          WHERE user_id=$1 AND storage_key=$2 LIMIT 1`, [owner, storageKey])
        const unreferenced = !referenced.rowCount
        if (unreferenced) {
          try { await removeLocalTree(storageRoot, storageKey) } catch {
            // 持久回收队列必须感知失败才能保留重试；既有交互删除仍保持best-effort。
            if(options.strictCleanup)throw new Error('聊天附件物理清理未完成')
          }
        }
        await client.query('COMMIT')
        return unreferenced
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined)
        throw error
      } finally { client.release() }
    },
  }
}
