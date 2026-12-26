import { DesktopError } from '../../../core-host.js'
import { bindRemoteSession } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'

function sameAccount(session: RemoteSession, latest: RemoteSession | null) {
  return latest?.origin === session.origin && latest.accountId === session.accountId && latest.token === session.token
}

// 远端响应可能来自代理，错误正文不直接交给 Agent。
function imageFailure(status: number, message: unknown) {
  if (status === 401 || status === 403) return '咕咕云登录已失效或未授权生图'
  if (status === 402) return '咕咕云余额不足'
  if (status === 429) return '咕咕云生图繁忙，请稍后再试'
  if (status === 409 && message === '咕咕云生图预设已变化，请重新确认') return message
  if (status === 409 || message === '生图结果待核查，本次不会重复提交') return '生图结果待核查，请勿重复提交'
  if (status === 502) return '咕咕云未能获取生成的图片，请检查上游服务或网络'
  return '咕咕云生图请求失败'
}

export function createDesktopCloudImage(sessions: { read(): Promise<RemoteSession | null> }, fetchRemote: typeof fetch) {
  const bind = bindRemoteSession(fetchRemote)
  const path = '/api/v1/desktop/image'
  async function current() {
    const session = await sessions.read()
    return session
  }
  return {
    async configuration(signal?: AbortSignal) {
      const session = await current()
      const send = session && bind(session)
      if (!send) return null
      const sameSession = async () => sameAccount(session, await current())
      // 工具目录在本轮启动时固定。仅对配置读取的瞬时故障重试一次。
      for (const timeout of [3000, 5000]) {
        signal?.throwIfAborted()
        const deadline = AbortSignal.timeout(timeout)
        const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline
        try {
          const response = await send(path, { signal: requestSignal })
          if (response.ok) {
            const config = await response.json()
            if (session?.provider === 'self-hosted') {
              if (!await sameSession() || config.available !== true || typeof config.version !== 'string'
                || !['volcengine','minimax'].includes(config.provider) || typeof config.model !== 'string') return null
              return { managed: true, selfHosted: true, version: config.version, provider: config.provider, model: config.model }
            }
            if (!await sameSession() || config.available !== true || typeof config.version !== 'string'
              || typeof config.priceCny !== 'string' || !/^\d{1,4}(?:\.\d{1,6})?$/.test(config.priceCny)) return null
            return { managed: true, version: config.version, priceCny: config.priceCny }
          }
          await response.body?.cancel()
          if (![408, 502, 503, 504].includes(response.status)) return null
        } catch (error) {
          signal?.throwIfAborted()
          if (!deadline.aborted && !(error instanceof TypeError)) throw error
        }
        if (!await sameSession()) return null
      }
      return null
    },
    async generate(body: Record<string, unknown>, signal?: AbortSignal) {
      const session = await current()
      const send = session && bind(session)
      if (!send) throw new DesktopError('invalid_request', '请先登录咕咕云')
      const request: RequestInit = {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
      }
      // 连接或响应体中断时只凭原请求 ID 读取回执，不能换 ID 再次计费。
      for (let attempt = 0; ; attempt++) {
        signal?.throwIfAborted()
        try {
          const response = await send(path + '/generate', request)
          const result = await response.json()
          if (!sameAccount(session, await current())) throw new DesktopError('conflict', '咕咕云账号已切换')
          if (!response.ok && session?.provider === 'self-hosted') throw new DesktopError('invalid_request','服务器生图失败，请检查预设和权限')
          if (!response.ok) throw new DesktopError('invalid_request', imageFailure(response.status, result?.error?.message))
          return result
        } catch (error) {
          signal?.throwIfAborted()
          if (error instanceof DesktopError) throw error
          if (!sameAccount(session, await current())) throw new DesktopError('conflict', '咕咕云账号已切换')
          if (session?.provider === 'self-hosted' || attempt || !(error instanceof TypeError || error instanceof SyntaxError))
            throw new DesktopError('invalid_request', '远程图片传输中断，结果待核查，请勿重复提交')
        }
      }
    },
  }
}
