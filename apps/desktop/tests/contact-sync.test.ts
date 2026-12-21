import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { CoreHost } from '../src/main/core-host.js'
import { createDesktopProjectSync } from '../src/main/auth/project-sync.js'

it.each(['managed', 'self-hosted'] as const)('%s 桌面联系人双向同步，回执不会产生重复上传', async provider => {
  const root = await mkdtemp(join(tmpdir(), 'contact-sync-'))
  const entry = fileURLToPath(new URL('../../../packages/core/dist/runtime/transport/stdio.js', import.meta.url))
  const desktop = await CoreHost.launch(process.execPath, entry, join(root, 'core.db'))
  try {
    const session = {
      origin: 'https://sync.example.test', accountId: randomUUID(), token: 'a'.repeat(43),
      provider, projectSync: true, workspaceSync: true, contactSync: true,
    } as const
    const changes: Array<{ cursor: string; data: { name: string } | null; version: number }> = []
    const uploads: Array<{ sync_id: string; base_version: number; data: unknown }> = []
    const sync = createDesktopProjectSync(desktop, async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/entitlement')) return Response.json({ allowed: true })
      if (url.pathname.endsWith('/contacts/push')) {
        const mutation = JSON.parse(String(init?.body))
        uploads.push(mutation)
        const change = { ...mutation, cursor: String(changes.length + 1), version: mutation.base_version + 1 }
        changes.push(change)
        return Response.json({ results: [{ ...change, status: 'applied' }] })
      }
      const cursor = url.searchParams.get('cursor') ?? '0'
      const rows = url.pathname.includes('/contacts/') ? changes.slice(Number(cursor)) : []
      if (url.pathname.endsWith('/push')) throw new Error('未预期的上传')
      return Response.json({ changes: rows, next_cursor: rows.at(-1)?.cursor ?? cursor, has_more: false })
    })
    const data = { name: '小北', email: null, phone: null, address: null, notes: '合成备注' }
    const first = { kind: 'contact', sync_id: randomUUID(), version: 1, cursor: '1', operated_at: new Date().toISOString(), data }
    changes.push(first)
    expect((await sync(session)).workspace).toMatchObject({ initialized: true })
    const list = () => desktop.request<Array<{ id: number; name: string }>>('clients.list')
    const [row] = await list()
    expect(row).toMatchObject(data)
    await desktop.request('clients.update', { id: row!.id, fields: { name: '小南' } })
    await sync.background(session, new Set(['push-local']))
    expect(changes[1]?.data?.name).toBe('小南')
    expect(changes[1]).toMatchObject({ sync_id: first.sync_id, version: 2 })
    await sync(session)
    expect(uploads).toHaveLength(1)
    changes.push({ ...first, version: 3, cursor: '3', data: null })
    await sync.background(session, new Set(['pull-contacts']))
    expect(await list()).toEqual([])
    await sync(session)
    expect(uploads).toHaveLength(1)
    const local = await desktop.request<{ id: number }>('clients.create', data)
    await sync.background(session, new Set(['push-local']))
    expect(uploads[1]).toMatchObject({ base_version: 0, data })
    expect(uploads[1]?.sync_id).not.toBe(first.sync_id)
    await desktop.request('clients.delete', { id: local.id })
    await sync.background(session, new Set(['push-local']))
    expect(uploads[2]).toMatchObject({ sync_id: uploads[1]?.sync_id, base_version: 1, data: null })
    await sync(session)
    expect(await list()).toEqual([])
    expect(uploads).toHaveLength(3)
  } finally {
    await desktop.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30000)
