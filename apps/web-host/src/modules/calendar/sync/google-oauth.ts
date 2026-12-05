import { createHash, randomUUID } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { CoreError, dataContext } from '@gugu/core'
import { createGoogleCalendarOAuth, type GoogleCalendarGrant } from '@gugu/core/calendar'
import { decryptEncryptedString, encryptEncryptedString } from '../../../adapters/security/encrypted-string.js'

const hash = (value: string) => createHash('sha256').update(value).digest('hex')

export function createWebGoogleCalendarOAuth<DB>(options: {
  db: Kysely<DB>
  clientId: string
  clientSecret: string
  redirectUri: string
  secretKey: string
  request(url: URL, init: RequestInit): Promise<Response>
}) {
  const oauth = createGoogleCalendarOAuth(options)
  const seal = (value: string) => encryptEncryptedString(options.secretKey, value)
  const unseal = (value: string) => {
    const plain = decryptEncryptedString(options.secretKey, value)
    if (!value.startsWith('gcm1:') || plain === value) throw new CoreError('invalid_request', '请重新授权 Google 日历')
    return plain
  }

  return {
    async begin(ownerId: string) {
      const owner = dataContext(ownerId).ownerId
      const { url, state, verifier } = oauth.begin()
      await sql`INSERT INTO calendar_sync_oauth_states(owner_id, state_hash, sealed_verifier, expires_at)
        VALUES (${owner}, ${hash(state)}, ${seal(verifier)}, ${new Date(Date.now() + 600_000).toISOString()})
        ON CONFLICT (owner_id) DO UPDATE SET state_hash = excluded.state_hash,
          sealed_verifier = excluded.sealed_verifier, expires_at = excluded.expires_at`.execute(options.db)
      return { authorizationUrl: url.toString() }
    },
    async complete(ownerId: string, state: string, code: string, signal: AbortSignal) {
      const owner = dataContext(ownerId).ownerId
      if (!/^[A-Za-z0-9_-]{43}$/.test(state) || !code || code.length > 4096)
        throw new CoreError('invalid_request', 'Google 日历授权参数无效')
      const { rows } = await sql<{ sealed_verifier: string }>`DELETE FROM calendar_sync_oauth_states
        WHERE owner_id = ${owner} AND state_hash = ${hash(state)} AND expires_at > ${new Date().toISOString()}
        RETURNING sealed_verifier`.execute(options.db)
      if (!rows[0]) throw new CoreError('invalid_request', 'Google 日历授权已失效，请重新发起')
      const grant = await oauth.exchange(code, unseal(rows[0].sealed_verifier), signal)
      if (!grant.refreshToken) throw new CoreError('invalid_request', 'Google 日历未授予离线权限')
      signal.throwIfAborted()
      const id = randomUUID()
      await options.db.transaction().execute(async tx => {
        await sql`INSERT INTO calendar_sync_connections(owner_id, id, provider, label)
          VALUES (${owner}, ${id}, 'google', 'Google Calendar')`.execute(tx)
        await sql`INSERT INTO calendar_sync_credentials(owner_id, connection_id, sealed_grant)
          VALUES (${owner}, ${id}, ${seal(JSON.stringify(grant))})`.execute(tx)
      })
      return { id }
    },
    async token(ownerId: string, connectionId: string, signal: AbortSignal) {
      const owner = dataContext(ownerId).ownerId
      const { rows } = await sql<{ sealed_grant: string }>`SELECT sealed_grant FROM calendar_sync_credentials
        WHERE owner_id = ${owner} AND connection_id = ${connectionId}`.execute(options.db)
      const row = rows[0]
      if (!row) throw new CoreError('not_found', 'Google 日历连接不存在')
      const grant = JSON.parse(unseal(row.sealed_grant)) as GoogleCalendarGrant
      if (grant.expiresAtMs > Date.now() + 60_000) return grant.accessToken
      if (!grant.refreshToken) throw new CoreError('invalid_request', '请重新授权 Google 日历')
      const next = await oauth.refresh(grant.refreshToken, signal)
      const updated = await sql`UPDATE calendar_sync_credentials SET sealed_grant =
        ${seal(JSON.stringify({ ...next, refreshToken: next.refreshToken ?? grant.refreshToken }))}
        WHERE owner_id = ${owner} AND connection_id = ${connectionId} AND sealed_grant = ${row.sealed_grant}
        RETURNING connection_id`.execute(options.db)
      if (!updated.rows.length) throw new CoreError('conflict', 'Google 日历连接已变更，请重试')
      return next.accessToken
    },
  }
}
