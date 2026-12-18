import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Pool, PoolClient } from 'pg'

const heartbeatMs = 30_000
type SessionStreams = {
  owner: string
  responses: Set<ServerResponse>
  timer?: ReturnType<typeof setTimeout>
}

export function createSyncEvents(pool: Pool | null, accounts: { identity(token: string, phase?: 'connect' | 'verify'): Promise<{ user: { id: string }; deviceId?: string | null } | null> } | null,
  requestToken: (request: IncomingMessage) => string | undefined, channel: 'gugu_saas_sync' | 'gugu_webhost_sync' = 'gugu_saas_sync',
  syncAllowed?: (owner: string, request: IncomingMessage, deviceId?: string | null) => Promise<boolean>) {
  const syncChecks = new WeakMap<ServerResponse, () => Promise<boolean>>()
  const notificationOnly = new WeakSet<ServerResponse>()
  const streamsByAccount = new Map<string, Set<ServerResponse>>()
  const streamsBySession = new Map<string, SessionStreams>()
  let listener: PoolClient | undefined
  let opening: Promise<void> | undefined
  let stopped = false

  function closeStreams() {
    for (const session of streamsBySession.values()) clearTimeout(session.timer)
    streamsBySession.clear()
    for (const responses of streamsByAccount.values()) {
      for (const response of responses) response.end()
    }
    streamsByAccount.clear()
  }

  function subscribe(response: ServerResponse, token: string, owner: string) {
    let session = streamsBySession.get(token)
    if (!session) {
      session = { owner, responses: new Set() }
      streamsBySession.set(token, session)
      scheduleValidation(token, session, 1 + Math.floor(Math.random() * heartbeatMs))
    }
    const responses = streamsByAccount.get(owner) ?? new Set<ServerResponse>()
    streamsByAccount.set(owner, responses)
    responses.add(response)
    session.responses.add(response)
    response.once('close', () => {
      responses.delete(response)
      if (!responses.size && streamsByAccount.get(owner) === responses) streamsByAccount.delete(owner)
      session.responses.delete(response)
      if (!session.responses.size && streamsBySession.get(token) === session) {
        clearTimeout(session.timer)
        streamsBySession.delete(token)
      }
    })
  }

  function scheduleValidation(token: string, session: SessionStreams, delay: number) {
    session.timer = setTimeout(async () => {
      let valid = false
      try {
        valid = (await accounts?.identity(token, 'verify'))?.user.id === session.owner
      } catch { /* 复验失败时关闭订阅，由客户端重新连接。 */ }
      if (streamsBySession.get(token) !== session) return
      if (!valid) {
        streamsBySession.delete(token)
        for (const response of session.responses) response.end()
        return
      }
      if (syncAllowed) await Promise.all([...session.responses].map(async response => {
        const check = syncChecks.get(response)
        if (!check) return
        const allowed = await check().catch(() => false)
        if (!allowed) notificationOnly.add(response)
        else if (notificationOnly.delete(response) && !response.destroyed && !response.writableEnded) {
          if (!response.write('data: ready\n\n')) response.destroy()
        }
      }))
      if (streamsBySession.get(token) !== session) return
      for (const response of session.responses) {
        if (!response.destroyed && !response.writableEnded && !response.write(': keepalive\n\n')) response.destroy()
      }
      scheduleValidation(token, session, heartbeatMs)
    }, delay)
    session.timer.unref()
  }

  function deliver(responses: Iterable<ServerResponse>, message: string, systemNotice = false) {
    for (const response of responses) {
      if (!systemNotice && notificationOnly.has(response)) continue
      if (!response.destroyed && !response.writableEnded && !response.write(message)) response.destroy()
    }
  }

  function onNotification({ channel: incomingChannel, payload }: { channel: string; payload?: string }) {
    if (incomingChannel !== channel || !payload) return
    const [owner, kind] = payload.split(':')
    const responses = streamsByAccount.get(owner) ?? []
    if (kind === 'notifications') {
      const message = 'event: notifications\ndata: refresh\n\n'
      if (owner === 'all') {
        for (const subscribers of streamsByAccount.values()) deliver(subscribers, message, true)
      } else deliver(responses, message, true)
    } else if (kind === 'preferences' || kind === 'memory' || kind === 'contacts') {
      deliver(responses, 'event: ' + kind + '\ndata: refresh\n\n')
    } else if (kind === 'projects' || kind === 'workspace') {
      deliver(responses, 'data: ' + kind + '\n\n')
    }
  }

  async function listen() {
    if (!pool || stopped) throw new Error('Sync events unavailable')
    if (listener) return
    if (opening) return opening
    opening = (async () => {
      const client = await pool.connect()
      const onError = (error: Error) => {
        if (listener === client) {
          listener = undefined
          client.release(error)
          closeStreams()
        }
      }
      client.on('error', onError)
      client.on('notification', onNotification)
      try {
        await client.query(channel === 'gugu_saas_sync' ? 'LISTEN gugu_saas_sync' : 'LISTEN gugu_webhost_sync')
        if (stopped) throw new Error('Sync events stopped')
        listener = client
      } catch (error) {
        client.release(error instanceof Error ? error : true)
        throw error
      }
    })()
    try { await opening } finally { opening = undefined }
  }

  return {
    revoke(token: string) {
      const session = streamsBySession.get(token)
      for (const response of session?.responses ?? []) response.end()
    },
    async route(request: IncomingMessage, path: string, response: ServerResponse) {
      if (request.method !== 'GET' || path !== '/api/v1/sync/events') return false
      const token = requestToken(request)
      if (!token || !accounts) { response.writeHead(401).end(); return true }
      try {
        const identity = await accounts.identity(token, 'connect')
        if (!identity) { response.writeHead(401).end(); return true }
        if (syncAllowed) {
          const check = () => syncAllowed(identity.user.id, request, identity.deviceId)
          syncChecks.set(response, check)
          if (!await check().catch(() => false)) notificationOnly.add(response)
        }
        await listen()
        if (response.destroyed) return true
        if (stopped || !listener) { response.writeHead(503).end(); return true }
        response.writeHead(200, {
          'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no',
        })
        subscribe(response, token, identity.user.id)
        response.write('data: ready\n\n')
      } catch {
        if (!response.destroyed) response.writeHead(503).end()
      }
      return true
    },
    stop() {
      stopped = true
      closeStreams()
      const client = listener
      listener = undefined
      client?.release(true)
    },
  }
}
