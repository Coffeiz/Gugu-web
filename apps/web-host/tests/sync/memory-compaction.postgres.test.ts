import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import SQLite from 'better-sqlite3'
import { createPostgresKysely } from '@gugu/database/postgres/kysely'
import { createSqliteKysely } from '@gugu/database/sqlite/kysely'
import { createMemoryHistoryStore, installMemoryHistory } from '@gugu/sync/memory/history'
import { createNativeMemoryHistory, installNativeMemoryHistory } from '@gugu/sync/memory/native-history'
import { syncMemoryHistory, type MemoryHistoryProgress, type MemorySummaryChange } from '@gugu/sync/memory/history-replica'
import { createMemoryCompactionDispatch } from '@gugu/sync/memory/dispatch'
import { Pool } from 'pg'
import fastify from 'fastify'
import { registerMemorySyncRoutes } from '../../src/modules/sync/memory.js'
import { createSyncEvents } from '@gugu/sync/events'
import { createMemoryCompactionStore, installMemoryCompaction } from '@gugu/sync/memory/compaction'
import { createMemoryRecordStore, installMemoryRecords } from '@gugu/sync/memory/store'
import { memoryFileDiff, memoryFileRecords, renderMemoryFile } from '@gugu/sync/memory/records'
import { syncPersonalMemory, type MemoryReplica, type MemoryReplicaState } from '@gugu/sync/memory/replica'
import { createPoolErrorTracker } from '../helpers/postgres-pool.js'

const command = promisify(execFile)

