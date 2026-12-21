import { _electron as electron } from 'playwright'
import { expect } from 'playwright/test'
import type { ElectronApplication } from 'playwright'
import type { DesktopBridge } from '@gugu/desktop-contracts'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, mkdirSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'

const desktop = resolve(fileURLToPath(new URL('../../', import.meta.url)))
const require = createRequire(import.meta.url)
const appIndex = process.argv.indexOf('--app'),
  executable = appIndex >= 0 ? process.argv[appIndex + 1] : undefined
if (appIndex >= 0 && (!executable || !existsSync(executable)))
  throw new Error('打包应用路径无效')
const temporary = mkdtempSync(join(tmpdir(), 'gugu-electron-smoke-'))
writeFileSync(join(temporary, '.gugu-smoke'), 'gugu-desktop-smoke-v1')
let isolatedExecutable: string | undefined
if (executable) {
  const source = resolve(executable)
  if (process.platform === 'darwin') {
    const application = resolve(source, '../../..')
    if (!application.endsWith('.app')) throw new Error('macOS 应用目录无效')
    cpSync(application, join(temporary, 'application.app'), {
      recursive: true,
      verbatimSymlinks: true,
    })
    isolatedExecutable = join(
      temporary,
      'application.app/Contents/MacOS',
      source.split('/').at(-1)!,
    )
  } else {
    cpSync(dirname(source), join(temporary, 'application'), {
      recursive: true,
      verbatimSymlinks: true,
    })
    isolatedExecutable = join(
      temporary,
      'application',
      source.slice(dirname(source).length + 1),
    )
  }
}
let application: ElectronApplication | undefined
const failures: string[] = []
async function launch() {
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' &&
        !/^(NODE_OPTIONS|NODE_PATH|ELECTRON_RUN_AS_NODE)$/i.test(entry[0]),
    ),
  )
  env.GUGU_DESKTOP_TEST_DIRECTORY = temporary
  // 证明运行时不依赖系统 Node/Python，也不借用开发 PATH。
  env.PATH =
    process.platform === 'win32'
      ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
      : '/usr/bin:/bin'
  application = await electron.launch({
    executablePath: isolatedExecutable ?? require('electron'),
    args: isolatedExecutable ? ['--smoke'] : [desktop, '--smoke'],
    env,
    timeout: 45_000,
  })
  const page = await application.firstWindow({ timeout: 30_000 })
  page.on('pageerror', () => failures.push('renderer-error'))
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) failures.push('unexpected-network')
  })
  await expect.poll(() => page.evaluate(() =>
    (globalThis as { guguDesktop?: DesktopBridge }).guguDesktop?.projectBoard('active', 0)),
  { timeout: 30_000 }).toMatchObject({ ok: true })
  return page
}
try {
  const page = await launch()
  const boundary = await page.evaluate(() => ({
    node: typeof (globalThis as Record<string, unknown>).require,
    process: typeof (globalThis as Record<string, unknown>).process,
    bridge: Object.keys(
      (globalThis as Record<string, unknown>).guguDesktop as object,
    ).sort(),
  }))
  expect(boundary).toEqual({
    node: 'undefined',
    process: 'undefined',
    bridge: expect.arrayContaining(['clients', 'createClient', 'createProject', 'projectBoard', 'receipt', 'sandboxStatus']),
  })
  const created = await page.evaluate(async () => {
    const bridge = (globalThis as { guguDesktop?: DesktopBridge }).guguDesktop!
    return {
      project: await bridge.createProject('本地回归项目😀'),
      contact: await bridge.createClient({ name: '合成联系人小北' }),
    }
  })
  expect(created).toMatchObject({
    project: { ok: true, result: { name: '本地回归项目😀' } },
    contact: { ok: true, result: { name: '合成联系人小北' } },
  })
  await page.evaluate(() => {
    window.open('https://example.invalid/')
  })
  expect(application!.windows()).toHaveLength(1)
  mkdirSync(join(desktop, '.tools'), { recursive: true })
  await page.screenshot({ path: join(desktop, '.tools/electron-smoke.png') })
  await application!.close()
  application = undefined
  const { local } = JSON.parse(readFileSync(join(temporary, 'workspace-registry.json'), 'utf8')) as { local: string }
  expect(existsSync(join(temporary, 'Gugu-data', 'local', '.agent', 'memories'))).toBe(true)
  const db = new DatabaseSync(join(temporary, local, 'core.db'), { readOnly: true })
  let operation: string
  try {
    operation = (
      db
        .prepare(
          "SELECT operation_id FROM core_operation_receipts WHERE method='projects.create'",
        )
        .get() as { operation_id: string }
    ).operation_id
  } finally {
    db.close()
  }
  const reopened = await launch()
  const restored = await reopened.evaluate(async () => {
    const bridge = (globalThis as { guguDesktop?: DesktopBridge }).guguDesktop!
    return { projects: await bridge.projectBoard('active', 0), contacts: await bridge.clients() }
  })
  expect(restored.projects).toMatchObject({
    ok: true, result: { items: expect.arrayContaining([expect.objectContaining({ name: '本地回归项目😀' })]) },
  })
  expect(restored.contacts).toMatchObject({
    ok: true, result: expect.arrayContaining([expect.objectContaining({ name: '合成联系人小北' })]),
  })
  const receipt = await reopened.evaluate(async (id) => {
    const bridge = (globalThis as Record<string, unknown>).guguDesktop as {
      receipt(id: string): Promise<unknown>
    }
    return bridge.receipt(id)
  }, operation)
  expect(receipt).toMatchObject({
    ok: true,
    result: {
      method: 'projects.create',
      result: { name: '本地回归项目😀', version: 1 },
    },
  })
  expect(failures).toEqual([])
  console.log(
    JSON.stringify({
      status: 'passed',
      packaged: Boolean(executable),
      checks: [
        'renderer-boundary',
        'typed-bridge',
        'project-client-create',
        'navigation-denied',
        'restart-persistence',
        'receipt',
        'isolated-path',
      ],
    }),
  )
} finally {
  await application?.close()
  if (dirname(temporary) !== tmpdir()) throw new Error('冒烟清理范围无效')
  rmSync(temporary, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 150,
  })
}
