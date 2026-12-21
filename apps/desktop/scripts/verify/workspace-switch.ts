import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, realpath, rename, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { _electron, type ElectronApplication, type Page } from 'playwright'
import { expect } from 'playwright/test'
import type { DesktopBridge } from '@gugu/desktop-contracts'
import { createRemoteAuthClient } from '@gugu/auth/client'
import { createDesktopWorkspaces } from '../../src/main/auth/workspaces.ts'

const desktop = dirname(dirname(import.meta.dirname))
const directory = await realpath(await mkdtemp(join(tmpdir(), 'gugu-native-switch-')))
await writeFile(join(directory, '.gugu-smoke'), 'gugu-desktop-smoke-v1')
// 指定隔离测试实例时，用真实服务验收同步回执及落库。
const upstream = process.env.GUGU_WORKSPACE_TEST_API
const credentials = { username: 'fixture_' + randomUUID().slice(0, 8), password: 'Synthetic-workspace-test-123!' }
const auth = createRemoteAuthClient()
if (upstream) await auth.register({ ...credentials, server: upstream, email: credentials.username + '@example.test' })
const upstreamAccount = upstream ? await auth.login({ ...credentials, server: upstream }, randomUUID()) : undefined
const remoteId = upstreamAccount?.user.id ?? randomUUID()
const badId = randomUUID()
async function sendUpstream(path: string, payload?: unknown) {
  const headers = { Authorization: 'Bearer ' + upstreamAccount?.session.token, 'Content-Type': 'application/json' }
  return fetch(upstream + path, { headers, ...(payload ? { method: 'POST', body: JSON.stringify(payload) } : {}) })
}
const publicUser = (id: string) => ({
  id, username: 'synthetic', email: 'native@example.test', displayName: null, isActive: true,
  avatarUrl: null, createdAt: '2026-01-01', imChannels: [], timezone: null, emailSubscribed: false,
})
let revocations = 0
let interrupt = true
type Mutation = { base_version: number; mutation_id: string; sync_id: string; data: unknown; kind?: string; operation?: string; operated_at: string }
const feeds: Record<string, Array<Mutation & { cursor: string; version: number }>> = {
  projects: [{ cursor: '1', version: 1, base_version: 0, mutation_id: randomUUID(), sync_id: randomUUID(),
    operation: 'upsert', operated_at: '2026-01-01T00:00:00.000Z', data: {
      name: '云端已有项目', summary: null, status: 'pending', start_date: null, deadline: null, priority: null,
      client: null, color: null, progress: 0, stages: [], current_stage: null, archived: false,
    } }],
  workspace: [],
}
if (upstreamAccount) {
  const initial = await sendUpstream('/api/v1/sync/projects/push', { mutations: feeds.projects })
  assert.equal(initial.status, 200)
  assert.equal((await initial.json()).results?.[0]?.status, 'applied')
}
async function body(request: AsyncIterable<Buffer>) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks).toString())
}
const fixture = createServer(async (request, response) => {
  if (request.url === '/desktop.html') {
    response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>工作区验证</title>')
    return
  }
  if (request.url === '/api/v1/auth/logout') {
    revocations++
    response.writeHead(204).end()
    return
  }
  let result: unknown
  const route = new URL(request.url ?? '/', 'http://localhost')
  const syncMatch = /^\/api\/v1\/sync\/(projects|workspace)\/(push|pull)$/u.exec(route.pathname)
  if (syncMatch && upstreamAccount) {
    assert.equal(request.headers.authorization, 'Bearer ' + remoteId)
    const upstreamResponse = await sendUpstream(request.url!, request.method === 'POST' ? await body(request) : undefined)
    const raw = await upstreamResponse.text()
    if (syncMatch[2] === 'push' && upstreamResponse.ok && interrupt) {
      interrupt = false
      response.writeHead(503).end()
      return
    }
    response.writeHead(upstreamResponse.status, { 'Content-Type': 'application/json' }).end(raw)
    return
  }
  if (syncMatch) {
    const feed = feeds[syncMatch[1]!]!
    const mode = syncMatch[2]
    assert.equal(request.headers.authorization, 'Bearer ' + remoteId)
    if (mode === 'pull') {
      const cursor = route.searchParams.get('cursor') ?? '0'
      const changes = feed.filter(row => Number(row.cursor) > Number(cursor))
      result = { changes, next_cursor: changes.at(-1)?.cursor ?? cursor, has_more: false }
    } else {
      const input = await body(request)
      const mutation: Mutation = syncMatch[1] === 'projects' ? input.mutations[0] : input
      assert.equal(mutation.base_version, 0)
      const previous = feed.find(row => row.sync_id === mutation.sync_id)
      if (previous) {
        result = { results: [previous.mutation_id === mutation.mutation_id
          ? { ...previous, status: 'applied', replayed: true }
          : { mutation_id: mutation.mutation_id, status: 'conflict', current: previous }] }
      } else {
        const next = { ...mutation, cursor: String(feed.length + 1), version: 1 }
        feed.push(next)
        if (interrupt) {
          interrupt = false
          response.writeHead(503).end()
          return
        }
        result = { results: [{ ...next, status: 'applied' }] }
      }
    }
  }
  if (request.url === '/api/v1/auth/capabilities')
    result = { version: 1, profile: 'self-hosted', registration: 'closed', sync: { projects: true, workspace: true } }
  if (request.url === '/api/v1/auth/login') {
    const id = (await body(request)).username === 'bad' ? badId : remoteId
    result = { token_type: 'bearer', access_token: id, user: publicUser(id) }
  }
  if (request.url === '/api/v1/auth/me') result = publicUser(request.headers.authorization?.slice(7) ?? '')
  response.writeHead(result ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(result ?? {}))
})
await new Promise<void>(resolve => fixture.listen(0, '127.0.0.1', resolve))
const address = fixture.address()
assert.ok(address && typeof address !== 'string')
const origin = 'http://127.0.0.1:' + address.port
const workspaces = await createDesktopWorkspaces(directory, join(directory, 'Gugu-data'), false)
const local = await workspaces.resolve(null)
const bad = await workspaces.resolve({ origin, accountId: badId })
await writeFile(bad.database, 'invalid database')
const socket = '/tmp/gugu-' + randomUUID().slice(0, 12) + '.sock'
let app: ElectronApplication | undefined