test('个人记忆同步保留独立条目与删除，压缩超时降级后只发布一次', { timeout: 45_000 }, async t => {
  const root = await mkdtemp('/tmp/gugu-memory-sync-test.')
  const data = join(root, 'db')
  let pool: Pool | undefined
  let started = false
  let admin: Pool | undefined
  let database: string | undefined
  const tracker = createPoolErrorTracker()
  let failure: unknown
  try {
    const external = process.env.GUGU_WEBUI_TEST_DATABASE_URL
    if (external) {
      admin = new Pool({ connectionString: external })
      tracker.track(admin)
      database = `gugu_memory_${randomUUID().replaceAll('-', '')}`
      await admin.query(`CREATE DATABASE "${database}"`)
      const scoped = new URL(external)
      scoped.pathname = '/' + database
      pool = new Pool({ connectionString: scoped.toString() })
      tracker.track(pool)
    } else {
      await command('initdb', ['-D', data, '-U', 'memory_test', '-A', 'trust', '--no-locale'])
      await command('pg_ctl', ['-D', data, '-l', join(root, 'postgres.log'), '-o', `-c listen_addresses='' -k ${root}`, '-w', 'start'])
      started = true
      pool = new Pool({ host: root, database: 'postgres', user: 'memory_test', port: 5432 })
      tracker.track(pool)
    }
    const owner = randomUUID()
    const other = randomUUID()
    await pool.query('CREATE SCHEMA gugu_sync; CREATE TABLE public.users(id uuid PRIMARY KEY)')
    await pool.query('INSERT INTO public.users VALUES($1),($2)', [owner, other])
    const db = await pool.connect()
    try {
      await installMemoryCompaction(db)
      await installMemoryRecords(db)
      await installMemoryHistory(db)
    } finally {
      db.release()
    }

    await t.test('并发画像条目各自保留，墓碑拦截旧设备上传', async () => {
      const records = createMemoryRecordStore(pool!)
      const a = memoryFileRecords('profile', '[{"type":"note","text":"第一条"}]')
      const b = memoryFileRecords('profile', '[{"type":"note","text":"第二条"}]')
      const [first] = memoryFileDiff([], a, randomUUID)
      const [second] = memoryFileDiff([], b, randomUUID)
      const results = await Promise.all([records.push(owner, first), records.push(owner, second)])
      assert.deepEqual(results.map(result => result?.status), ['applied', 'applied'])
      assert.deepEqual(await records.push(owner, first), results[0])
      const head = await records.pull(owner, '0')
      assert.ok(head)
      assert.equal(head.changes.length, 2)
      assert.equal(JSON.parse(renderMemoryFile('profile', head.changes)!).length, 2)
      const [remove] = memoryFileDiff([results[0]!.current], [], randomUUID)
      const deletion = await records.push(owner, remove)
      const stale = await records.push(owner, { ...first, mutationId: randomUUID() })
      assert.deepEqual(stale, { status: 'conflict', current: deletion?.current })
      assert.equal((await records.pull(owner, head.cursor))?.changes.length, 1)
      assert.deepEqual((await records.pull(other, '0'))?.changes, [])
    })

    await t.test('设备授权独立，首次同步保留两端记录，重试没有重复变更', async () => {
      const store = createMemoryRecordStore(pool!)
      const replicaOwner = other
      const device = randomUUID()
      assert.equal(await store.enabled(replicaOwner, device), false)
      await store.setEnabled(replicaOwner, device, true)
      assert.equal(await store.enabled(replicaOwner, device), true)
      assert.equal(await store.enabled(owner, device), false)
      assert.equal(await store.enabled(replicaOwner, randomUUID()), false)

      const files = new Map([['profile', '[{"text":"桌面画像"}]']])
      let state: MemoryReplicaState = { cursor: '0', records: [] }
      const replica: MemoryReplica = {
        load: async () => state,
        read: async file => files.get(file),
        async apply(file, expected, content) {
          if (files.get(file) !== expected) return false
          if (content === undefined) files.delete(file)
          else files.set(file, content)
          return true
        },
        async save(value) { state = value },
      }
      const [server] = memoryFileDiff([], memoryFileRecords('profile', '[{"text":"服务端画像"}]'), randomUUID)
      await store.push(replicaOwner, server)
      const endpoint = {
        async push(mutation: Parameters<typeof store.push>[1]) {
          const result = await store.push(replicaOwner, mutation)
          assert.ok(result)
          return result
        },
        async pull(cursor: string) {
          const result = await store.pull(replicaOwner, cursor)
          assert.ok(result)
          return result
        },
      }
      assert.equal(await syncPersonalMemory(device, replica, endpoint, new AbortController().signal), true)
      assert.deepEqual(JSON.parse(files.get('profile')!).map((row: { text: string }) => row.text).sort(), ['服务端画像', '桌面画像'])
      const confirmed = state.cursor
      assert.equal(await syncPersonalMemory(device, replica, endpoint, new AbortController().signal), true)
      assert.equal(state.cursor, confirmed)
      await store.setEnabled(replicaOwner, device, false)
      assert.equal(await store.enabled(replicaOwner, device), false)
    })

    await t.test('记忆路由隔离账号和设备，撤销授权后拒绝读写', async () => {
      const store = createMemoryRecordStore(pool!)
      const device = randomUUID(), secondDevice = randomUUID()
      const app = fastify()
      registerMemorySyncRoutes(app, { store, reconcile: async () => {} }, request => {
        if (request.headers.authorization === 'Bearer fixture-device') return { owner, device }
        if (request.headers.authorization === 'Bearer fixture-other') return { owner: other, device: secondDevice }
        return null
      })
      const prefix = '/api/v1/sync/memory'
      const headers = { authorization: 'Bearer fixture-device' }
      try {
        assert.equal((await app.inject({ url: prefix + '/pull' })).statusCode, 403)
        assert.deepEqual((await app.inject({ url: prefix + '/settings', headers })).json(), { enabled: false })
        assert.equal((await app.inject({ url: prefix + '/pull', headers })).statusCode, 403)
        assert.deepEqual((await app.inject({ method: 'PATCH', url: prefix + '/settings', headers, payload: { enabled: true } })).json(), { enabled: true })
        const [change] = memoryFileDiff([], memoryFileRecords('memory', '合成长期记忆正文'), randomUUID)
        assert.equal((await app.inject({ method: 'POST', url: prefix + '/push', headers, payload: change })).statusCode, 200)
        const read = await app.inject({ url: prefix + '/pull', headers })
        assert.equal(read.json().changes.some((entry: { value: string }) => entry.value === '合成长期记忆正文'), true)
        const otherHeaders = { authorization: 'Bearer fixture-other' }
        await app.inject({ method: 'PATCH', url: prefix + '/settings', headers: otherHeaders, payload: { enabled: true } })
        const otherRead = await app.inject({ url: prefix + '/pull', headers: otherHeaders })
        assert.equal(otherRead.json().changes.some((entry: { value: string }) => entry.value === '合成长期记忆正文'), false)
        await app.inject({ method: 'PATCH', url: prefix + '/settings', headers, payload: { enabled: false } })
        assert.equal((await app.inject({ method: 'POST', url: prefix + '/push', headers, payload: change })).statusCode, 403)
        await store.setEnabled(other, secondDevice, false)
      } finally { await app.close() }
    })

    await t.test('提交记忆后使用现有账号 SSE 发送刷新信号', async () => {
      const pg = pool!
      const store = createMemoryRecordStore(pg)
      const events = createSyncEvents(pg, { identity: async token => token === 'fixture' ? { user: { id: owner } } : null },
        request => request.headers.authorization, 'gugu_webhost_sync')
      const server = createServer((request, response) => {
        void events.route(request, request.url ?? '', response)
      })
      await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
      const address = server.address()
      assert.ok(address && typeof address !== 'string')
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
      try {
        const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/sync/events`, {
          headers: { authorization: 'fixture' }, signal: AbortSignal.timeout(2000),
        })
        assert.ok(response.body)
        reader = response.body.getReader()
        const decode = new TextDecoder()
        assert.match(decode.decode((await reader.read()).value), /data: ready/u)
        const [mutation] = memoryFileDiff([], memoryFileRecords('summary', '{"text":"合成摘要正文"}'), randomUUID)
        await store.push(owner, mutation)
        const arrived = decode.decode((await reader.read()).value)
        assert.match(arrived, /event: memory\ndata: refresh/u)
        assert.doesNotMatch(arrived, /合成摘要正文/u)
      } finally {
        await reader?.cancel().catch(() => {})
        events.stop()
        server.closeAllConnections()
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
      }
    })

    await t.test('桌面 SQLite 和 WebHost PostgreSQL 双向保存真实会话，压缩只应用一次', async () => {
      const account = randomUUID()
      const pg = pool!
      await pg.query('INSERT INTO public.users VALUES($1)', [account])
      await createMemoryRecordStore(pg).setEnabled(account, randomUUID(), true)
      function nativeSchema(backend: 'sqlite' | 'postgres') {
        const pg = backend === 'postgres'
        const id = pg ? 'integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT'
        const json = pg ? 'jsonb' : 'text'
        const time = pg ? 'timestamptz' : 'text'
        return `
          CREATE TABLE conversation_sessions (
            id ${id}, user_id ${pg ? 'uuid' : 'text'}, title text, title_locked ${pg ? 'boolean' : 'integer'}, summary text,
            source text, chat_id text, bot_id text, context_epoch int, created_at ${time}, updated_at ${time},
            active_run_id text, last_message_seq int DEFAULT 0, baseline_message_seq int DEFAULT 0,
            baseline_message_hash text,snapshot_hash text,session_info_hash text,snapshot_expires_at ${time}
          );
          CREATE TABLE conversation_batches (
            id ${id},session_id int,version text,run_id text,round_id text,digest text,created_at ${time}
          );
          CREATE TABLE conversation_messages (
            id ${id},session_id int,conversation_seq int,history_anchor_seq int,role text,content text,content_json ${json},
            display_timeline ${json},canonical_batch_id int,run_id text,round_id text,created_at ${time},
            sent_at ${time},covers_until_seq int
          );`
      }
      await pg.query(nativeSchema('postgres'))
      const sqlite = new SQLite(':memory:')
      sqlite.exec(nativeSchema('sqlite'))
      const webDb = createPostgresKysely(pg)
      const { db: desktopDb } = createSqliteKysely(sqlite)
      await installNativeMemoryHistory(webDb, 'postgres')
      await installNativeMemoryHistory(desktopDb, 'sqlite')
      const ownerText = account.replaceAll('-', '')
      sqlite.prepare(`INSERT INTO conversation_sessions(user_id,title,source,context_epoch) VALUES(?,'合成会话','web',1)`).run(ownerText)
      const at = '2026-01-01T10:00:00.000Z'
      sqlite.prepare("INSERT INTO conversation_batches(session_id,version,run_id,created_at) VALUES(1,'finalize-v1','run-desktop',?)").run(at)
      sqlite.prepare(`INSERT INTO conversation_messages(session_id,conversation_seq,role,content,run_id,created_at)
        VALUES(1,1,'user','第一轮','run-desktop',?),(1,2,'assistant','桌面答复','run-desktop',?)`).run(at, at)
      sqlite.exec('UPDATE conversation_sessions SET last_message_seq=2 WHERE id=1')
      const client = createNativeMemoryHistory(desktopDb, 'sqlite', account, 'fixture-device')
      const host = createNativeMemoryHistory(webDb, 'postgres', account, 'fixture-webhost')
      const history = createMemoryHistoryStore(pg)
      const store = createMemoryCompactionStore(pg)
      const transport = {
        async append(turn: Parameters<typeof history.append>[1]) {
          const result = await history.append(account, turn)
          assert.ok(result)
          return result
        },
        pull: (cursor: string) => history.pull(account, cursor),
        summaries: (cursor: string) => store.pull(account, cursor) as Promise<MemorySummaryChange[]>,
      }
      const signal = new AbortController().signal
      const empty: MemoryHistoryProgress = { upload: '0', download: '0', summaries: '0' }
      let desktop = empty, web = empty
      const syncDevice = () => syncMemoryHistory(desktop, client, transport, async next => { desktop = next }, signal)
      const syncHost = () => syncMemoryHistory(web, host, transport, async next => { web = next }, signal)

      assert.equal(await syncDevice(), 'complete')
      assert.equal(await syncHost(), 'complete')
      const { rows: [shared] } = await pg.query<{ id: number; last_message_seq: number }>(
        'SELECT id,last_message_seq FROM conversation_sessions WHERE user_id=$1', [account])
      assert.equal(shared.last_message_seq, 2)
      await pg.query("INSERT INTO conversation_batches(session_id,version,run_id,created_at) VALUES($1,'finalize-v1','run-web',$2)", [shared.id, at])
      await pg.query(`INSERT INTO conversation_messages(session_id,conversation_seq,role,content,run_id,created_at)
        VALUES($1,3,'user','第二轮','run-web',$2),($1,4,'assistant','网页答复','run-web',$2)`, [shared.id, at])
      await pg.query('UPDATE conversation_sessions SET last_message_seq=4 WHERE id=$1', [shared.id])
      assert.equal(await syncHost(), 'complete')
      assert.equal(await syncDevice(), 'complete')
      assert.equal(sqlite.prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM conversation_sessions').get()?.count, 1)
      assert.equal(sqlite.prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM conversation_messages').get()?.count, 4)
      const [turn] = await history.pull(account, '0')
      const [second] = await history.pull(account, turn.cursor)
      assert.equal(second.streamId, turn.streamId)

      const candidate = await history.compactable(account, second.streamId, second.turnId)
      assert.ok(candidate)
      assert.equal(candidate.input.through, 2)
      const enqueued = await Promise.all([store.enqueue(account, candidate.input, candidate.payload), store.enqueue(account, candidate.input, candidate.payload)])
      assert.equal(enqueued.filter(Boolean).length, 1)
      const lease = await store.claim(account, 'webhost', ['webhost'], 60)
      assert.ok(lease)
      await store.finish(account, lease, { summary: '共享摘要' })
      assert.equal(await syncHost(), 'complete')
      assert.equal(await syncDevice(), 'complete')
      assert.equal(await syncDevice(), 'complete')
      assert.deepEqual(sqlite.prepare<[], { content: string; covers_until_seq: number }>(
        "SELECT content,covers_until_seq FROM conversation_messages WHERE role='summary'").get(), {
        content: '共享摘要', covers_until_seq: 4,
      })
      assert.equal(sqlite.prepare<[], { count: number }>("SELECT COUNT(*) AS count FROM conversation_messages WHERE role<>'summary'").get()?.count, 4)
      assert.equal((await store.pull(account, '0')).length, 1)
      assert.equal((await pg.query("SELECT COUNT(*)::int AS count FROM conversation_messages WHERE session_id=$1 AND role='summary'", [shared.id])).rows[0].count, 1)
      await desktopDb.destroy()
    })

    await t.test('迟到和重复压缩提交只产生一条增量', async () => {
      const store = createMemoryCompactionStore(pool!)
      const records = createMemoryRecordStore(pool!)
      const newest = randomUUID(), oldest = randomUUID()
      await records.setEnabled(owner, oldest, true)
      await records.setEnabled(owner, newest, true)
      await records.markOnline(owner, oldest, true)
      await records.markOnline(owner, newest, true)
      assert.deepEqual(await records.desktopCandidates(owner), [newest, oldest])
      const input = { streamId: randomUUID(), previous: 0, through: 10, sourceDigest: 'a'.repeat(64) }
      const queued = await Promise.all([store.enqueue(owner, input), store.enqueue(owner, input)])
      assert.equal(queued.filter(Boolean).length, 1)
      const candidates = ['webhost', newest, oldest]
      assert.equal(await store.claim(owner, newest, candidates, 90), null)
      const host = await store.claim(owner, 'webhost', candidates, 90)
      assert.ok(host)
      assert.equal(await store.claim(owner, newest, candidates, 90), null)
      assert.deepEqual(await store.finish(owner, host, null), { status: 'retry' })
      assert.equal(await store.claim(owner, oldest, candidates, 90), null)

      const newer = await store.claim(owner, newest, candidates, 90)
      assert.ok(newer)
      await pool!.query('UPDATE gugu_sync.memory_compaction_jobs SET lease_until=now() WHERE id=$1', [newer.id])
      const older = await store.claim(owner, oldest, candidates, 90)
      assert.ok(older)
      assert.deepEqual(await store.finish(owner, newer, { summary: '迟到摘要' }), { status: 'stale' })
      assert.deepEqual(await store.finish(other, older, { summary: '越权摘要' }), { status: 'stale' })
      const delta = { summary: '确认摘要' }
      const receipts = await Promise.all([store.finish(owner, older, delta), store.finish(owner, older, delta)])
      const [receipt, replay] = receipts
      assert.equal(receipt.status, 'applied')
      assert.deepEqual(replay, receipt)
      assert.deepEqual(await store.pull(owner, '0'), [{ cursor: receipt.cursor, ...input, delta }])
      assert.deepEqual(await store.pull(owner, receipt.cursor), [])
      assert.deepEqual(await store.pull(other, '0'), [])
      assert.equal(await store.enqueue(owner, input), null)
      assert.ok(await store.enqueue(owner, { ...input, previous: 10, through: 30, sourceDigest: 'b'.repeat(64) }))
    })
    await t.test('实际调度先运行 WebHost，失败后选择最近上线且仍授权的桌面端', async () => {
      const records = createMemoryRecordStore(pool!)
      const store = createMemoryCompactionStore(pool!)
      const recent = randomUUID(), previous = randomUUID()
      for (const device of [previous, recent]) {
        await records.setEnabled(other, device, true)
        await records.markOnline(other, device, true)
      }
      const input = { streamId: randomUUID(), previous: 0, through: 1, sourceDigest: 'c'.repeat(64) }
      const evidence = { previousSummary: null, messages: [{ role: 'user' as const, content: '合成输入' }] }
      await store.enqueue(other, input, evidence)
      let modelCalls = 0
      const dispatch = createMemoryCompactionDispatch(store, {
        candidates: records.desktopCandidates,
        resolveHost: async () => async source => {
          assert.deepEqual(source, evidence)
          modelCalls++
          throw new Error('合成模型故障')
        },
      })
      try {
        await Promise.all([dispatch.kick(other), dispatch.kick(other)])
        assert.equal(modelCalls, 1)
        assert.equal(await dispatch.claim(other, previous), null)
        const recentLease = await dispatch.claim(other, recent)
        assert.ok(recentLease)
        await records.setEnabled(other, recent, false)
        assert.deepEqual(await dispatch.finish(other, recent, recentLease, { summary: '已关闭同步的结果' }), { status: 'stale' })
        const previousLease = await dispatch.claim(other, previous)
        assert.ok(previousLease)
        const result = await dispatch.finish(other, previous, previousLease, { summary: '最终摘要' })
        assert.equal(result.status, 'applied')
        assert.equal((await store.pull(other, '0')).length, 1)
      } finally {
        dispatch.close()
      }
    })
  } catch (error) {
    failure = error
  } finally {
    tracker.beginCleanup()
    try {
      await pool?.end()
      if (admin) {
        try { if (database) await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`) }
        finally { await admin.end() }
      }
    } catch (error) {
      tracker.recordCleanupFailure(error)
    }
    if (started) await command('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
    await rm(root, { recursive: true, force: true })
    await tracker.finish(failure)
  }
})
