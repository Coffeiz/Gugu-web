// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { useReferenceSuggest } from '@/composables/mind/useReferenceSuggest'
import { searchAccessKey, type FileBatch, type SearchAccess } from '@/services/searchAccess'
import { accountBoundaryEpoch } from '@/utils/accountBoundary'
import ReferenceSuggestMenu from '@/components/common/content/ReferenceSuggestMenu.vue'
import { webSearchAccess } from '@web/search/access'

const { refSuggest } = vi.hoisted(() => ({ refSuggest: vi.fn() }))
vi.mock('@/services/mindAccess', () => ({ useMindAccess: () => ({ refSuggest }) }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(), useI18n: () => ({ t: (key: string) => key }),
}))

let app: ReturnType<typeof createApp>
afterEach(() => {
  app?.unmount()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  refSuggest.mockReset()
})

function mount() {
  vi.useFakeTimers()
  const requests: { signal: AbortSignal; receive: (batch: FileBatch) => void; finish: () => void }[] = []
  const streamFiles: SearchAccess['streamFiles'] = async (_, refs, signal, receive) => {
    expect(refs).toBe(true)
    await new Promise<void>(finish => requests.push({ signal, receive, finish }))
  }
  let picker!: ReturnType<typeof useReferenceSuggest>
  const choose = vi.fn()
  app = createApp({
    setup() {
      picker = useReferenceSuggest(20, true)
      return () => h(ReferenceSuggestMenu, {
        show: true, query: '合成', items: picker.items.value, active: picker.active.value,
        loading: picker.loading.value, partial: picker.partial.value, onChoose: choose,
      })
    },
  })
  app.provide(searchAccessKey, { streamFiles } as SearchAccess)
  app.mount(document.createElement('div'))
  return { picker, requests, choose }
}

const batch = (start: number, count: number): FileBatch => ({
  items: Array.from({ length: count }, (_, i) => ({ title: '文件' + (start + i), id: String(start + i), kind: 'file' })),
  done: false, partial: false, scanned: start + count,
})

it('磁盘未结束即可选择业务对象，批次追加不改变选中项，状态在末尾且长列表只渲染可视行', async () => {
  const { picker, requests, choose } = mount()
  refSuggest.mockResolvedValue([{ type: 'project', label: '合成项目', id: 1 }])
  picker.search('合成')
  await vi.advanceTimersByTimeAsync(21)
  expect(picker.items.value[0]?.label).toBe('合成项目')
  expect(picker.loading.value).toBe(true)
  requests[0].receive(batch(0, 64))
  picker.move(1)
  for (let i = 1; i < 100; i++) requests[0].receive(batch(i * 64, 64))
  await nextTick()
  expect(picker.items.value).toHaveLength(6401)
  expect(picker.items.value[picker.active.value].label).toBe('文件0')
  expect(document.querySelectorAll('.search-list-item').length).toBeLessThan(50)
  const status = document.querySelector('[role=status]')!
  expect(status.nextElementSibling).toBeNull()
  expect(status.textContent).toBe('common.searching')
  document.querySelector('.search-list-item.on')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  expect(choose).toHaveBeenCalledWith(expect.objectContaining({ label: '文件0' }))
  picker.move(-2)
  await nextTick()
  await nextTick()
  expect(document.querySelector('.search-list-item.on')?.textContent).toContain('文件6399')
  requests[0].finish()
  await vi.advanceTimersByTimeAsync(0)
  expect(status.textContent).toBe('common.searchComplete')
})

it('空引用不扫盘，新输入立即取消旧扫描，迟到批次和账号切换不会留下旧数据', async () => {
  const { picker, requests } = mount()
  refSuggest.mockResolvedValue([])
  picker.search('')
  await vi.advanceTimersByTimeAsync(21)
  expect(requests).toHaveLength(0)
  picker.search('合')
  await vi.advanceTimersByTimeAsync(21)
  picker.search('合成')
  expect(requests[0].signal.aborted).toBe(true)
  requests[0].receive(batch(0, 1))
  expect(picker.items.value).toHaveLength(0)
  await vi.advanceTimersByTimeAsync(21)
  requests[1].receive(batch(1, 1))
  accountBoundaryEpoch.value++
  expect(requests[1].signal.aborted).toBe(true)
  expect(picker.items.value).toHaveLength(0)
})

it('Web 分片跨越中文字符仍能读取，缺少结束帧时保留结果并报告中断', async () => {
  const bytes = new TextEncoder().encode(JSON.stringify(batch(1, 1)) + '\n')
  vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })))
  const receive = vi.fn()
  await expect(webSearchAccess.streamFiles!(['合成'], true, new AbortController().signal, receive)).rejects.toThrow()
  expect(receive).toHaveBeenCalledWith(batch(1, 1))
})

it('顶栏文件先返回时可以立即操作，业务失败保留命中，关闭停止搜索', async () => {
  const { default: GlobalSearch } = await import('@/components/common/layout/GlobalSearch.vue')
  const { createPinia } = await import('pinia')
  const { createRouter, createMemoryHistory } = await import('vue-router')
  vi.useFakeTimers()
  let signal!: AbortSignal
  let finish!: () => void
  const access: SearchAccess = {
    async query() { throw new Error('合成业务异常') },
    async queryNotes() { return { groups: [] } },
    async streamFiles(_query, _refs, abort, receive) {
      signal = abort
      receive(batch(0, 64))
      await new Promise<void>(resolve => { finish = resolve })
    },
  }
  app = createApp(GlobalSearch)
  app.use(createPinia())
  app.use(createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }] }))
  app.provide(searchAccessKey, access)
  const host = document.createElement('div')
  app.mount(host)
  const input = host.querySelector('input')!
  input.value = '合成'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await vi.advanceTimersByTimeAsync(130)
  expect(document.querySelector('.search-list-item')?.textContent).toContain('文件0')
  expect(document.querySelector('.gs-scroll')?.lastElementChild?.textContent).toBe('common.searching')
  finish()
  await vi.advanceTimersByTimeAsync(0)
  expect(document.querySelector('.gs-scroll')?.lastElementChild?.textContent).toBe('common.desktopSearchPartial')
  input.value = '新词'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await vi.advanceTimersByTimeAsync(130)
  expect(signal.aborted).toBe(false)
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(signal.aborted).toBe(true)
})
