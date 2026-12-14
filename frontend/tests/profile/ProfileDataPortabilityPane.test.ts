// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import ProfileDataPortabilityPane from '@/components/common/profile/ProfileDataPortabilityPane.vue'

const mocks = vi.hoisted(() => ({
  createExport: vi.fn(),
  importJobs: [] as Array<Record<string, unknown>>,
  listExports: vi.fn().mockResolvedValue([]),
  createBrowserDownloadTicket: vi.fn(),
  listImports: vi.fn(),
  resumeImport: vi.fn(),
  deleteImport: vi.fn(),
  confirm: vi.fn(),
}))

vi.mock('@/services/api', () => ({
  dataPortabilityApi: {
    createExport: mocks.createExport,
    preview: vi.fn().mockResolvedValue({ categories: {
      projects: { count: 1 }, files: { bytes: 12 }, conversations: { bytes: 30 }, drafts: { bytes: 8 },
    }, format_version: '1.0' }),
    listExports: mocks.listExports,
    createBrowserDownloadTicket: mocks.createBrowserDownloadTicket,
    listImports: mocks.listImports,
    resumeImport: mocks.resumeImport,
    deleteImport: mocks.deleteImport,
  },
}))

vi.mock('@/composables/core/useConfirmDialog', () => ({ confirmDialog: mocks.confirm }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string, args?: { size?: string }) => args?.size ?? key }) }))

let app: ReturnType<typeof createApp> | undefined
let host: HTMLDivElement | undefined

function mountPane() {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(ProfileDataPortabilityPane)
  app.mount(host)
  return host
}

async function flushUi() {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

beforeEach(() => {
  mocks.importJobs = [
    { id: 'failed-job', status: 'failed', mode: 'incremental', stage: 'failed', preview: null },
    { id: 'preflight-job', status: 'preview_ready', mode: 'preflight', stage: 'preview_ready', preview: {} },
    { id: 'completed-job', status: 'completed', mode: 'incremental', stage: 'completed', preview: {} },
  ]
  mocks.listImports.mockImplementation(async () => [...mocks.importJobs])
  mocks.resumeImport.mockImplementation(async (id: string) => ({
    ...mocks.importJobs.find(job => job.id === id), import_token: 'temporary-token',
  }))
  mocks.deleteImport.mockReset().mockResolvedValue(undefined)
  mocks.confirm.mockReset().mockResolvedValue(true)
})

afterEach(() => {
  app?.unmount()
  host?.remove()
  app = undefined
  host = undefined
})

describe('数据迁移导入任务历史', () => {
  it('允许删除失败和预检任务；增量导入完成时说明当前不支持撤回', async () => {
    const root = mountPane()
    await flushUi()

    const cards = root.querySelectorAll('.data-jobs')[0].querySelectorAll('.data-job')
    const failedActions = cards[0].querySelector('.data-job-actions')!
    const preflightActions = cards[1].querySelector('.data-job-actions')!
    const completed = cards[2]
    expect(failedActions.textContent).toContain('profileDataUi.deleteImport')
    expect(preflightActions.textContent).toContain('profileDataUi.deleteImport')
    expect(completed.querySelector('.data-job-actions')?.textContent).not.toContain('profileDataUi.undoReplace')
    expect(completed.textContent).toContain('profileDataUi.incrementalNoRollback')

    ;(failedActions.querySelector('button') as HTMLButtonElement).click()
    await flushUi()
    expect(mocks.confirm).toHaveBeenCalledOnce()
    expect(mocks.deleteImport).toHaveBeenCalledWith('failed-job')
    expect(root.textContent).not.toContain('failed-job')
  })
})

it('即使支持保存选择器，也只触发同源浏览器下载，凭证不进入链接', async () => {
  mocks.listExports.mockResolvedValueOnce([{ id: 'export', status: 'ready', download_available: true }])
  const picker = vi.fn()
  vi.stubGlobal('showSaveFilePicker', picker)
  const path = '/api/v1/data-portability/exports/export/download/browser'
  mocks.createBrowserDownloadTicket.mockResolvedValueOnce({ url: 'https://example.invalid' + path + '?unused=1' })
  const links: HTMLAnchorElement[] = []
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    links.push(this)
  })
  try {
    const root = mountPane()
    await flushUi()
    const button = root.querySelector<HTMLButtonElement>('.data-job-actions .pm-save-btn')!
    button.click()
    button.click()
    await flushUi()
    expect(mocks.createBrowserDownloadTicket).toHaveBeenCalledWith('export')
    expect(picker).not.toHaveBeenCalled()
    expect(links).toHaveLength(1)
    expect(links[0]!.href).toBe(window.location.origin + path)
    expect(links[0]!.hasAttribute('download')).toBe(true)
    expect(links[0]!.isConnected).toBe(false)
    expect(button.disabled).toBe(false)
  } finally {
    click.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('下载凭证过期时提示错误并允许重试', async () => {
  mocks.listExports.mockResolvedValueOnce([{ id: 'export', status: 'ready', download_available: true }])
  mocks.createBrowserDownloadTicket.mockRejectedValueOnce(new Error('归档已过期'))
  const root = mountPane()
  await flushUi()
  const button = root.querySelector<HTMLButtonElement>('.data-job-actions .pm-save-btn')!
  button.click()
  await flushUi()
  expect(root.textContent).toContain('归档已过期')
  expect(button.disabled).toBe(false)
})


it('文件开关合计项目、文件库与附件，关闭时保留对话及草稿类别', async () => {
  const root = mountPane()
  await flushUi()
  const total = () => root.querySelector('.data-summary-total')?.textContent
  const [files, drafts] = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
  expect(total()).toBe('50 B')
  drafts.click()
  await flushUi()
  expect(total()).toBe('42 B')
  drafts.click()
  files.click()
  await flushUi()
  expect(total()).toBe('0 B')
  expect(root.querySelector('.data-option')?.textContent).toContain('50 B')
  root.querySelector<HTMLButtonElement>('.pm-save-btn')!.click()
  await flushUi()
  expect(mocks.createExport).toHaveBeenCalledWith(['projects', 'conversations', 'drafts'], expect.any(String))
})
