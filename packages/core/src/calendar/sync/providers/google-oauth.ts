import { createHash, randomBytes } from 'node:crypto'

const readScopes = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
]

export interface GoogleCalendarGrant {
  accessToken: string
  refreshToken?: string
  expiresAtMs: number
}

/** 宿主须将 state、verifier 与发起授权的用户绑定，回调时一次性消费。 */
export function createGoogleCalendarOAuth(options: {
  clientId: string
  clientSecret?: string
  redirectUri: string
  request(url: URL, init: RequestInit): Promise<Response>
}) {
  function begin() {
    const state = randomBytes(32).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.search = new URLSearchParams({
      client_id: options.clientId,
      redirect_uri: options.redirectUri,
      response_type: 'code',
      scope: readScopes.join(' '),
      access_type: 'offline',
      prompt: 'consent',
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString()
    return { url, state, verifier }
  }

  async function token(fields: Record<string, string>, signal: AbortSignal): Promise<GoogleCalendarGrant> {
    signal.throwIfAborted()
    const body = new URLSearchParams({
      ...fields,
      client_id: options.clientId,
      ...(options.clientSecret ? { client_secret: options.clientSecret } : {}),
    })
    const response = await options.request(new URL('https://oauth2.googleapis.com/token'), {
      signal,
      method: 'POST',
      redirect: 'error',
      body,
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Google 日历授权请求失败（HTTP ${response.status}）`)
    }
    const value: unknown = await response.json()
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Google 日历授权响应无效')
    const data = value as Record<string, unknown>
    if (typeof data.access_token !== 'string' || !data.access_token ||
        typeof data.expires_in !== 'number' || !Number.isSafeInteger(data.expires_in) || data.expires_in <= 0 ||
        data.expires_in > 86_400) throw new Error('Google 日历授权响应无效')
    return {
      accessToken: data.access_token,
      refreshToken: typeof data.refresh_token === 'string' && data.refresh_token ? data.refresh_token : undefined,
      expiresAtMs: Date.now() + data.expires_in * 1_000,
    }
  }

  return {
    begin,
    exchange(code: string, verifier: string, signal: AbortSignal) {
      return token({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: options.redirectUri }, signal)
    },
    refresh(refreshToken: string, signal: AbortSignal) {
      return token({ grant_type: 'refresh_token', refresh_token: refreshToken }, signal)
    },
  }
}
