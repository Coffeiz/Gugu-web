import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createMailOAuth, providers } from '@gugu/email/oauth'
import type { MailOAuthProvider } from '@gugu/email/contracts'
import { MailError } from '@gugu/email/service'

const callbackPath = '/mail/oauth'

export function createDesktopMailOAuth(options: Parameters<typeof createMailOAuth>[0] & {
  openBrowser(url: string): Promise<void>
}) {
  const oauth = createMailOAuth(options)
  let connecting = false

  async function authorize(provider: MailOAuthProvider, email: string, accountId?: string) {
    const flow = oauth.begin(provider, email, accountId)
    const { state } = flow
    if (connecting) throw new MailError(409, '已有邮箱正在授权，请先完成该操作')
    connecting = true
    const config = providers[provider]
    const abort = AbortSignal.timeout(180_000)
    let receive: (code: string | null) => void = () => {}
    const callback = new Promise<string | null>(resolve => { receive = resolve })
    const server = createServer((req, res) => {
      if (req.method !== 'GET' || !req.url?.startsWith(callbackPath + '?')) {
        res.writeHead(404).end()
        return
      }
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.searchParams.get('state') !== state) {
        res.writeHead(404).end()
        return
      }
      const code = url.searchParams.get('code')
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer', Connection: 'close' })
        .end(code ? '授权已返回，请回到咕咕完成邮箱连接。' : '授权未完成，请回到咕咕重试。')
      receive(code)
    })
    const expire = () => receive(null)
    abort.addEventListener('abort', expire, { once: true })
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
      })
      const port = (server.address() as AddressInfo).port
      const redirectUri = `http://${config.redirectHost}:${port}${callbackPath}`
      await options.openBrowser(flow.address(redirectUri))
      const code = await callback
      if (!code) throw new MailError(409, '邮箱授权已取消或超时')
      return await flow.finish(code, redirectUri)
    } finally {
      abort.removeEventListener('abort', expire)
      server.close()
      server.closeAllConnections()
      connecting = false
    }
  }

  return { authorize, accessToken: oauth.accessToken, available: oauth.available, forget: oauth.forget }
}
