import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { imageGenerationDestination } from '@gugu/core/tools/media-generation'
import { mutateConfigOverride, readConfigOverride, type ConfigDocument } from '../../../adapters/config/config-override-file.js'
import { createPosixConfigFileLock } from '../../../adapters/config/posix-config-lock.js'
import { createConfiguredByokEnvelope } from '../../byok/crypto.js'

const destination = z.object({
  provider: z.enum(['minimax', 'volcengine']),
  base_url: z.string().max(500),
  model: z.string().max(200),
})

function presetTarget(fields: z.infer<typeof destination>) {
  return imageGenerationDestination({ ...fields, api_format: fields.provider === 'minimax' ? 'minimax-image' : 'ark-image' })
}

function normalizedPreset<T extends z.infer<typeof destination>>(fields: T, ctx: z.RefinementCtx) {
  const target = presetTarget(fields)
  if (target) return { ...fields, base_url: target.base_url }
  ctx.addIssue({ code: 'custom', message: '请选择受支持的生图模型及官方接口' })
  return z.NEVER
}
const key = z.string().trim().max(4096).regex(/^[\x21-\x7e]*$/u)
const presetDraft = destination.extend({ api_key: key }).strict().transform(normalizedPreset)
const probeDraft = destination.extend({ preset_id: z.uuid().optional(), api_key: key }).strict().transform(normalizedPreset)
const envelope = z.object({
  ciphertext: z.string(), nonce: z.string(), encryptedDataKey: z.string(), keyVersion: z.number().int(),
})
const presetSchema = destination.extend({ id: z.uuid(), credential: envelope }).transform(normalizedPreset)
const collectionSchema = z.object({ active_id: z.uuid().nullable(), items: z.array(presetSchema) })
type ImagePreset = z.infer<typeof presetSchema>

export class ImagePresetError extends Error {
  constructor(readonly statusCode: number, message: string) { super(message) }
}

export function readImagePresets(document: ConfigDocument) {
  if (document.image_generation_presets === undefined) return { active_id: null, items: [] as ImagePreset[] }
  const decoded = collectionSchema.safeParse(document.image_generation_presets)
  if (!decoded.success) throw new ImagePresetError(500, '生图预设数据无效')
  return decoded.data
}

export function readActiveImagePreset(document: ConfigDocument, id?: string) {
  const collection = readImagePresets(document)
  return collection.items.find(item => item.id === (id ?? collection.active_id))
}

function find(items: ImagePreset[], id: string) {
  const item = items.find(entry => entry.id === id)
  if (!item) throw new ImagePresetError(404, '生图预设不存在')
  return item
}

function summary({ credential: _credential, ...item }: ImagePreset) {
  return { ...item, has_api_key: true }
}

export function createImagePresetStore(path: string, env: NodeJS.ProcessEnv) {
  function mutate(change: (collection: ReturnType<typeof readImagePresets>) => void, options?: { allowCreate?: boolean }) {
    return mutateConfigOverride(path, document => {
      const collection = readImagePresets(document)
      change(collection)
      document.image_generation_presets = collection
      return { active_id: collection.active_id, items: collection.items.map(summary) }
    }, createPosixConfigFileLock(), options)
  }

  async function save(input: unknown, id?: string) {
    const parsed = presetDraft.safeParse(input)
    if (!parsed.success) throw new ImagePresetError(422, '生图预设参数无效')
    const { api_key, ...fields } = parsed.data
    const replacement = api_key ? await encrypt(api_key) : undefined
    return mutate(collection => {
      const saved = id ? find(collection.items, id) : undefined
      if (!replacement && (saved?.provider !== fields.provider || saved.base_url !== fields.base_url))
        throw new ImagePresetError(422, '请为选定的接口地址填写 API Key')
      const credential = replacement ?? saved?.credential
      if (!credential) throw new ImagePresetError(422, '请填写 API Key')
      const next = { ...fields, id: saved?.id ?? randomUUID(), credential }
      if (saved) collection.items[collection.items.indexOf(saved)] = next
      else collection.items.push(next)
    }, { allowCreate: id === undefined })
  }

  async function encrypt(value: string) {
    try { return await createConfiguredByokEnvelope(env).encrypt(value) }
    catch { throw new ImagePresetError(503, '生图预设凭据加密不可用') }
  }

  return {
    list() {
      const collection = readImagePresets(readConfigOverride(path))
      return { active_id: collection.active_id, items: collection.items.map(summary) }
    },
    save,
    activate(id: string | null) {
      return mutate(collection => {
        if (id) find(collection.items, id)
        collection.active_id = id
      })
    },
    remove(id: string) {
      return mutate(collection => {
        find(collection.items, id)
        collection.items = collection.items.filter(item => item.id !== id)
        if (collection.active_id === id) collection.active_id = null
      })
    },
    async probeInput(input: unknown) {
      const parsed = probeDraft.safeParse(input)
      if (!parsed.success) throw new ImagePresetError(422, '生图测试参数无效')
      const { provider, model, base_url, api_key, preset_id } = parsed.data
      let apiKey = api_key
      if (!apiKey && preset_id) {
        const saved = find(readImagePresets(readConfigOverride(path)).items, preset_id)
        if (saved.provider !== provider || saved.base_url !== base_url) throw new ImagePresetError(422, '请为选定的接口地址填写 API Key')
        try { apiKey = await createConfiguredByokEnvelope(env).decrypt(saved.credential) }
        catch { throw new ImagePresetError(422, '凭据无法读取，请重新填写 API Key') }
      }
      if (!apiKey) throw new ImagePresetError(422, '请填写 API Key')
      return { provider, model, baseUrl: base_url, apiKey, apiFormat: provider === 'minimax' ? 'minimax-image' : 'ark-image', capability: 'image_generation' as const }
    },
  }
}
