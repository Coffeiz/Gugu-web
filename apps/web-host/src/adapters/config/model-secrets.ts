import { resolve } from 'node:path'
import { createConfiguredByokEnvelope, decryptByokCredential, encryptByokEnvelope, readModelMasterKeys } from '../../modules/byok/crypto.js'

type Document = Record<string, unknown>
const record = (value: unknown): value is Document => !!value && typeof value === 'object' && !Array.isArray(value)
const hosts = new Map<string, { environment: NodeJS.ProcessEnv; references: number }>()

// 一个配置文件只能属于一套密钥环境，HTTP 与同进程调度 Worker 共用其生命周期。
export function bindModelSecrets(path: string, env: NodeJS.ProcessEnv) {
  const id = resolve(path)
  const environment = Object.fromEntries(Object.entries(env).filter(([key]) =>
    /^(CREDENTIALS_MASTER_KEY(?:_FILE|_VERSION|_PREVIOUS)?|BYOK|BYOK__MASTER_KEY|GUGU_DATA_DIR|XDG_STATE_HOME)$/i.test(key)).sort())
  const slot = hosts.get(id) ?? { environment, references: 0 }
  if (JSON.stringify(slot.environment) !== JSON.stringify(environment)) throw new Error('模型配置密钥环境冲突')
  slot.references++
  hosts.set(id, slot)
  let released = false
  return () => {
    if (!released && --slot.references === 0) hosts.delete(id)
    released = true
  }
}

function entries(document: Document) {
  const items: [string, Document][] = []
  for (const section of ['ai', 'voice', 'embedding']) {
    const row = document[section]
    if (record(row)) items.push([section, row])
  }
  for (const section of ['ai_presets', 'voice_presets']) {
    const group = document[section]
    if (record(group) && Array.isArray(group.items)) {
      for (const item of group.items) if (record(item)) items.push([section, item])
    }
  }
  return items
}

const scope = (section: string, row: Document) =>
  JSON.stringify([section, row.id, row.provider, row.base_url])

export function unlockModels(path: string, document: Document) {
  const sealed = entries(document).filter(([, row]) => Object.hasOwn(row, 'api_key_envelope'))
  if (!sealed.length) return document
  try {
    const keys = readModelMasterKeys(hosts.get(resolve(path))?.environment ?? process.env)
    for (const [section, row] of sealed) {
      const box = row.api_key_envelope
      if (!record(box) || 'api_key' in row || typeof box.ciphertext !== 'string' ||
        typeof box.nonce !== 'string' || typeof box.encryptedDataKey !== 'string' ||
        typeof box.keyVersion !== 'number') throw new Error()
      const data: unknown = JSON.parse(decryptByokCredential({
        encrypted_value: box.ciphertext, nonce: box.nonce, encrypted_data_key: box.encryptedDataKey,
        key_version: box.keyVersion,
      }, version => keys[version] ?? ''))
      if (!record(data) || data.target !== scope(section, row) || typeof data.value !== 'string') throw new Error()
      row.api_key = data.value
      delete row.api_key_envelope
    }
    return document
  } catch { throw new Error('模型凭据无法解密，已拒绝读取和覆盖') }
}

export function hasPlainKeys(document: Document) {
  return entries(document).some(([, row]) => typeof row.api_key === 'string' && !!row.api_key)
}

export async function prepareModelWrite(path: string, document: Document) {
  const host = hosts.get(resolve(path))
  if (!host || !hasPlainKeys(document)) return
  await createConfiguredByokEnvelope(host.environment).ensureCurrentKey()
}

export function sealModels(path: string, document: Document) {
  const host = hosts.get(resolve(path))
  if (!hasPlainKeys(document)) return document
  const env = host?.environment ?? process.env
  const version = Number(env.CREDENTIALS_MASTER_KEY_VERSION ?? 1)
  const key = readModelMasterKeys(env)[version]
  if (!key) throw new Error('模型凭据主密钥不可用，已拒绝保存')
  const saved = structuredClone(document)
  for (const [section, row] of entries(saved)) {
    if (!row.api_key) continue
    if (typeof row.api_key !== 'string') throw new Error('模型凭据格式无效')
    row.api_key_envelope = encryptByokEnvelope(JSON.stringify({ target: scope(section, row), value: row.api_key }), key, version)
    delete row.api_key
  }
  return saved
}
