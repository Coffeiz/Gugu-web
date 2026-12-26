import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { copyFile, link, mkdir, open, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { safeStorage } from 'electron'
import { remoteServerOrigin } from '@gugu/auth/client'
import { remoteSessionSchema, remoteUserSchema, type RemoteSession } from '@gugu/auth/contracts'
import { DesktopError } from '../../core-host.js'

type Encryption = Pick<typeof safeStorage, 'isAsyncEncryptionAvailable' | 'decryptStringAsync' | 'encryptStringAsync'>

const MAGIC = Buffer.from('GUGU_ENC_V1:', 'utf8')
const KEY_FILENAME = '.credential-key'
const inFlightKeys = new Map<string, Promise<Buffer>>()

async function readLocalMasterKey(directory: string): Promise<Buffer> {
  const path = join(directory, KEY_FILENAME)
  const read = async () => {
    const key = Buffer.from((await readFile(path, 'utf8')).trim(), 'base64')
    if (key.length !== 32) throw new Error('本地凭据主密钥无效')
    return key
  }
  try {
    return await read()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const generated = randomBytes(32)
  const temporary = path + '.' + randomUUID()
  await writeFile(temporary, generated.toString('base64') + '\n', { flag: 'wx', mode: 0o600 })
  try {
    // 原子发布且不覆盖并发调用已写入的主密钥。
    await link(temporary, path)
    return generated
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return await read()
    throw error
  } finally {
    await unlink(temporary).catch(() => {})
  }
}

function getLocalMasterKey(directory: string): Promise<Buffer> {
  const existing = inFlightKeys.get(directory)
  if (existing) return existing
  const task = readLocalMasterKey(directory).finally(() => {
    if (inFlightKeys.get(directory) === task) inFlightKeys.delete(directory)
  })
  inFlightKeys.set(directory, task)
  return task
}

function encryptLocal(key: Buffer, aad: string, plaintext: string): Buffer {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(aad, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return Buffer.concat([MAGIC, nonce, ciphertext, cipher.getAuthTag()])
}

function decryptLocal(key: Buffer, aad: string, payload: Buffer): string {
  const body = payload.subarray(MAGIC.length)
  if (body.length < 28) throw new Error('本地凭据密文无效')
  const nonce = body.subarray(0, 12)
  const tag = body.subarray(-16)
  const ciphertext = body.subarray(12, -16)
  const decipher = createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAAD(Buffer.from(aad, 'utf8'))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

/** 统一的桌面端本地加密实现：不依赖系统钥匙串，全平台使用数据目录 0600 主密钥 + AES-256-GCM。 */
export function createLocalDesktopEncryption(directory: string): Encryption {
  return {
    isAsyncEncryptionAvailable: async () => true,
    async encryptStringAsync(plainText: string) {
      const key = await getLocalMasterKey(directory)
      return encryptLocal(key, 'envelope', plainText)
    },
    async decryptStringAsync(buffer: Buffer) {
      if (!buffer.subarray(0, MAGIC.length).equals(MAGIC)) {
        throw new DesktopCredentialDecryptError()
      }
      const key = await getLocalMasterKey(directory)
      try {
        return { result: decryptLocal(key, 'envelope', buffer), shouldReEncrypt: false }
      } catch {
        throw new DesktopCredentialDecryptError()
      }
    },
  }
}

class DesktopCredentialDecryptError extends DesktopError {
  constructor() {
    super('credential_store', '本地凭据无法解密（可能因应用名称或密钥变更），请重新配置或重新登录')
  }
}

export function isDesktopCredentialDecryptError(error: unknown): boolean {
  return error instanceof DesktopCredentialDecryptError
}

/** 写入新凭据前的统一读取恢复策略：仅在确认密文格式或解密/解析失败时备份重置，避免权限错误误删正常数据。 */
export async function readEncryptedStoreOrReset<T>(
  store: { read(): Promise<T | null>; backupAndReset(): Promise<void> },
  fallback: T,
): Promise<T> {
  try {
    return (await store.read()) ?? fallback
  } catch (error) {
    if (!(error instanceof DesktopCredentialDecryptError)) throw error
    await store.backupAndReset()
    return fallback
  }
}

export type EncryptedDesktopStoreOptions = {
  /**
   * 遇到无法解密的旧格式或损坏文件时的恢复策略（必填、无默认值）：
   * - `'throw'`：主凭据（Token / API Key / 登录态），读取时显式报错并提示重新配置，写入前走 readEncryptedStoreOrReset。
   * - `'reset'`：运行态状态/缓存（游标、引用索引、队列、通知快照等），读取时自动备份并重置为 null。
   */
  onUnreadable: 'throw' | 'reset'
}

export function createEncryptedDesktopStore<T>(
  directory: string,
  filename: string,
  _encryption: Encryption,
  parse: (value: unknown) => T,
  options: EncryptedDesktopStoreOptions,
) {
  const path = join(directory, filename)
  const storageError = (reason?: 'decrypt') =>
    reason === 'decrypt'
      ? new DesktopCredentialDecryptError()
      : new DesktopError('credential_store', '无法访问本地凭据存储，请检查数据目录权限后重试')

  async function write(value: T) {
    const pending = path + '.' + randomUUID()
    let created = false
    try {
      const key = await getLocalMasterKey(directory)
      const encrypted = encryptLocal(key, filename, JSON.stringify(value))
      const file = await open(pending, 'wx', 0o600)
      created = true
      try { await file.writeFile(encrypted) } finally { await file.close() }
      await rename(pending, path)
    } catch {
      throw storageError()
    } finally {
      if (created) await rm(pending, { force: true }).catch(() => {})
    }
  }

  // 迁移写入和显式保存共享同一队列，避免并发覆盖。
  let pending: Promise<unknown> = Promise.resolve()
  function enqueue<R>(task: () => Promise<R>): Promise<R> {
    const result = pending.then(task)
    pending = result.catch(() => {})
    return result
  }

  async function backupAndResetInternal() {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    try {
      await copyFile(path, `${path}.${timestamp}.${randomUUID()}.bak`)
      await rm(path, { force: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw storageError()
    }
  }

  return {
    read: () => enqueue(async (): Promise<T | null> => {
      let encrypted: Buffer
      try { encrypted = await readFile(path) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw storageError()
      }
      if (!encrypted.subarray(0, MAGIC.length).equals(MAGIC)) {
        if (options.onUnreadable === 'reset') {
          await backupAndResetInternal()
          return null
        }
        throw storageError('decrypt')
      }
      let key: Buffer
      try { key = await getLocalMasterKey(directory) } catch { throw storageError() }
      try {
        return parse(JSON.parse(decryptLocal(key, filename, encrypted)))
      } catch {
        if (options.onUnreadable === 'reset') {
          await backupAndResetInternal()
          return null
        }
        throw storageError('decrypt')
      }
    }),
    write: (value: T) => enqueue(() => write(value)),
    clear: () => enqueue(async () => {
      try { await rm(path, { force: true }) } catch { throw storageError() }
    }),
    backupAndReset: () => enqueue(backupAndResetInternal),
  }
}

export function createRemoteSessionStore(directory: string, encryption: Encryption & Partial<Pick<typeof safeStorage, 'getSelectedStorageBackend'>>) {
  const store = createEncryptedDesktopStore<RemoteSession>(directory, 'remote-session-v2', encryption, value => {
    const session = remoteSessionSchema.parse(value)
    if (remoteServerOrigin(session.origin) !== session.origin) throw new Error('远程账号地址无效')
    return session
  }, { onUnreadable: 'throw' })
  const profile = createEncryptedDesktopStore(directory, 'remote-profile-v1', encryption, value => {
    const entry = value as { origin?: unknown; user?: unknown } | null
    if (typeof entry?.origin !== 'string') throw new Error('缓存账号地址无效')
    return { origin: remoteServerOrigin(entry.origin), user: remoteUserSchema.parse(entry.user) }
  }, { onUnreadable: 'reset' })
  const customServer = createEncryptedDesktopStore<string>(directory, 'last-custom-server', encryption, value => {
    if (typeof value !== 'string') throw new Error('自定义服务器地址无效')
    return remoteServerOrigin(value)
  }, { onUnreadable: 'reset' })
  // 登录标识属于应用安装，切换工作区和退出后仍可读取。
  function lastLogin(server?: string) {
    const key = server === undefined ? 'cloud' : createHash('sha256').update(remoteServerOrigin(server)).digest('hex')
    return createEncryptedDesktopStore(directory, 'last-login-' + key, encryption, value => {
      if (typeof value !== 'string') throw new Error('上次登录账号无效')
      return value
    }, { onUnreadable: 'reset' })
  }

  function canRememberPassword() {
    return process.platform !== 'linux' || ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6']
      .includes(encryption.getSelectedStorageBackend?.() ?? '')
  }

  function savedPassword(server?: string) {
    const key = server === undefined ? 'cloud' : createHash('sha256').update(remoteServerOrigin(server)).digest('hex')
    return createEncryptedDesktopStore(directory, 'saved-password-' + key, encryption, value => {
      const entry = value as { username?: unknown; password?: unknown } | null
      if (typeof entry?.username !== 'string' || typeof entry.password !== 'string'
        || !entry.password || entry.password.length > 4096) throw new Error('保存的密码无效')
      return { username: entry.username, password: entry.password }
    }, { onUnreadable: 'throw' })
  }

  const listeners = new Set<(session: RemoteSession | null) => void>()
  return {
    read: store.read,
    lastLogin: (server?: string) => lastLogin(server).read().catch(() => null),
    readPassword: (server?: string) => canRememberPassword() ? savedPassword(server).read().catch(() => null) : Promise.resolve(null),
    savePassword: (server: string | undefined, username: string, password?: string) => {
      const credential = savedPassword(server)
      return password && canRememberPassword() ? credential.write({ username, password }) : credential.clear()
    },
    rememberLogin: (server: string | undefined, username: string) => lastLogin(server).write(username),
    async readProfile(session: RemoteSession) {
      const cached = await profile.read().catch(() => null)
      return cached?.origin === session.origin && cached.user.id === session.accountId ? cached.user : undefined
    },
    rememberProfile: (session: RemoteSession, user: import('@gugu/auth/contracts').RemoteUser) =>
      profile.write({ origin: session.origin, user: remoteUserSchema.parse(user) }),

    lastCustomServer: () => customServer.read().catch(() => null),
    rememberCustomServer: (origin: string) => customServer.write(remoteServerOrigin(origin)),
    async write(session: RemoteSession) {
      await store.write(session)
      for (const listener of listeners) listener(session)
    },
    async clear() {
      await store.clear()
      await profile.clear().catch(() => {})
      for (const listener of listeners) listener(null)
    },
    async backupAndReset() {
      await store.backupAndReset()
      await profile.clear().catch(() => {})
      for (const listener of listeners) listener(null)
    },
    onChange(listener: (session: RemoteSession | null) => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
