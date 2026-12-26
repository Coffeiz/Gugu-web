import { mailOAuthCommand, summarizeMailAccount, type MailAccount } from '@gugu/email/contracts'
import { createMailOAuth } from '@gugu/email/oauth'
import { MailError, type MailStore, type MailTransport } from '@gugu/email/service'
import { z } from 'zod'

const callback = z.object({ action: z.literal('oauthFinish'), state: z.string().length(43), code: z.string().min(1).max(8192) }).strict()

export function createWebMailOAuth(env: NodeJS.ProcessEnv, storage: MailStore, request = fetch) {
  const origin = env.GUGU_MAIL_OAUTH_ORIGIN?.trim()
  const url = origin && URL.canParse(origin) ? new URL(origin) : null
  const redirect = url && url.origin === origin && url.protocol === 'https:' ? origin + '/mail-oauth.html' : ''
  const owners = new WeakMap<object, string>()
  const writes = new Map<string, Promise<void>>()
  async function exclusive(owner: string, task: () => Promise<void>) {
    const next = (writes.get(owner) ?? Promise.resolve()).catch(() => {}).then(task)
    writes.set(owner, next)
    try { await next } finally { if (writes.get(owner) === next) writes.delete(owner) }
  }
  const clients: Parameters<typeof createMailOAuth>[0]['clients'] = {}
  for (const provider of ['gmail', 'outlook'] as const) {
    const prefix = 'GUGU_' + provider.toUpperCase() + '_OAUTH_CLIENT_'
    const id = env[prefix + 'ID']?.trim(), secret = env[prefix + 'SECRET']?.trim()
    if (redirect && id && secret) clients[provider] = { id, secret }
  }
  const oauth = createMailOAuth({
    clients, fetch: request,
    async updateCredential(id, previous, refreshToken) {
      const owner = owners.get(previous)
      if (!owner) throw new MailError(409, '邮箱连接已变化')
      await exclusive(owner, async () => {
        const account = await storage.get(owner, id)
        if (account?.oauth?.credentialId !== previous.credentialId || account.oauth.refreshToken !== previous.refreshToken)
          throw new MailError(409, '邮箱连接已变化')
        await storage.put(owner, { ...account, oauth: { ...previous, refreshToken } })
      })
    },
  })
  const store: MailStore = {
    ...storage,
    async get(owner, id) {
      const item = await storage.get(owner, id)
      if (item?.oauth) owners.set(item.oauth, owner)
      return item
    },
    put: (owner, account) => exclusive(owner, () => storage.put(owner, account)),
    remove: (owner, id) => exclusive(owner, async () => {
      const previous = await storage.get(owner, id)
      await storage.remove(owner, id)
      oauth.forget(previous)
    }),
  }
  type Pending = { flow: ReturnType<typeof oauth.begin>; previous: MailAccount | null; expires: number }
  const pending = new Map<string, Pending>()
  async function command(owner: string, input: unknown, transport: MailTransport, clear: (id: string) => Promise<void>) {
    const parsed = mailOAuthCommand.safeParse(input)
    if (parsed.success) {
      const data = parsed.data
      if (data.action === 'oauthProviders') return oauth.available()
      const previous = data.accountId ? await store.get(owner, data.accountId) : null
      if (data.accountId && (previous?.oauth?.provider !== data.provider || previous.email.toLowerCase() !== data.email.toLowerCase()))
        throw new MailError(409, '请使用原邮箱重新授权')
      const flow = oauth.begin(data.provider, previous?.email ?? data.email, data.accountId)
      if (pending.size >= 1024 && !pending.has(owner)) throw new MailError(409, '请稍后再授权')
      pending.set(owner, { flow, previous, expires: Date.now() + 180000 })
      setTimeout(() => {
        if (pending.get(owner)?.flow.state === flow.state) pending.delete(owner)
      }, 180000).unref()
      return { address: flow.address(redirect), state: flow.state }
    }
    const result = callback.safeParse(input)
    const active = pending.get(owner)
    if (!result.success || !active || active.expires <= Date.now() || result.data.state !== active.flow.state)
      throw new MailError(409, '邮箱授权已失效，请重新连接')
    pending.delete(owner)
    const { previous } = active
    const account = await active.flow.finish(result.data.code, redirect)
    try {
      if (previous) {
        account.displayName = previous.displayName
        account.senderName = previous.senderName
        account.receiveOnly = previous.receiveOnly
      }
      await transport.verify(account)
      await exclusive(owner, async () => {
        if (previous) {
          if ((await storage.get(owner, previous.id))?.oauth?.credentialId !== previous.oauth?.credentialId)
            throw new MailError(409, '邮箱连接已变化')
        } else {
          const items = await storage.list(owner)
          if (items.length >= 12) throw new MailError(409, '最多可连接 12 个邮箱')
          if (items.some(item => item.email.toLowerCase() === account.email.toLowerCase()))
            throw new MailError(409, '此邮箱已经连接')
        }
        await storage.put(owner, account)
      })
    } catch (error) {
      oauth.forget(account)
      throw error
    }
    oauth.forget(previous)
    if (previous) {
      transport.forgetImap?.(previous.id)
      await clear(previous.id)
    }
    return summarizeMailAccount(account)
  }
  return { store, command, accessToken: oauth.accessToken }
}
