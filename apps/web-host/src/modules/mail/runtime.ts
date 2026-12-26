import { createWebMailOAuth } from './oauth.js'
import { sanitizeEmailHtml } from '@gugu/core/email/smtp-test'
import { resolvePinnedTarget } from '@gugu/model-gateway/node'
import { createCachedMailService } from '@gugu/email/cached-service'
import { createMailReadCache } from '@gugu/email/read-cache'
import { createMailTransport } from '@gugu/email/transport'
import { createWebMailStore, createWebMailCacheStore } from './store.js'

function createRuntime(env: NodeJS.ProcessEnv) {
  const oauth = createWebMailOAuth(env, createWebMailStore(env))
  const { store } = oauth
  const transport = createMailTransport({
    oauthAccessToken: oauth.accessToken,
    sanitizeHtml: sanitizeEmailHtml,
    async resolveAddress(host, port) {
      return (await resolvePinnedTarget(`https://${host}:${port}`, { timeoutMs: 5_000 })).target.address
    },
  })
  const cache = createMailReadCache(createWebMailCacheStore(env))
  return { store, authorize: (owner: string, input: unknown) => oauth.command(owner, input, transport, id => cache.clearAccount(owner, id)), ...createCachedMailService(store, transport, cache) }
}

const runtimes = new WeakMap<NodeJS.ProcessEnv, ReturnType<typeof createRuntime>>()

export function createWebMailRuntime(env: NodeJS.ProcessEnv) {
  const existing = runtimes.get(env)
  if (existing) return existing
  const runtime = createRuntime(env)
  runtimes.set(env, runtime)
  return runtime
}
