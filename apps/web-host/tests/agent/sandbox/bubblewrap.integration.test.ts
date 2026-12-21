import { initializeTestDatabase } from '../../helpers/postgres.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Pool } from 'pg'
import { createPostgresRuntime } from '@gugu/core/data'
import { createAgentInteractionDescription, createAgentRunner, processOneInteraction, type AgentRunnerPorts } from '@gugu/core/agent'
import { createPostgresTrustedIntentStore } from '../../../src/modules/agent/interactions/intents.js'
import { createWebAgentConfirmationAuthorization, createWebAgentToolConfirmation } from '../../../src/modules/agent/tools/confirm.js'
import { createAgentShellSnapshotReader } from '../../../src/modules/agent/sandbox/snapshot.js'
import { createWebAgentShell } from '../../../src/modules/agent/tools/shell/sandbox.js'
import { createAuthorizedWebAgentProductionRagRunPorts } from '../../../src/modules/agent/rag/production.js'
import { createWorkspaceFileReads } from '../../../src/modules/workspaces/files.js'
import { executeBubblewrapShell } from '../../../src/modules/terminals/sandbox/bubblewrap.js'
import { createTerminalWorkspaceMounts } from '../../../src/modules/terminals/sandbox/mounts.js'
import { createPostgresAgentRunStore } from '../../../src/modules/agent/run/store.js'
import { createPostgresAgentRunLeasePort } from '../../../src/modules/agent/run/lease.js'
import { createPostgresInteractionActivator } from '../../../src/modules/agent/interactions/activate.js'
import { createPostgresInteractionProjection } from '../../../src/modules/agent/interactions/projection.js'
import { createInteractionResumeEnqueuer, createPostgresInteractionResumeQueue } from '../../../src/modules/agent/interactions/resume.js'
import { createTrustedPromptDescriptions } from '../../../src/modules/agent/interactions/prompts.js'
import { createAgentInteractionRespondService } from '../../../src/modules/agent/interactions/respond.js'
import { createFilesystemAuthorizationConfirmationStore } from '../../../src/modules/agent/sandbox/confirmations.js'
import { createRedisFilesystemAuthorizationCommands } from '../../../src/adapters/cache/redis-events.js'

