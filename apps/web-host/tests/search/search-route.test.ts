import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../../src/app.js'
import { signedUserToken } from '../helpers/auth.js'
import {
  GLOBAL_SEARCH_TYPES,
  normalizeGlobalSearchQueries,
  parseGlobalSearchQuery,
} from '@gugu/search'

test('global search normalizes repeated keywords with the limits and AND/OR fallback', () => {
  assert.deepEqual(normalizeGlobalSearchQueries('', ['部署', ' 部署 ', '上线']), ['部署', '上线'])
  assert.deepEqual(normalizeGlobalSearchQueries('旧入口', []), ['旧入口'])
  assert.equal(normalizeGlobalSearchQueries('', ['x'.repeat(70)])[0]?.length, 64)
  assert.deepEqual(normalizeGlobalSearchQueries('', [`${'x'.repeat(63)}🙂尾`]), [`${'x'.repeat(63)}🙂`])
  assert.equal(normalizeGlobalSearchQueries('', Array.from({ length: 10 }, (_, index) => `q${index}`)).length, 8)
  assert.deepEqual(parseGlobalSearchQuery({ mode: 'unexpected' }), {
    q: '', queries: [], mode: 'OR', perType: 6, types: null,
  })
})

test('global search route requires authentication and forwards owner plus normalized filters', async () => {
  const secret = 'synthetic-search-secret'
  const ownerId = '9e51a4bf-07e1-4db8-9050-54a8c7356e8d'
  const calls: unknown[][] = []
  const app = createApp({
    appName: 'Gugu global search test',
    isReady: async () => true,
    userAuth: {
      secret,
      async lookupUser(id) {
        return {
          id, username: 'synthetic-user', displayName: null, email: 'synthetic@example.test',
          avatarUrl: null, createdAt: null, timezone: null, emailSubscribed: false,
          imChannels: [], isActive: true, securityVersion: 1,
        }
      },
    },
    async *streamFiles(user, query, references) {
      assert.equal(user, ownerId)
      assert.deepEqual(query.queries, ['测试'])
      assert.equal(references, true)
      yield { items: [], scanned: 10, done: false, partial: false }
      yield { items: [], scanned: 20, done: true, partial: true }
    },
    globalSearch: {
      availableTypes: GLOBAL_SEARCH_TYPES, missingTypes: [],
      async search(ownerId, query) {
        calls.push([ownerId, query])
        return { query: query.q, queries: query.queries, mode: query.mode, total: 0, groups: [] }
      },
    },
  })
  try {
    const unauthorized = await app.inject({ method: 'GET', url: '/api/v1/search?queries=部署' })
    assert.equal(unauthorized.statusCode, 401)
    assert.equal((await app.inject({ url: '/api/v1/search/files' })).statusCode, 401)
    const stream = await app.inject({
      url: '/api/v1/search/files?queries=测试',
      headers: { authorization: `Bearer ${signedUserToken(secret, ownerId)}`, 'x-search-references': '1' },
    })
    assert.match(String(stream.headers['content-type']), /ndjson/)
    assert.deepEqual(stream.body.trim().split('\n').map(line => JSON.parse(line).scanned), [10, 20])

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/search?mode=AND&per_type=12&types=file&types=note&queries=%E9%83%A8%E7%BD%B2&queries=%E4%B8%8A%E7%BA%BF',
      headers: { authorization: `Bearer ${signedUserToken(secret, ownerId)}` },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(calls, [[ ownerId, {
      q: '', queries: ['部署', '上线'], mode: 'AND', perType: 12, types: ['file', 'note'],
    } ]])
  } finally {
    await app.close()
  }
})

test('global search rejects malformed pagination before calling persistence', async () => {
  assert.throws(() => parseGlobalSearchQuery({ per_type: '201' }), /per_type/)
  assert.throws(() => parseGlobalSearchQuery({ per_type: '1.5' }), /per_type/)
  assert.throws(() => parseGlobalSearchQuery({ queries: ['ok', 12] }), /搜索关键词/)
})

test('浏览器收到首批后断开连接会取消宿主遍历', { timeout: 5000 }, async () => {
  const { default: Fastify } = await import('fastify')
  const { registerGlobalSearchRoute } = await import('../../src/modules/search/search.js')
  const app = Fastify()
  let cancelled!: () => void
  const stopped = new Promise<void>(resolve => { cancelled = resolve })
  registerGlobalSearchRoute(app, {
    requireUser: async () => {},
    ownerIdFromRequest: () => 'synthetic',
    operations: { availableTypes: [], missingTypes: [], async search() { throw new Error('不应触发业务搜索') } },
    async *streamFiles(_, _query, _refs, signal) {
      signal.addEventListener('abort', cancelled, { once: true })
      yield { items: [], scanned: 1, done: false, partial: false }
      await stopped
    },
  })
  const controller = new AbortController()
  try {
    const url = await app.listen({ host: '127.0.0.1', port: 0 })
    const response = await fetch(url + '/api/v1/search/files?q=test', { signal: controller.signal })
    const first = await response.body!.getReader().read()
    assert.equal(JSON.parse(new TextDecoder().decode(first.value)).done, false)
    controller.abort()
    await stopped
  } finally {
    controller.abort()
    await app.close()
  }
})
