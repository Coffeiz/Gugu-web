import { createHash, randomUUID } from 'node:crypto'
import { open, readFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { safeStorage } from 'electron'
import { remoteServerOrigin } from '@gugu/auth/client'
import { remoteSessionSchema, remoteUserSchema, type RemoteSession } from '@gugu/auth/contracts'
import { DesktopError } from '../core-host.js'

type Encryption = Pick<typeof safeStorage, 'isAsyncEncryptionAvailable' | 'decryptStringAsync' | 'encryptStringAsync'>

export function createEncryptedDesktopStore<T>(directory: string, filename: string, encryption: Encryption, parse: (value: unknown) => T) {
  const path = join(directory, filename)
  const storageError = () => new DesktopError('credential_store', '无法访问系统凭据存储，请重试')

  async function write(value: T) {
    const pending = path + '.' + randomUUID()
    let created = false
    try {
      if (!await encryption.isAsyncEncryptionAvailable()) throw storageError()
      const encrypted = await encryption.encryptStringAsync(JSON.stringify(value))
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

  // 读取可能触发系统密钥轮换，轮换写入和显式保存共享同一队列。
  let pending: Promise<unknown> = Promise.resolve()
  function enqueue<R>(task: () => Promise<R>): Promise<R> {
    const result = pending.then(task)
    pending = result.catch(() => {})
    return result
  }

  return {
    read: () => enqueue(async (): Promise<T | null> => {
      let encrypted: Buffer
      try { encrypted = await readFile(path) } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw storageError()
      }
      try {
        if (!await encryption.isAsyncEncryptionAvailable()) throw storageError()
        const { result, shouldReEncrypt } = await encryption.decryptStringAsync(encrypted)
        const value = parse(JSON.parse(result))
        if (shouldReEncrypt) await write(value)
        return value
      } catch {
        throw storageError()
      }
    }),
    write: (value: T) => enqueue(() => write(value)),
    clear: () => enqueue(async () => {
      try { await rm(path, { force: true }) } catch { throw storageError() }
    }),
  }
}

export function createRemoteSessionStore(directory: string, encryption: Encryption & Partial<Pick<typeof safeStorage, 'getSelectedStorageBackend'>>) {
  const store = createEncryptedDesktopStore<RemoteSession>(directory, 'remote-session-v2', encryption, value => {
    const session = remoteSessionSchema.parse(value)
    if (remoteServerOrigin(session.origin) !== session.origin) throw new Error('远程账号地址无效')
    return session
  })
  const profile = createEncryptedDesktopStore(directory, 'remote-profile-v1', encryption, value => {
    const entry = value as { origin?: unknown; user?: unknown } | null
    if (typeof entry?.origin !== 'string') throw new Error('缓存账号地址无效')
    return { origin: remoteServerOrigin(entry.origin), user: remoteUserSchema.parse(entry.user) }
  })
  const customServer = createEncryptedDesktopStore<string>(directory, 'last-custom-server', encryption, value => {
    if (typeof value !== 'string') throw new Error('自定义服务器地址无效')
    return remoteServerOrigin(value)
  })
  // 登录标识属于应用安装，切换工作区和退出后仍可读取。
  function lastLogin(server?: string) {
    const key = server === undefined ? 'cloud' : createHash('sha256').update(remoteServerOrigin(server)).digest('hex')
    return createEncryptedDesktopStore(directory, 'last-login-' + key, encryption, value => {
      if (typeof value !== 'string') throw new Error('上次登录账号无效')
      return value
    })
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
    })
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
    onChange(listener: (session: RemoteSession | null) => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
