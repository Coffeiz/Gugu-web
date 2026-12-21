import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { LocalRuntime } from '../../src/runtime/local.js'

const directories: string[] = []
afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

it('LocalRuntime 通过调用方注入的 Worker 入口处理请求', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-worker-entry-'))
  directories.push(directory)
  const workerEntry = join(directory, 'worker.mjs')
  await writeFile(workerEntry, `
    import { parentPort, workerData } from 'node:worker_threads'
    parentPort.postMessage({ event: 'ready', ownerId: '00000000-0000-4000-8000-000000000001', schemaVersion: 'injected' })
    parentPort.on('message', frame => parentPort.postMessage({ id: frame.id, result: {
      method: frame.method, database: workerData.database, initialize: workerData.initialize, exclusive: workerData.exclusive,
      agentRuntimeModule: workerData.agentRuntimeModule,
    } }))
  `)

  const runtime = await LocalRuntime.initialize(join(directory, 'unused.db'), {
    exclusive: true,
    workerEntry,
    agentRuntimeModule: join(directory, 'agent-runtime.mjs'),
  })
  try {
    await expect(runtime.call('adapter.probe')).resolves.toEqual({
      method: 'adapter.probe',
      database: join(directory, 'unused.db'),
      initialize: true,
      exclusive: true,
      agentRuntimeModule: join(directory, 'agent-runtime.mjs'),
    })
  } finally {
    await runtime.close()
  }
})

it('已开始的 IM 收件准备超时可重试，Core 仍能处理后续请求', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-worker-entry-'))
  directories.push(directory)
  const workerEntry = join(directory, 'worker.mjs')
  await writeFile(workerEntry, `
    import { parentPort } from 'node:worker_threads'
    parentPort.postMessage({ event: 'ready', ownerId: '00000000-0000-4000-8000-000000000001', schemaVersion: 'injected' })
    let prepares = 0
    parentPort.on('message', frame => {
      if (frame.method === 'im.inbox.prepare' && ++prepares === 1) {
        Atomics.store(new Int32Array(frame.cancel), 1, 1)
        return
      }
      parentPort.postMessage({ id: frame.id, result: null })
    })
  `)
  const runtime = await LocalRuntime.initialize(join(directory, 'unused.db'), { workerEntry })
  try {
    await expect(runtime.call('im.inbox.prepare', {}, { timeoutMs: 100 })).rejects.toMatchObject({ code: 'busy' })
    await expect(runtime.call('im.inbox.prepare')).resolves.toBeNull()
  } finally {
    await runtime.close()
  }
})

it('执行超时后重开原库，保留已提交数据、回滚未提交事务并保留监听器', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-watchdog-'))
  directories.push(directory)
  const workerEntry = join(directory, 'worker.mjs')
  await writeFile(workerEntry, `
    import { parentPort, workerData } from 'node:worker_threads'
    import { DatabaseSync } from 'node:sqlite'
    const db = new DatabaseSync(workerData.database)
    db.exec('PRAGMA locking_mode = EXCLUSIVE')
    if (workerData.initialize) db.exec('CREATE TABLE records(id INTEGER); INSERT INTO records VALUES (1)')
    parentPort.postMessage({ event: 'ready', ownerId: workerData.ownerId ?? 'fixture', schemaVersion: '1' })
    parentPort.on('message', frame => {
      Atomics.store(new Int32Array(frame.cancel), 1, 1)
      if (frame.method === 'projects.create') {
        db.exec('BEGIN; INSERT INTO records VALUES (2)')
        return
      }
      parentPort.postMessage({ event: 'agent_memory_changed' })
      parentPort.postMessage({ id: frame.id, result: {
        owner: workerData.ownerId, rows: db.prepare('SELECT id FROM records').all(),
        integrity: db.prepare('PRAGMA integrity_check').get().integrity_check,
      } })
    })
  `)
  const timeouts: unknown[][] = []
  const recovered: boolean[] = []
  const runtime = await LocalRuntime.initialize(join(directory, 'core.db'), {
    workerEntry, exclusive: true, autoRecover: true,
    onTimeout: (...args) => timeouts.push(args),
    onRecovery: ok => recovered.push(ok),
  })
  let changes = 0
  runtime.onAgentMemoryChanged(() => changes++)
  try {
    await expect(runtime.call('projects.create', { title: '合成私有数据' }, { timeoutMs: 100 }))
      .rejects.toMatchObject({ code: 'closed' })
    await expect.poll(() => recovered).toEqual([true])
    expect(timeouts).toEqual([['projects.create', 'watchdog_timeout', expect.any(Number)]])
    await expect(runtime.call('projects.list')).resolves.toEqual({ owner: 'fixture', rows: [{ id: 1 }], integrity: 'ok' })
    expect(changes).toBe(1)
  } finally { await runtime.close() }
  expect(recovered).toEqual([true])
})