type CheckedMethod = 'remoteAccount' | 'remoteLogin' | 'remoteLogout' | 'createBoardProject'
  | 'syncLocalWorkspace' | 'createCalendarEvent' | 'createNote' | 'createCanvas' | 'notes'
async function bridge<M extends CheckedMethod>(page: Page, method: M, ...args: Parameters<DesktopBridge[M]>) {
  const result = await page.evaluate(([channel, args]) => {
    const desktop = (window as unknown as { guguDesktop: Record<string, (...args: unknown[]) => Promise<unknown>> }).guguDesktop
    const invoke = desktop[channel]
    if (!invoke) throw new Error('桌面验证入口不可用')
    return invoke(...args)
  }, [method, args] as const)
  return result as Awaited<ReturnType<DesktopBridge[M]>>
}

try {
  app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'), args: [desktop, '--smoke'],
    env: { ...process.env, GUGU_DESKTOP_TEST_DIRECTORY: directory, GUGU_DESKTOP_DEV_NODE: process.execPath,
      GUGU_DESKTOP_DEV_URL: origin + '/desktop.html', GUGU_DESKTOP_PREVIEW_SOCKET: socket, GUGU_DESKTOP_PREVIEW_SECRET: randomUUID() },
  })
  const pid = app.process().pid
  async function current(expected: string) {
    let window: Page | undefined
    await expect.poll(async () => {
      window = app?.windows().findLast(page => !page.isClosed())
      const account = window && await bridge(window, 'remoteAccount').catch(() => undefined)
      if (account?.ok) return account.result.state
    }, { timeout: 25000 }).toBe(expected)
    assert.ok(window)
    return window
  }
  const login = (page: Page, username: string) =>
    bridge(page, 'remoteLogin', { server: origin, username, password: 'Synthetic-fixture!' })

  let page = await current('signed-out')
  await page.evaluate(() => localStorage.setItem('switch-proof', 'local-only'))
  const project = await bridge(page, 'createBoardProject', { name: '合成本地项目' })
  assert.ok(project.ok, project.ok ? '' : project.error.message ?? '')
  const event = await bridge(page, 'createCalendarEvent', '合成日历活动', '2026-01-01')
  assert.ok(event.ok, event.ok ? '' : event.error.message ?? '')
  const note = await bridge(page, 'createNote', '合成笔记')
  assert.ok(note.ok, note.ok ? '' : note.error.message ?? '')
  const canvas = await bridge(page, 'createCanvas', '合成画布')
  assert.ok(canvas.ok, canvas.ok ? '' : canvas.error.message ?? '')
  const failed = await login(page, 'bad')
  assert.ok(!failed.ok)
  assert.equal(failed.error.code, 'workspace_switch_failed', failed.error.message ?? '')
  assert.equal(await current('signed-out'), page)
  assert.equal(await page.evaluate(() => localStorage.getItem('switch-proof')), 'local-only')

  await login(page, 'synthetic').catch(() => undefined)
  page = await current('connected')
  assert.equal(app.process().pid, pid)
  assert.equal(await page.evaluate(() => localStorage.getItem('switch-proof')), null)
  const target = { origin, accountId: remoteId }
  assert.deepEqual(await bridge(page, 'notes'), { ok: true, result: [] })
  const interrupted = await bridge(page, 'syncLocalWorkspace', target)
  assert.ok(!interrupted.ok)
  assert.equal(interrupted.error.code, 'unavailable')
  const successful = await bridge(page, 'syncLocalWorkspace', target)
  assert.deepEqual(successful, { ok: true, result: { sent: 3, skipped: 1, rejected: 0 } })
  const repeated = await bridge(page, 'syncLocalWorkspace', target)
  assert.deepEqual(repeated, { ok: true, result: { sent: 0, skipped: 4, rejected: 0 } })
  if (upstreamAccount) {
    const projects = await sendUpstream('/api/v1/sync/projects/pull?cursor=0&limit=20')
    const pulledProjects = (await projects.json()).changes
    assert.equal(pulledProjects.length, 2)
    assert.ok(pulledProjects.some((entry: { data: { name: string } }) => entry.data.name === '云端已有项目'))
  } else {
    assert.equal(feeds.projects?.length, 2)
    assert.equal(feeds.workspace?.length, 3)
  }
  const notes = await bridge(page, 'notes')
  assert.ok(notes.ok && notes.result.length === 1)
  const account = await bridge(page, 'remoteAccount')
  assert.ok(account.ok && account.result.state === 'connected' && !account.result.projectSync?.automatic)

  await rename(local.database, local.database + '.fixture')
  await writeFile(local.database, 'invalid database')
  const failedLogout = await bridge(page, 'remoteLogout')
  assert.ok(!failedLogout.ok)
  assert.equal(failedLogout.error.code, 'workspace_switch_failed', failedLogout.error.message ?? '')
  assert.equal(await current('connected'), page)
  assert.equal(revocations, 0)
  await rename(local.database + '.fixture', local.database)

  await bridge(page, 'remoteLogout').catch(() => undefined)
  page = await current('signed-out')
  await expect.poll(() => revocations).toBe(1)
  assert.equal(await page.evaluate(() => localStorage.getItem('switch-proof')), 'local-only')
  assert.equal(app.process().pid, pid)
  console.log('桌面进程保持不变，账号切换失败恢复原窗口，本地同步断线重试与重复执行均不重复写入')
} finally {
  await app?.close().catch(() => undefined)
  await new Promise<void>(resolve => fixture.close(() => resolve()))
  await rm(socket, { force: true })
  await rm(directory, { recursive: true, force: true })
}
