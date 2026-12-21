import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import { ADMIN_SHUTDOWN, createPoolErrorTracker } from '../helpers/postgres-pool.js'

class FakePool extends EventEmitter {}

function adminShutdown(): Error {
  return Object.assign(new Error('terminating connection due to administrator command'), { code: ADMIN_SHUTDOWN })
}

test('正常阶段收到管理员终止错误必须让用例失败', async () => {
  const pool = new FakePool()
  const tracker = createPoolErrorTracker()
  tracker.track(pool)
  pool.emit('error', adminShutdown())
  assert.equal(tracker.unexpectedErrors.length, 1)
  await assert.rejects(tracker.finish(), (error: unknown) => {
    assert.ok(error instanceof AggregateError)
    assert.equal(error.errors.length, 1)
    assert.equal((error.errors[0] as { code?: string }).code, ADMIN_SHUTDOWN)
    return true
  })
})

test('清理阶段收到管理员终止错误按预期忽略', async () => {
  const pool = new FakePool()
  const tracker = createPoolErrorTracker()
  tracker.track(pool)
  tracker.beginCleanup()
  pool.emit('error', adminShutdown())
  assert.equal(tracker.unexpectedErrors.length, 0)
  await tracker.finish()
  assert.equal(tracker.phase, 'closed')
})

test('正常阶段收到其他错误必须记录并让用例失败', async () => {
  const pool = new FakePool()
  const tracker = createPoolErrorTracker()
  tracker.track(pool)
  pool.emit('error', new Error('连接被重置'))
  assert.equal(tracker.unexpectedErrors.length, 1)
  await assert.rejects(tracker.finish(), (error: unknown) => {
    assert.ok(error instanceof AggregateError)
    assert.equal(error.errors.length, 1)
    assert.match(error.errors[0]!.message, /连接被重置/)
    return true
  })
})

test('清理阶段收到其他错误同样记录并让用例失败', async () => {
  const pool = new FakePool()
  const tracker = createPoolErrorTracker()
  tracker.track(pool)
  tracker.beginCleanup()
  pool.emit('error', new Error('磁盘写入失败'))
  assert.equal(tracker.unexpectedErrors.length, 1)
  await assert.rejects(tracker.finish(), (error: unknown) => {
    assert.ok(error instanceof AggregateError)
    assert.match(error.errors[0]!.message, /磁盘写入失败/)
    return true
  })
})

test('多个连接池分别判定错误归属', async () => {
  const admin = new FakePool()
  const business = new FakePool()
  const tracker = createPoolErrorTracker()
  tracker.track(admin)
  tracker.track(business)
  tracker.beginCleanup()
  admin.emit('error', adminShutdown())
  business.emit('error', new Error('业务连接池异常'))
  assert.equal(tracker.unexpectedErrors.length, 1)
  assert.match(tracker.unexpectedErrors[0]!.message, /业务连接池异常/)
  await assert.rejects(tracker.finish())
})

test('正常关闭连接池不产生误报', async () => {
  const pool = new FakePool()
  const tracker = createPoolErrorTracker()
  tracker.track(pool)
  tracker.beginCleanup()
  await tracker.finish()
  assert.equal(tracker.unexpectedErrors.length, 0)
})

test('清理阶段出现多个预期错误全部按预期处理', async () => {
  const pool = new FakePool()
  const tracker = createPoolErrorTracker()
  tracker.track(pool)
  tracker.beginCleanup()
  pool.emit('error', adminShutdown())
  pool.emit('error', adminShutdown())
  pool.emit('error', adminShutdown())
  assert.equal(tracker.unexpectedErrors.length, 0)
  await tracker.finish()
})

test('清理步骤自身失败始终算意外错误', async () => {
  const tracker = createPoolErrorTracker()
  tracker.beginCleanup()
  tracker.recordCleanupFailure(new Error('删除隔离库失败'))
  await assert.rejects(tracker.finish(), (error: unknown) => {
    assert.ok(error instanceof AggregateError)
    assert.match(error.errors[0]!.message, /删除隔离库失败/)
    return true
  })
})

test('用例主体失败时保留原始错误', async () => {
  const tracker = createPoolErrorTracker()
  const primary = new Error('断言失败')
  await assert.rejects(tracker.finish(primary), (error: unknown) => {
    assert.equal(error, primary)
    return true
  })
})

test('收集到意外错误时原始错误作为 cause 保留', async () => {
  const pool = new FakePool()
  const tracker = createPoolErrorTracker()
  tracker.track(pool)
  pool.emit('error', new Error('连接被重置'))
  const primary = new Error('断言失败')
  await assert.rejects(tracker.finish(primary), (error: unknown) => {
    assert.ok(error instanceof AggregateError)
    assert.equal(error.cause, primary)
    assert.equal(error.errors.length, 2)
    return true
  })
})
