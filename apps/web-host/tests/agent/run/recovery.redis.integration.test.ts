import assert from 'node:assert/strict'
import { createRedisStreamCommands } from '../../../src/adapters/cache/redis-stream-commands.js'
import test from 'node:test'
import { createRedisAgentRunRecoveryState } from '../../../src/adapters/cache/redis-events.js'

const redisUrl = process.env.GUGU_WEBUI_TEST_REDIS_URL

test('僵尸快照核验后出现新租约或替换快照时不能删除新 run', { skip: !redisUrl && '需要隔离 Redis' }, async () => {
  const id = 100000000 + Math.floor(Math.random() * 100000000)
  const state = `genstream:state:${id}`, owner = `genstream:owner:${id}`, cancel = `genstream:cancel:${id}`
  const stale = '{"done":false,"owner_run_id":"old"}', fresh = '{"done":false,"owner_run_id":"new"}'
  // 使用与恢复端口一致的 Redis 数据库和认证参数，避免把合成快照写入默认库。
  const client = createRedisStreamCommands(redisUrl!)
  const set = (key: string, value: string) => client.eval("return redis.call('SET',KEYS[1],ARGV[1])", 1, key, value)
  const snapshot = () => client.sendCommand(['GET', state])
  const recovery = createRedisAgentRunRecoveryState(redisUrl!)
  try {
    await set(state, stale)
    const first = await recovery.probe(id)
    assert.equal(first.stale, true)
    await set(owner, 'new')
    assert.equal(await recovery.reapIfStale(id, first.snapshot!), false)
    assert.equal(await snapshot(), stale)
    await client.eval("return redis.call('DEL',KEYS[1])", 1, owner)
    await set(state, fresh)
    assert.equal(await recovery.reapIfStale(id, first.snapshot!), false)
    assert.equal(await snapshot(), fresh)
    assert.equal(await recovery.reapIfStale(id, fresh), true)
    assert.equal(await snapshot(), null)
  } finally {
    try { await client.eval("return redis.call('DEL',unpack(KEYS))", 3, state, owner, cancel) }
    finally { await client.close() }
  }
})
