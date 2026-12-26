import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, watchFile } from 'node:fs'
import { writeFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { installCatalog, type Entry } from './catalog.js'
import { seed } from './seed.js'

const day = 86_400_000
const header = z.object({ schema_version: z.literal('1.0.0'), data_version: z.string().regex(/^\d{8}\.\d+$/) })
const manifest = header.extend({ files: z.array(z.object({ path: z.string(), bytes: z.number().int(), sha256: z.string() })) })
const id = z.string().trim().min(1).max(256)
const limits = z.object({ context: z.number().positive().optional(), output: z.number().positive().optional() }).optional()
const offering = z.object({ provider_id: id, service_id: id, id, type: z.string(), status: z.string(), model_ref: id.optional(), limits })
const model = z.object({
  id, type: z.string(), limits,
  modalities: z.object({ input: z.array(id).optional() }).optional(),
  capabilities: z.object({
    reasoning: z.union([z.boolean(), z.array(z.enum(['none','minimal','low','medium','high','xhigh','max']))]).optional(),
    tool_calling: z.boolean().optional(), structured_output: z.boolean().optional(),
  }).optional(),
})
const cache = z.object({ checked: z.number(), manifest: manifest, models: z.string(), offerings: z.string() })
type Cache = z.infer<typeof cache>

function verified(data: Cache, key: 'models' | 'offerings') {
  const file = data.manifest.files.find(item => item.path === '/v1/' + key + '.json')
  const raw = data[key]
  if (!file || file.bytes !== Buffer.byteLength(raw) || file.sha256 !== 'sha256:' + createHash('sha256').update(raw).digest('hex'))
    throw new Error('ProviderList 文件校验失败')
  const body: unknown = JSON.parse(raw)
  if (header.parse(body).data_version !== data.manifest.data_version) throw new Error('ProviderList 版本不一致')
  return body
}

const chats = z.array(z.looseObject({ type: z.string().optional() })).transform(rows => rows.filter(row => row.type === 'chat'))

export function project(data: Cache): Entry[] {
  const models = header.extend({ models: chats.pipe(z.array(model).nonempty()) }).parse(verified(data, 'models')).models
  const items = header.extend({ items: chats.pipe(z.array(offering).nonempty()) }).parse(verified(data, 'offerings')).items
  const canonical = new Map(models.filter(m => m.type === 'chat').map(m => [m.id, m]))
  const groups = new Set(seed.map(e => e.provider + '/' + e.service))
  const entries = new Map(seed.map(e => [e.provider + '/' + e.service + '/' + e.id, e]))
  let matched = 0
  for (const item of items) {
    const group = item.provider_id + '/' + item.service_id
    if (!groups.has(group) || item.type !== 'chat') continue
    const key = group + '/' + item.id
    if (item.status !== 'active') { entries.delete(key); continue }
    matched++
    const previous = entries.get(key)
    const ref = item.model_ref ?? previous?.ref ?? ''
    const m = canonical.get(ref)
    const c = m?.capabilities
    const base = previous?.ref === ref ? previous : undefined
    entries.set(key, {
      provider: item.provider_id, service: item.service_id, id: item.id, ref,
      context: item.limits?.context ?? m?.limits?.context ?? base?.context,
      output: item.limits?.output ?? m?.limits?.output ?? base?.output,
      input: m?.modalities?.input ?? base?.input, reasoning: c?.reasoning ?? base?.reasoning,
      tools: c?.tool_calling ?? base?.tools, structured: c?.structured_output ?? base?.structured,
    })
  }
  if (!matched || !canonical.size) throw new Error('ProviderList 缺少聊天模型')
  return [...entries.values()]
}

async function download(key: 'manifest' | 'models' | 'offerings') {
  const response = await fetch('https://providerlist.dev/v1/' + key + '.json', { redirect: 'error', signal: AbortSignal.timeout(12000) })
  if (!response.ok || !response.body) throw new Error('ProviderList 不可用')
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > 8 * 1024 * 1024) throw new Error('ProviderList 文件过大')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function loadCache(file: string) {
  try {
    const saved = cache.parse(JSON.parse(readFileSync(file, 'utf8')))
    installCatalog(project(saved))
    return saved
  } catch { return undefined }
}

// 独立执行进程只读主进程已验证并原子替换的缓存，不自行联网。
export function followProviderList(directory: string) {
  const file = join(directory, 'providerlist-v1.json')
  loadCache(file)
  watchFile(file, { persistent: false, interval: 2000 }, () => loadCache(file))
}

export function startProviderList(directory: string) {
  const file = join(directory, 'providerlist-v1.json')
  let current = loadCache(file)
  async function refresh() {
    const next = manifest.parse(JSON.parse(await download('manifest')))
    if (current && next.data_version < current.manifest.data_version) return
    const [models, offerings] = current && next.data_version === current.manifest.data_version
      ? [current.models, current.offerings] : await Promise.all([download('models'), download('offerings')])
    const saved = { manifest: next, checked: Date.now(), models, offerings }
    const entries = project(saved)
    const temp = file + '.' + randomUUID()
    try {
      await writeFile(temp, JSON.stringify(saved), { flag: 'wx' })
      await rename(temp, file)
    } finally { await rm(temp, { force: true }) }
    current = saved
    installCatalog(entries)
  }
  function schedule(delay: number) {
    setTimeout(() => {
      void refresh().catch(() => { /* 网络或校验失败，保留已校验目录。 */ }).finally(() => schedule(day))
    }, delay).unref()
  }
  schedule(Math.min(day, Math.max(0, (current?.checked ?? 0) + day - Date.now())))
}