const url = process.env.GUGU_WEBUI_TEST_DATABASE_URL
const rootfs = process.env.GUGU_BUBBLEWRAP_TEST_ROOTFS
const redisUrl = process.env.GUGU_WEBUI_TEST_REDIS_URL
test('Web Agent 通过持久确认在真实 Bubblewrap 中写入一次，异主与重放均不执行', {
  skip: (!url || !rootfs || process.platform !== 'linux') && '需要隔离 PostgreSQL 与 Linux 运行根',
  timeout: 30000,
}, async t => {
  const schema = `gugu_shell_${randomUUID().replaceAll('-', '')}`
  const admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  const core = await createPostgresRuntime({ url: url!, schema })
  const scratch = await mkdtemp(join(tmpdir(), 'gugu-agent-shell-'))
  const identity = { ownerId: randomUUID(), sessionId: '1', runId: 'synthetic-shell-run' }
  const other = randomUUID()
  const lease = {
    identity, token: 'synthetic-shell-lease', fence: 1, mode: 'start' as const, cancelRequested: false,
    input: { v: 2 as const, source: 'web' as const, userMessageId: 1, locale: null, origin: null, accessVersion: 'a'.repeat(64) },
  }
  type ShellLease = typeof lease
  const signal = new AbortController().signal
  const scope = { identity, roundId: '1', signal, resolution: null,
    async execute(): Promise<never> { throw new Error('通用执行端口不应被用来绕过 Bubblewrap') } }
  try {
    await initializeTestDatabase(pool, identity.ownerId, other)
    for (const id of [identity.ownerId, other]) await mkdir(join(scratch, id, 'workspace/default'), { recursive: true })
    // 使用真实迁移约束，调度、会话和触发消息必须属于同一个用户。
    async function selectRun(current: ShellLease) {
      const { ownerId, sessionId, runId } = current.identity
      await pool.query('INSERT INTO conversation_sessions(id,user_id,workspace_id,active_run_id) VALUES ($1,$2,1,$3)', [sessionId, ownerId, runId])
      await pool.query("INSERT INTO conversation_messages(id,session_id,conversation_seq,role,content) VALUES ($1,$1,1,'user','合成任务')", [sessionId])
      await pool.query(`INSERT INTO agent_run_dispatch(user_id,session_id,run_id,state,message_id,nonce,payload,request_expires_at,token,fence,lease_expires_at)
        VALUES ($1,$2,$3,'selected',$2,'','',now()+interval '5 minutes',$4,1,now()+interval '5 minutes')`,
      [ownerId, sessionId, runId, current.token])
    }
    const workspaceFile = join(scratch, identity.ownerId, 'workspace/default', 'notes.txt')
    const content = join(scratch, identity.ownerId, '个人文件', 'notes.txt')
    const neighbor = join(scratch, other, 'workspace/default', 'notes.txt')
    await writeFile(workspaceFile, 'owner\n')
    await writeFile(neighbor, 'other\n')
    await pool.query("INSERT INTO workspace_directories(id,user_id,name,directory_name,is_default) VALUES (1,$1,'默认','default',true)", [identity.ownerId])
    await pool.query("INSERT INTO workspaces(id,user_id,name,kind,directory_id,enabled) VALUES (1,$1,'默认','directory',1,true)", [identity.ownerId])
    await selectRun(lease)
    await pool.query(`INSERT INTO agent_run_leases(user_id,session_id,run_id,token,fence,expires_at,created_at,updated_at)
      VALUES ($1,1,$2,$3,1,now()+interval '5 minutes',now(),now())`, [identity.ownerId, identity.runId, lease.token])
    await pool.query(`INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,version,sequence,status,phase,nonce,payload,created_at,updated_at)
      VALUES ($1,1,$2,1,1,'running','tools','','',now(),now())`, [identity.ownerId, identity.runId])
    const intents = createPostgresTrustedIntentStore(() => 'synthetic-shell-master', 1)
    let adminSystemEnabled = false
    let fileAccess = true
    const read = createAgentShellSnapshotReader(pool, core.db, async () => ({
      shellEnabled: true, shellSystemEnabled: adminSystemEnabled, shellDangerousEnabled: true, sandboxEnabled: true, sandboxReady: true, ptyReady: true,
      filesystemAuthorizationEnabled: fileAccess, networkProfile: 'none', terminalMode: 'auto', egressProxyUrl: undefined, egressProxyError: undefined,
    }))
    let automaticOutput = false
    function registryFor(lease: ShellLease) {
      const confirmation = createWebAgentToolConfirmation({
        pool, lease, intents, action: 'shell',
        ...createWebAgentConfirmationAuthorization({ pool, lease, accessVersion: async () => lease.input.accessVersion }),
        async describe(_binding, snapshot) { return { summary: snapshot.displaySummary! } },
      })
      const shell = createWebAgentShell({
        rootfs: rootfs!, confirmation, read: async current => {
          const snapshot = await read.interactiveWeb(current.ownerId, current.sessionId)
          return automaticOutput && snapshot ? { ...snapshot, automaticModeEnabled: true } : snapshot
        },
        mounts: createTerminalWorkspaceMounts(pool, core.db, scratch),
        claim: (reference, requestSignal) => core.db.transaction().execute(tx => confirmation.claim(tx, reference, requestSignal)),
      })
      return createAuthorizedWebAgentProductionRagRunPorts({
        core, pool, lease, shell, storageRoot: scratch, enabled: () => true,
        selection: { modelIdentity: 'synthetic', contextScopeKey: lease.input.accessVersion, contextPolicy: { loadOwnerContext: true, memoryEnabled: false } },
      }).toolRegistry
    }
    const toolRegistry = registryFor(lease)
    const dispatch = toolRegistry.tools.dispatch
    for (const cwd of ['/workspace/unbound', '../outside', 'missing-directory']) {
      const denied = await dispatch({ id: 'denied-' + cwd.length, name: 'shell', input: { command: 'pwd', cwd } }, scope)
      assert.ok(denied.kind === 'completed' && !denied.successful)
      assert.equal(denied.executed, false)
      assert.equal(denied.mutated, false)
      assert.match((denied.value as { error: string }).error, /未执行/)
    }
    const listing = await dispatch({ id: 'read', name: 'shell', input: { command: 'cat notes.txt' } }, scope)
    assert.ok(listing.kind === 'completed' && listing.successful, JSON.stringify(listing))
    assert.equal((listing.value as { stdout: string }).stdout, 'owner\n')
    const absoluteDirectory = await dispatch({ id: 'cwd', name: 'shell', input: { command: 'pwd', cwd: '/project' } }, scope)
    assert.ok(absoluteDirectory.kind === 'completed' && absoluteDirectory.successful)
    assert.equal((absoluteDirectory.value as { stdout: string }).stdout, '/project\n')
    const untrusted = await dispatch({ id: 'read-other', name: 'shell', input: { command: 'cat notes.txt' } }, { ...scope, identity: { ...identity, ownerId: other } })
    assert.ok(untrusted.kind === 'completed' && !untrusted.successful)
    assert.equal((await read(identity.ownerId, identity.sessionId))?.facts.fullUserSandboxWrite, false)
    assert.equal((await read.interactiveWeb(identity.ownerId, identity.sessionId))?.facts.fullUserSandboxWrite, true)
    await pool.query("UPDATE conversation_sessions SET source='qq' WHERE user_id=$1 AND id=1", [identity.ownerId])
    assert.equal((await read.interactiveWeb(identity.ownerId, identity.sessionId))?.facts.fullUserSandboxWrite, false)
    await pool.query("UPDATE conversation_sessions SET source='web' WHERE user_id=$1 AND id=1", [identity.ownerId])
    fileAccess = false
    assert.equal((await read.interactiveWeb(identity.ownerId, identity.sessionId))?.facts.fullUserSandboxWrite, false)
    fileAccess = true
    automaticOutput = true
    const direct = await dispatch({ id: 'workspace-write', name: 'shell', input: {
      command: "printf 'line1\\nline2\\n' > t.txt; cat t.txt; echo \"exit=$?\"; ls -la; wc -l t.txt; grep -n line2 t.txt",
    } }, scope)
    assert.ok(direct.kind === 'completed' && direct.successful, JSON.stringify(direct))
    assert.match((direct.value as { stdout: string }).stdout, /^line1\nline2\nexit=0\n[\s\S]*2:line2\n$/)
    assert.equal(await readFile(join(scratch, identity.ownerId, 'workspace/default/t.txt'), 'utf8'), 'line1\nline2\n')
    automaticOutput = false
    const personalFile = join(scratch, identity.ownerId, '个人文件/keep.txt')
    await writeFile(personalFile, 'keep\n')
    await t.test('获准脚本可在起始子目录持久交付，不能改写父目录、只读目录或其他挂载', async () => {
      const run = (output_dir: string, command: string, cwd = '.') =>
        dispatch({ id: 'output-' + output_dir, name: 'shell', input: { command, output_dir, cwd } }, scope)
      const script = `python3 -c 'open("data.bin","wb").write(bytes(range(256))*32)'`
      assert.equal((await run('待批准', script)).kind, 'waiting')
      automaticOutput = true
      try {
        const created = await run('output', script)
        assert.ok(created.kind === 'completed' && created.successful, JSON.stringify(created))
        assert.equal((created.value as { cwd: string }).cwd, '/workspace/default/output')
        const check = await dispatch({ id: 'read-output', name: 'shell', input: {
          cwd: 'output', command: `node -p 'require("fs").statSync("data.bin").size'`,
        } }, scope)
        assert.ok(check.kind === 'completed' && check.successful)
        assert.equal((check.value as { stdout: string }).stdout.trim(), '8192')
        for (const result of [await run('output', script),
          await run('../bad', script), await run('child', `python3 -c 'open("../notes.txt","w").write("x")'`)]) {
          assert.ok(result.kind === 'completed' && !result.successful)
        }
        assert.equal(await readFile(workspaceFile, 'utf8'), 'owner\n')
      } finally { automaticOutput = false }
      assert.equal(await readFile(personalFile, 'utf8'), 'keep\n')
    })
    await t.test('技能目录以只读方式映射，不能修改技能文件', async () => {
      const skills = join(scratch, identity.ownerId, '.agent/skills/user/example')
      await mkdir(skills, { recursive: true })
      await writeFile(join(skills, 'SKILL.md'), '合成技能正文')
      const mounts = createTerminalWorkspaceMounts(pool, core.db, scratch)
      const execute = async (command: string) => executeBubblewrapShell(rootfs!,
        await mounts(identity.ownerId, 1, false, '.'), { command, timeout: 5, maxOutputChars: 1000 }, 'confirmed', signal)
      const readSkill = await execute('cat /skills/user/example/SKILL.md')
      assert.equal(readSkill.ok, true)
      assert.equal(readSkill.stdout, '合成技能正文')
      const writeSkill = await execute('printf changed > /skills/user/example/SKILL.md')
      assert.equal(writeSkill.ok, false)
      assert.equal(await readFile(join(skills, 'SKILL.md'), 'utf8'), '合成技能正文')
    })
    await symlink('/personal/keep.txt', join(scratch, identity.ownerId, 'workspace/default/personal.txt'))
    await t.test('无绑定会话默认在个人目录在新目录打包，后续调用读取同一归档且原文件受保护', async () => {
      automaticOutput = true
      try {
        await pool.query('UPDATE conversation_sessions SET workspace_id=NULL WHERE user_id=$1 AND id=1', [identity.ownerId])
        const saved = await dispatch({ id: 'package', name: 'shell', input: {
          cwd: '.', output_dir: '交付',
          command: `python3 -c 'open("data.bin","wb").write(bytes(range(256))*32)' && tar -czf result.tar.gz data.bin`,
        } }, scope)
        assert.ok(saved.kind === 'completed' && saved.successful)
        const append = await dispatch({ id: 'append-report', name: 'shell', input: {
          cwd: '/personal/交付', command: 'printf ok > REPORT.md',
        } }, scope)
        assert.ok(append.kind === 'completed' && append.successful)
        assert.equal(await readFile(join(scratch, identity.ownerId, '个人文件/交付/REPORT.md'), 'utf8'), 'ok')
        const verify = await dispatch({ id: 'verify-package', name: 'shell', input: {
          cwd: '/personal/交付', command: 'tar -xOzf result.tar.gz data.bin | wc -c',
        } }, scope)
        assert.ok(verify.kind === 'completed' && verify.successful)
        assert.equal((verify.value as { stdout: string }).stdout.trim(), '8192')
        const blocked = await dispatch({ id: 'parent', name: 'shell', input: {
          cwd: '/personal', output_dir: '隔离验证', command: `sh -c 'rm ../keep.txt'`,
        } }, scope)
        assert.ok(blocked.kind === 'completed' && !blocked.successful)
        assert.equal(await readFile(personalFile, 'utf8'), 'keep\n')
      } finally {
        automaticOutput = false
        await pool.query('UPDATE conversation_sessions SET workspace_id=1 WHERE user_id=$1 AND id=1', [identity.ownerId])
      }
    })
    const protectedWrite = await dispatch({ id: 'protected-write', name: 'shell', input: { command: 'printf other > /personal/keep.txt' } }, scope)
    assert.equal(protectedWrite.kind, 'waiting')
    automaticOutput = true
    const redirected = await dispatch({ id: 'linked-write', name: 'shell', input: { command: 'printf other > personal.txt' } }, scope)
    automaticOutput = false
    assert.ok(redirected.kind === 'completed' && !redirected.successful)
    assert.equal(await readFile(personalFile, 'utf8'), 'keep\n')
    await writeFile(content, 'owner\n')
    const systemProbe = { id: 'system-gates', name: 'shell', input: { command: 'pwd', scope: 'system' } }
    const assertSystemDenied = async () => {
      const denied = await dispatch(systemProbe, scope)
      assert.ok(denied.kind === 'completed' && !denied.successful)
      assert.match(JSON.stringify(denied.value), /均需开启/)
    }
    await assertSystemDenied()
    adminSystemEnabled = true
    await assertSystemDenied()
    adminSystemEnabled = false
    await pool.query("INSERT INTO user_preferences(user_id,data_json) VALUES ($1, '{\"shell_system_enabled\":true}')", [identity.ownerId])
    await assertSystemDenied()
    // 普通模式下持久写入按次确认，个人文件同时受管理员开关限制。
    const call = { id: 'shell-write', name: 'shell', input: { cwd: '/personal', command: 'printf "confirmed\\n" >> notes.txt 2>/dev/null' } }
    const waiting = await dispatch(call, scope)
    assert.ok(waiting.kind === 'waiting', JSON.stringify(waiting))
    assert.equal(await readFile(content, 'utf8'), 'owner\n')
    const interaction = waiting.interaction.id
    const code = 'synthetic-code'
    await pool.query("INSERT INTO interaction_prompts(id,user_id,session_id,kind,status,expires_at,schema_json) VALUES (9,$1,1,'confirm','resolved',now()+interval '2 minutes',$2)", [identity.ownerId,
      { context: { confirm_code: code }, resolved_result: { status: 'confirmed', option_id: 'confirm', confirm: true } }])
    await pool.query("INSERT INTO interaction_actions(prompt_id,status,option_id,action_type,context_json,expires_at,token_hash) VALUES (9,'consumed','confirm','confirm',$1,now()+interval '2 minutes','synthetic')",
      [{ tool_call_id: call.id, tool_name: 'shell', confirm_code: code }])
    await pool.query('INSERT INTO agent_interaction_bindings(user_id,session_id,run_id,prompt_id,interaction_id,tool_call_id) VALUES ($1,1,$2,9,$3,$4)', [identity.ownerId, identity.runId, interaction, call.id])
    await pool.query("INSERT INTO agent_interaction_resumes(user_id,session_id,run_id,prompt_id,interaction_id,receipt,created_at) VALUES ($1,1,$2,9,$3,'web-prompt:9',now())", [identity.ownerId, identity.runId, interaction])
    await pool.query("INSERT INTO agent_run_interaction_receipts(user_id,session_id,run_id,receipt,created_at) VALUES ($1,1,$2,'web-prompt:9',now())", [identity.ownerId, identity.runId])
    const resume = { ...scope, resolution: { interactionId: interaction, receiptId: 'web-prompt:9', status: 'confirmed' as const, value: {} } }
    const tampered = await dispatch({ ...call, input: { command: 'echo altered >> notes.txt' } }, resume)
    assert.ok(tampered.kind === 'completed' && !tampered.successful)
    const resumed = await dispatch(call, resume)
    assert.ok(resumed.kind === 'completed' && resumed.successful, JSON.stringify(resumed))
    const replay = await dispatch(call, resume)
    assert.ok(replay.kind === 'completed' && !replay.successful)
    assert.equal(await readFile(content, 'utf8'), 'owner\nconfirmed\n')
    assert.equal(await readFile(neighbor, 'utf8'), 'other\n')
    assert.equal(await readFile(workspaceFile, 'utf8'), 'owner\n')
    // 本例手动续跑过了，不能让下方的真实恢复队列再次领取这条任务。
    await pool.query('UPDATE agent_interaction_resumes SET completed_at=now() WHERE user_id=$1 AND run_id=$2', [identity.ownerId, identity.runId])
    await t.test('确认后的 rm 回收真实磁盘文件，复用文件库恢复，脚本不能绕过', async () => {
      const mounts = createTerminalWorkspaceMounts(pool, core.db, scratch)
      const execute = async (command: string) => executeBubblewrapShell(rootfs!,
        await mounts(identity.ownerId, 1, false, '.'), { command, timeout: 5, maxOutputChars: 1000 }, 'confirmed', signal)
      const file = join(scratch, identity.ownerId, 'workspace/default/t.txt')
      assert.equal((await execute("sh -c 'rm t.txt'")).ok, false)
      assert.equal(await readFile(file, 'utf8'), 'line1\nline2\n')
      assert.equal((await execute('rm -rf /workspace/default')).ok, false)
      assert.equal((await execute('rm /personal/keep.txt')).ok, false)
      assert.equal((await execute('rm personal.txt')).ok, false)
      assert.equal(await readFile(personalFile, 'utf8'), 'keep\n')
      assert.equal((await execute('rm -rf t.txt')).ok, true)
      await assert.rejects(readFile(file), { code: 'ENOENT' })
      const files = createWorkspaceFileReads(pool, scratch)
      const [entry] = await files.listDiskTrash(identity.ownerId)
      assert.equal(entry?.relativePath, 't.txt')
      await files.restoreDiskTrash(identity.ownerId, entry!.id)
      assert.equal(await readFile(file, 'utf8'), 'line1\nline2\n')
    })
    await pool.query('UPDATE users SET is_active=FALSE WHERE id=$1', [identity.ownerId])
    const revoked = await dispatch({ id: 'revoked', name: 'shell', input: { command: 'pwd' } }, scope)
    assert.ok(revoked.kind === 'completed' && !revoked.successful)

    await t.test('网页确认动作经 Redis 写入恢复队列，模型收到真实 Shell 结果', {
      skip: !redisUrl && '需要隔离 Redis',
    }, async () => {
      await pool.query('UPDATE users SET is_active=TRUE WHERE id=$1', [identity.ownerId])
      const store = createPostgresAgentRunStore<string[]>(pool, 'synthetic-run-key', { async writeHistory() {} })
      const queue = createPostgresInteractionResumeQueue(pool)
      const redis = createFilesystemAuthorizationConfirmationStore(createRedisFilesystemAuthorizationCommands(redisUrl!))
      const interactions = createPostgresInteractionActivator(pool, createAgentInteractionDescription(createTrustedPromptDescriptions({
        loadIntent: intents.loadIntent, createConfirmation: redis.createPending, filesystemAuthorizationEnabled: () => false,
      })))
      const respond = createAgentInteractionRespondService({
        pool, enqueue: createInteractionResumeEnqueuer(store),
        effects: {
          async applyCommandAction() { assert.fail('Shell 应由续轮工具执行') },
          async redeemConfirmation(_client, owner, code) { return redis.redeem(owner, code) },
        }, async wake() {}, diagnose() {},
      })
      async function exercise(sessionId: string, input: { command: string; scope?: 'system'; cwd?: string }, expectedStdout: string, expectedFile: string) {
        const nextIdentity = { ...identity, sessionId, runId: randomUUID() }
        const nextLease = { ...lease, identity: nextIdentity, token: randomUUID() }
        await selectRun(nextLease)
        const nextCall = { id: 'shell-resume', name: 'shell', input }
        const beforeConfirmation = await readFile(content, 'utf8')
        let providerRounds = 0
        const ports: AgentRunnerPorts<string[]> = {
          clock: { now: () => new Date().toISOString() },
          store, leases: createPostgresAgentRunLeasePort(pool),
          cancellation: { async isRequested() { return false }, async request() {}, async notify() {}, async subscribe() { return () => {} } },
          provider: { async *stream(request) {
            assert.equal(request.identity.runId, nextIdentity.runId)
            if (++providerRounds === 1) yield { type: 'complete', text: '', calls: [nextCall] }
            else {
              assert.partialDeepStrictEqual(JSON.parse(request.context.at(-1)!), { ok: true, stdout: expectedStdout, scope: input.scope ?? 'sandbox' })
              yield { type: 'complete', text: '完成', calls: [] }
            }
          } },
          context: {
            assertIdentity() {}, async checkpointToolResult(_scope, result) { return result },
            async restoreToolResult(_scope, result) { return result }, async prepare() { return ['prepared'] },
            async afterRound(value) { return value }, async resumeInteraction(value) { return value },
            async afterTool(value, call, result) { return call.id === nextCall.id && result.kind === 'completed'
              ? [...value, JSON.stringify(result.value)] : value },
            async recoverOverflow(value) { return { context: value, applied: false } },
            async afterUsage(value) { return { context: value, applied: false } }, async appendReminder(value) { return value },
          },
          tools: registryFor(nextLease).tools, interactions,
          execution: { async execute() { assert.fail('通用执行端口不应启动 Shell') } },
          reply: { async evaluate() { return 'accept' } }, sanitizeText: value => value,
          createStreamSanitizer: () => ({ feed: value => value, flush: () => '' }),
          presentError: () => ({ code: 'failed', text: '生成失败' }),
          async presentToolResult(value) { return value }, async publish() {}, diagnose() {},
        }
        const runner = createAgentRunner(ports)
        for await (const _event of runner.start(nextIdentity)) { /* 等待真实确认提示。 */ }
        assert.equal((await store.read(nextIdentity))?.status, 'waiting')
        const event = (await store.readEventsAfter(nextIdentity, 0)).find(value => value.type === 'interaction_required')
        assert.ok(event)
        const prompt = await createPostgresInteractionProjection(pool).interaction(event)
        const token = prompt.options.find(option => option.id === 'confirm')?.token
        assert.ok(token)
        assert.equal(await readFile(content, 'utf8'), beforeConfirmation)
        await assert.rejects(respond.respond(other, prompt.prompt_id, token))
        assert.equal((await respond.respond(identity.ownerId, prompt.prompt_id, token)).result.status, 'confirmed')
        await processOneInteraction({ queue, read: store.read, resume: runner.resume, invalidateCredential: async () => {}, diagnose() {} })
        assert.equal((await store.read(nextIdentity))?.status, 'completed')
        assert.equal(providerRounds, 2)
        assert.equal(await readFile(content, 'utf8'), expectedFile)
      }
      await exercise('2', { cwd: '/personal', command: 'printf "resume\\n" >> notes.txt; printf "resume\\n"' }, 'resume\n', 'owner\nconfirmed\nresume\n')
      adminSystemEnabled = true
      await writeFile(join(scratch, 'system-only.txt'), 'service-data\n')
      await exercise('3', { command: 'cat system-only.txt 2>/dev/null', cwd: scratch, scope: 'system' },
        'service-data\n', 'owner\nconfirmed\nresume\n')
    })
  } finally {
    await core.close()
    await pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
    await rm(scratch, { recursive: true, force: true })
  }
})