it('恢复打开的账号不一致时拒绝接管，不重建数据库', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-owner-'))
  directories.push(directory)
  const workerEntry = join(directory, 'worker.mjs')
  await writeFile(workerEntry, `
    import { parentPort, workerData } from 'node:worker_threads'
    parentPort.postMessage({ event: 'ready', ownerId: workerData.initialize ? 'first' : 'other', schemaVersion: '1' })
    parentPort.on('message', () => process.exit(1))
  `)
  const recovered: boolean[] = []
  const runtime = await LocalRuntime.initialize(join(directory, 'core.db'), {
    workerEntry, autoRecover: true, onRecovery: ok => recovered.push(ok),
  })
  try {
    await expect(runtime.call('projects.list')).rejects.toMatchObject({ code: 'closed' })
    await expect.poll(() => recovered).toEqual([false])
    await expect(runtime.call('projects.list')).rejects.toMatchObject({ code: 'closed' })
  } finally { await runtime.close() }
})

it('恢复期间拒绝新请求，关闭时终止未就绪的替代线程', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-recovery-close-'))
  directories.push(directory)
  const workerEntry = join(directory, 'worker.mjs')
  await writeFile(workerEntry, `
    import { parentPort, workerData } from 'node:worker_threads'
    if (workerData.initialize) parentPort.postMessage({ event: 'ready', ownerId: 'fixture', schemaVersion: '1' })
    parentPort.on('message', () => process.exit(1))
  `)
  const recovered: boolean[] = []
  const runtime = await LocalRuntime.initialize(join(directory, 'core.db'), {
    workerEntry, autoRecover: true, onRecovery: ok => recovered.push(ok),
  })
  try {
    await expect(runtime.call('projects.list')).rejects.toMatchObject({ code: 'closed' })
    await expect(runtime.call('projects.list')).rejects.toMatchObject({ code: 'busy' })
  } finally { await runtime.close() }
  expect(recovered).toEqual([])
})

it('短期反复异常退出时封顶，停止自动重启且不重复执行原命令', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-recovery-limit-'))
  directories.push(directory)
  const workerEntry = join(directory, 'worker.mjs')
  await writeFile(workerEntry, `
    import { parentPort } from 'node:worker_threads'
    parentPort.postMessage({ event: 'ready', ownerId: 'fixture', schemaVersion: '1' })
    parentPort.on('message', () => process.exit(1))
  `)
  const recovered: boolean[] = []
  const runtime = await LocalRuntime.initialize(join(directory, 'core.db'), {
    workerEntry, autoRecover: true, onRecovery: ok => recovered.push(ok),
  })
  try {
    for (let attempt = 1; attempt <= 4; attempt++) {
      await expect(runtime.call('projects.list')).rejects.toMatchObject({ code: 'closed' })
      await expect.poll(() => recovered.length).toBe(attempt)
    }
    expect(recovered).toEqual([true, true, true, false])
    await expect(runtime.call('projects.list')).rejects.toMatchObject({ code: 'closed' })
  } finally { await runtime.close() }
})
