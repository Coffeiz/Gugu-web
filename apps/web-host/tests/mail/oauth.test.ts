import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import type { MailAccount } from '@gugu/email/contracts'
import type { MailStore } from '@gugu/email/service'
import { createWebMailOAuth } from '../../src/modules/mail/oauth.js'

for (const provider of ['gmail', 'outlook'] as const) test(provider + ' 邮箱仅允许发起账户回调，校验 PKCE、单次使用与并发刷新', async () => {
  const accounts = new Map<string, MailAccount>()
  const store: MailStore = {
    list: async () => [], claimSend: async () => false,
    get: async (owner, id) => accounts.get(owner + id) ?? null,
    async put(owner, account) { accounts.set(owner + account.id, account) },
    async remove(owner, id) { accounts.delete(owner + id) },
  }
  const origin = 'https://mail.example.test'
  const prefix = 'GUGU_' + provider.toUpperCase() + '_OAUTH_CLIENT_'
  let calls = 0, challenge = ''
  const oauth = createWebMailOAuth({ GUGU_MAIL_OAUTH_ORIGIN: origin, [prefix + 'ID']: 'example',
    [prefix + 'SECRET']: 'synthetic' }, store, async (_, init) => {
    calls++
    const body = init?.body as URLSearchParams
    assert.equal(init?.redirect, 'error')
    if (calls === 1) {
      assert.equal(body.get('redirect_uri'), origin + '/mail-oauth.html')
      assert.equal(createHash('sha256').update(body.get('code_verifier')!).digest('base64url'), challenge)
    } else assert.equal(body.get('refresh_token'), 'refresh-1')
    return Response.json({ access_token: 'synthetic', refresh_token: 'refresh-' + calls, expires_in: calls === 1 ? 1 : 3600 })
  })
  const run = (owner: string, input: unknown) => oauth.command(owner, input, {
    async verify(account) { assert.equal(account.email, 'alice@example.test') }, async execute() {},
  }, async () => {})
  const start = await run('a', { action: 'oauthConnect', email: 'alice@example.test', provider })
  assert.ok('address' in start)
  challenge = new URL(start.address).searchParams.get('code_challenge')!
  const finish = { action: 'oauthFinish', state: start.state, code: 'example' }
  await assert.rejects(run('b', finish))
  await assert.rejects(run('a', { ...finish, state: 'x'.repeat(43) }))
  assert.equal(calls, 0)
  const summary = await run('a', finish)
  assert.ok('id' in summary)
  assert.ok(!('oauth' in summary))
  await assert.rejects(run('a', finish))
  const account = await oauth.store.get('a', summary.id)
  assert.ok(account)
  await Promise.all([oauth.accessToken(account), oauth.accessToken(account)])
  assert.equal(calls, 2)
  assert.equal((await store.get('a', summary.id))?.oauth?.refreshToken, 'refresh-2')
  assert.equal(await store.get('b', summary.id), null)
})
