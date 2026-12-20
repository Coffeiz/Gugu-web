import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import test from 'node:test'
import { createApp } from '../../../../src/app.js'

test('Vite 代理不再提供会话文件授权入口', async () => {
  const app = createApp({ appName: '合成测试', isReady: async () => true })
  const previous = process.env.VITE_API_PROXY_TARGET
  let vite: { close(): Promise<void>; listen(): Promise<void>; httpServer?: { address(): string | { port: number } | null } } | undefined
  try {
    const hostAddress = await app.listen({ host: '127.0.0.1', port: 0 })
    process.env.VITE_API_PROXY_TARGET = hostAddress
    const frontendRoot = resolve(process.cwd(), '../ui')
    const requireFrontend = createRequire(resolve(frontendRoot, 'package.json'))
    const viteModule = requireFrontend('vite') as {
      createServer(options: Record<string, unknown>): Promise<{
        listen(): Promise<void>
        close(): Promise<void>
        httpServer?: { address(): string | { port: number } | null }
      }>
    }
    vite = await viteModule.createServer({
      configFile: resolve(frontendRoot, 'vite.config.ts'),
      root: frontendRoot,
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    })
    await vite.listen()
    const address = vite.httpServer?.address()
    assert.ok(address && typeof address !== 'string')
    const base = `http://127.0.0.1:${address.port}`
    const response = await fetch(`${base}/api/v1/agent/sessions/42/filesystem-authorization/request`, { method: 'POST' })
    assert.equal(response.status, 404)
  } finally {
    if (previous === undefined) delete process.env.VITE_API_PROXY_TARGET
    else process.env.VITE_API_PROXY_TARGET = previous
    await vite?.close()
    await app.close()
  }
})
