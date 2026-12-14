import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { link, lstat, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { openLocalFile } from '@gugu/fs/node'
import { sql, type Transaction } from 'kysely'
import { z } from 'zod'
import { parseSkillDocument, skillBundleDirectory, type SkillStorageSource } from '../agent/skills/bundle.js'
import { moveSkillPackageToNewDirectory } from '../agent/skills/package-move.js'
import { ensureSkillDirectory } from '../agent/skills/safe-directory.js'
import { CoreError } from '../contracts/index.js'
import { databaseTime } from '../data/codec.js'
import type { Database } from '../data/schema.js'
import type { DesktopArchiveAssets, PortableRecord } from './desktop-preflight.js'

export interface DesktopImportStorage { attachmentRoot?: string; skillRoot?: string }
export type ImportFileRollback = Array<() => Promise<void>>

const supportedKinds = new Set(['image', 'audio', 'video', 'text', 'binary', 'file', 'voice'])
const attachment = z.object({
  name: z.string().min(1).max(255).regex(/^[^/\\\p{Cc}]+$/u),
  ext: z.string().max(20).regex(/^[a-z0-9_-]*$/iu),
  mime: z.string().max(255).regex(/^[^\p{Cc}]+$/u).nullish(),
  kind: z.string().min(1).max(32),
  size: z.number().int().nonnegative(),
  duration: z.number().nonnegative().nullish(),
  img_width: z.number().int().nonnegative().nullish(),
  img_height: z.number().int().nonnegative().nullish(),
  state: z.enum(['draft', 'attached']),
  attached_at: z.string().nullish(),
  extra: z.object({ transcript: z.string().max(8000).optional(), quoted: z.boolean().optional() }).nullish(),
  asset: z.object({
    path: z.literal('assets/chat/chat_attachment.bin'),
    offset: z.number().int().nonnegative(),
    size: z.number().int().nonnegative(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  }),
})

async function present(path: string) {
  try { return await lstat(path) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

export async function restoreArchiveAttachment(options: {
  tx: Transaction<Database>; owner: string; record: PortableRecord; created: string; attachId: string;
  messageId: number | null; assets: DesktopArchiveAssets; root: string; applying: boolean;
  rollback: ImportFileRollback; signal?: AbortSignal;
}) {
  const { tx, owner, record, created, attachId, messageId, assets, root, applying, rollback, signal } = options
  const parsed = attachment.safeParse(record.fields)
  if (!parsed.success || parsed.data.asset.size !== parsed.data.size || (parsed.data.state === 'attached') !== (messageId !== null))
    throw new CoreError('invalid_request', '归档附件元数据无效')
  const { name, ext, mime, kind, size, duration, img_width, img_height, state, attached_at, asset, extra } = parsed.data
  const storageKey = '.chat_attachments/' + attachId
  const hash = createHash('sha256')
  let written = 0
  async function* bytes() {
    for await (const chunk of assets.readAttachment(asset.offset, size)) {
      signal?.throwIfAborted()
      written += chunk.byteLength
      hash.update(chunk)
      yield chunk
    }
    if (written !== size || hash.digest('hex') !== asset.sha256)
      throw new CoreError('invalid_request', '归档附件校验失败')
  }

  // 即使目标端不支持，也必须校验原始范围和摘要，不能把损坏当作跳过。
  if (!supportedKinds.has(kind) || ext.length > 16) {
    for await (const _ of bytes()) { /* 不落盘 */ }
    return null
  }

  if (applying) {
    const directory = await ensureSkillDirectory(root, join(root, '.chat_attachments'))
    const stage = await mkdtemp(join(directory, '.archive-'))
    const target = join(directory, attachId)
    try {
      const file = join(stage, 'content')
      await pipeline(bytes(), createWriteStream(file, { flags: 'wx', mode: 0o600 }), { signal })
      signal?.throwIfAborted()
      try {
        await link(file, target)
        rollback.push(() => rm(target))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        // 进程中断后可能已发布文件而事务未提交。仅复用内容相同的残留文件。
        const prior = await openLocalFile(directory, attachId)
        if (!prior) throw new CoreError('conflict', '目标附件不可用')
        try {
          const digest = createHash('sha256')
          for await (const chunk of prior.handle.createReadStream({ autoClose: false, signal })) digest.update(chunk)
          if (prior.size !== size || digest.digest('hex') !== asset.sha256)
            throw new CoreError('conflict', '目标附件已存在且内容不同')
        } finally { await prior.handle.close() }
      }
    } finally { await rm(stage, { recursive: true, force: true }) }
  } else {
    for await (const _ of bytes()) { /* 预检仅验证归档内容。 */ }
  }

  const card = {
    attach_id: attachId, name, ext, mime: mime ?? null, kind, size_bytes: size, upload: true,
    duration: duration ?? null, img_width: img_width ?? null, img_height: img_height ?? null,
    ...extra,
  }
  await sql`INSERT INTO chat_attachments
    (user_id,attach_id,message_id,storage_key,name,ext,mime,kind,size,duration,img_width,img_height,state,extra,created_at,attached_at)
    VALUES(${owner},${attachId},${messageId},${storageKey},${name},${ext},${mime ?? null},
      ${kind},${size},${duration ?? null},${img_width ?? null},${img_height ?? null},${state},
      ${extra ? JSON.stringify(extra) : null},${created},${state === 'attached' ? attached_at ? databaseTime(attached_at, 'sqlite') : created : null})`.execute(tx)
  if (messageId !== null) {
    await sql`UPDATE conversation_messages SET files=json_insert(COALESCE(files,'[]'),'$[#]',json(${JSON.stringify(card)}))
      WHERE id=${messageId} AND session_id IN (SELECT id FROM conversation_sessions WHERE user_id=${owner})`.execute(tx)
  }
  return card
}

export async function restoreArchiveSkills(
  assets: DesktopArchiveAssets, ownerId: string, root: string | undefined, applying: boolean,
  rollback: ImportFileRollback, signal?: AbortSignal,
) {
  const packages = new Map<string, { source: SkillStorageSource; slug: string; normalizedPaths: Set<string>; files: Map<string, {
    size: number; read(): AsyncIterable<Uint8Array>
  }> }>()
  for (const entry of assets.skills()) {
    const [, , source, slug, ...encoded] = entry.path.split('/')
    const parts = encoded.map(part => {
      let decoded: string
      try { decoded = decodeURIComponent(part) }
      catch { throw new CoreError('invalid_request', '归档技能路径无效') }
      if (!decoded || decoded === '.' || decoded === '..' || /[/\\:\p{Cc}]/u.test(decoded)
        || /[. ]$/u.test(decoded) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(decoded)
        || decoded === '.git' || /^\.env(?:\.|$)/iu.test(decoded))
        throw new CoreError('invalid_request', '归档技能路径无效')
      return decoded
    })
    const key = source + '/' + slug
    const bundle = packages.get(key) ?? { source: source as SkillStorageSource, slug: slug!, normalizedPaths: new Set<string>(), files: new Map() }
    const relative = parts.join('/')
    const keyPath = relative.normalize('NFC').toLowerCase()
    if (bundle.normalizedPaths.has(keyPath))
      throw new CoreError('invalid_request', '归档技能包含重复文件')
    bundle.normalizedPaths.add(keyPath)
    bundle.files.set(relative, entry)
    packages.set(key, bundle)
  }

  let added = 0
  let skipped = 0
  if (packages.size && !root) throw new CoreError('storage_error', '桌面技能目录不可用')
  for (const bundle of packages.values()) {
    signal?.throwIfAborted()
    const destination = skillBundleDirectory(root!, ownerId, bundle.source, bundle.slug)
    const document = bundle.files.get('SKILL.md')
    if (!document || document.size > 256 * 1024) throw new CoreError('invalid_request', '归档技能缺少有效的 SKILL.md')
    const chunks: Buffer[] = []
    for await (const chunk of document.read()) chunks.push(Buffer.from(chunk))
    parseSkillDocument(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
    for (const path of bundle.normalizedPaths) {
      for (let slash = path.indexOf('/'); slash >= 0; slash = path.indexOf('/', slash + 1))
        if (bundle.normalizedPaths.has(path.slice(0, slash))) throw new CoreError('invalid_request', '归档技能目录结构无效')
    }
    if (await present(destination)) { skipped++; continue }
    if (applying) {
      const parent = await ensureSkillDirectory(root!, dirname(destination))
      const target = join(parent, bundle.slug)
      const stage = await mkdtemp(join(parent, '.archive-'))
      try {
        for (const [path, entry] of bundle.files) {
          const file = join(stage, ...path.split('/'))
          await mkdir(dirname(file), { recursive: true, mode: 0o700 })
          await pipeline(entry.read(), createWriteStream(file, { flags: 'wx', mode: 0o600 }), { signal })
        }
        signal?.throwIfAborted()
        await moveSkillPackageToNewDirectory(stage, target)
        rollback.push(() => rm(target, { recursive: true }))
      } finally { await rm(stage, { recursive: true, force: true }) }
    }
    added++
  }
  return { added, skipped }
}
