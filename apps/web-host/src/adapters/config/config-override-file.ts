import { isDeepStrictEqual } from 'node:util'
import { hasPlainKeys, prepareModelWrite, sealModels, unlockModels } from './model-secrets.js'
import { closeSync, chmodSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type ConfigDocument = Record<string, unknown>

export class MissingConfigOverrideError extends Error {
  constructor() { super('用户运行配置不存在，拒绝创建') }
}

export function resolveConfigOverridePath(env: NodeJS.ProcessEnv): string {
  const configured = env.GUGU_CONFIG_OVERRIDE_FILE?.trim()
  return configured ? resolve(configured) : fileURLToPath(new URL('../../../config.override.json', import.meta.url))
}

export function readConfigOverride(path: string): ConfigDocument {
  return unlockModels(path, readStored(path))
}

function readStored(path: string): ConfigDocument {
  try {
    if (!existsSync(path)) return {}
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    return parsed as ConfigDocument
  } catch {
    throw new Error('用户运行配置文件损坏或格式无效，已拒绝读取和覆盖')
  }
}

function merge(target: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const result = { ...target }
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const current = result[key]
      result[key] = merge(current && typeof current === 'object' && !Array.isArray(current)
        ? current as Record<string, unknown> : {}, value as Record<string, unknown>)
    } else result[key] = value
  }
  return result
}

export interface ConfigOverrideLock {
  withExclusive<T>(path: string, work: () => Promise<T>): Promise<T>
}

/** 文件锁覆盖完整读改写，防止多个 Host 进程相互覆盖配置。 */
export async function updateConfigOverride(path: string, patch: ConfigDocument, lock: ConfigOverrideLock, options: { allowCreate?: boolean } = {}): Promise<ConfigDocument> {
  if (!lock || typeof lock.withExclusive !== 'function') throw new Error('配置跨进程锁不可用')
  return lock.withExclusive(join(dirname(path), `.${basename(path)}.lock`), async () => {
    if (!options.allowCreate && !existsSync(path)) throw new MissingConfigOverrideError()
    const stored = readStored(path)
    const original = unlockModels(path, structuredClone(stored))
    return publish(path, stored, original, merge(original, patch))
  })
}

const modelSections = ['ai', 'voice', 'embedding', 'ai_presets', 'voice_presets']

async function publish(path: string, stored: ConfigDocument, original: ConfigDocument, document: ConfigDocument) {
  if (modelSections.some(name => !isDeepStrictEqual(original[name], document[name]))) {
    await prepareModelWrite(path, hasPlainKeys(document) ? document : original)
    return writeConfigOverrideLocked(path, document, stored)
  }
  // 非模型修改沿用磁盘上的原字段，不触发迁移、换钥或密钥创建。
  const saved = { ...document }
  for (const name of modelSections) if (Object.hasOwn(stored, name)) saved[name] = stored[name]
  return atomicPublish(path, document, saved)
}

export function writeConfigOverrideLocked(path: string, document: ConfigDocument, previous = readStored(path)): ConfigDocument {
  const saved = sealModels(path, document)
  // 旧配置只在显式保存时迁移。先生成可恢复的加密备份，不额外留下明文副本。
  if (hasPlainKeys(previous)) {
    const original = unlockModels(path, previous)
    const backup = sealModels(path, original)
    const copy = path + '.' + Date.now() + '.' + randomUUID() + '.bak'
    writeFileSync(copy, JSON.stringify(backup, null, 2), { mode: 0o600, flag: 'wx', flush: true })
    if (!isDeepStrictEqual(unlockModels(path, readStored(copy)), original)) throw new Error('模型配置备份校验失败')
  }
  return atomicPublish(path, document, saved)
}

function atomicPublish(path: string, document: ConfigDocument, saved: ConfigDocument) {
  const directory = dirname(path)
  const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`
  let fd: number | undefined
  try {
    fd = openSync(temporaryPath, 'wx', 0o600)
    writeFileSync(fd, `${JSON.stringify(saved, null, 2)}\n`, 'utf8')
    fsyncSync(fd)
    if (!isDeepStrictEqual(unlockModels(path, readStored(temporaryPath)), JSON.parse(JSON.stringify(document))))
      throw new Error('配置写入校验失败')
    closeSync(fd)
    fd = undefined
    chmodSync(temporaryPath, 0o600)
    renameSync(temporaryPath, path)
    const dirFd = openSync(directory, 'r')
    try { fsyncSync(dirFd) } finally { closeSync(dirFd) }
  } catch {
    if (fd !== undefined) closeSync(fd)
    try { unlinkSync(temporaryPath) } catch { /* The file may already have been renamed. */ }
    throw new Error('用户运行配置保存失败')
  }
  return document
}

/** 数组资源的读取、业务校验及原子发布在同一文件锁内完成。 */
export async function mutateConfigOverride<T>(path:string,mutate:(document:ConfigDocument)=>T,lock:ConfigOverrideLock,options:{allowCreate?:boolean}={}):Promise<T> {
  if(!lock || typeof lock.withExclusive!=='function')throw new Error('配置跨进程锁不可用')
  return lock.withExclusive(join(dirname(path),`.${basename(path)}.lock`),async()=>{
    if(!options.allowCreate && !existsSync(path))throw new MissingConfigOverrideError()
    const stored = readStored(path)
    const original = unlockModels(path, structuredClone(stored))
    const document = structuredClone(original)
    const result = mutate(document)
    await publish(path, stored, original, document)
    return result
  })
}
