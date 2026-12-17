// @vitest-environment jsdom
import { createApp, nextTick } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n'
import { browserDayKey } from '@/utils/dateAttribution'
import AgentUsage from '@web/views/Admin/AgentUsage/index.vue'
import { excludeDev, includeByok } from '@web/views/Admin/Analytics/_shared'

const { authFetch } = vi.hoisted(() => ({ authFetch: vi.fn() }))
vi.mock('@/stores/admin', () => ({ useAdminStore: () => ({ authFetch }) }))

vi.mock('@/components/admin/AdminLineChart.vue', () => ({
  default: { props: ['values', 'labels'], template: '<output>{{ values.join(",") }}</output>' },
}))

const day = { date: '2026-05-31', calls: 7, tokens_in: 2000, tokens_out: 100, cache_read: 500, cache_ratio: 0.25 }
const report = {
  today: day, total: day, today_hourly: [day], week_daily: [day, { ...day, calls: 3 }],
  by_scenario_week: [{ ...day, scenario: 'chat', calls: 10, tokens_in: 4000, cache_read: 1000 }],
  current_date: day.date, anchor_date: day.date, by_model: [],
  mcp_summary: { enabled_users: 1, enabled_servers: 2, calls_total: 19 },
}
let app: ReturnType<typeof createApp>
afterEach(() => {
  app.unmount()
  excludeDev.value = includeByok.value = false
  authFetch.mockReset()
})

it('用量页独立加载用量，支持切换趋势指标及周期，保留 MCP 汇总', async () => {
  authFetch.mockResolvedValue(Response.json(report))
  const host = document.createElement('div')
  app = createApp(AgentUsage)
  app.use(i18n).mount(host)
  await vi.waitFor(() => expect(host.querySelector('output')?.textContent).toBe('7'))
  const tab = (name: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
    .find(el => el.textContent === i18n.global.t('adminUsageUi.' + name))!
  tab('cacheRate').click()
  await nextTick()
  expect(host.querySelector('output')?.textContent).toBe('25')
  tab('recent7').click()
  await nextTick()
  expect(host.querySelector('output')?.textContent).toBe('25,25')
  expect(host.textContent).toContain(i18n.global.t('adminUsageUi.calls') + '10')
  expect(host.textContent).toContain(i18n.global.t('adminUsageUi.mcpCallsTotal') + '19')
  expect(authFetch).toHaveBeenCalledOnce()
  expect(authFetch.mock.calls[0]![0]).toMatch(/^\/api\/v1\/admin\/agent\/usage\?/)
})

it('快速切换共用筛选时，晚到的旧统计不能覆盖新数据', async () => {
  let finish!: (response: Response) => void
  authFetch.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve }))
    .mockResolvedValueOnce(Response.json(report))
  const host = document.createElement('div')
  app = createApp(AgentUsage)
  app.use(i18n).mount(host)
  excludeDev.value = includeByok.value = true
  await vi.waitFor(() => expect(host.querySelector('output')?.textContent).toBe('7'))
  const params = new URLSearchParams(authFetch.mock.calls[1]![0].split('?')[1])
  expect(params.get('include_byok')).toBe('true')
  expect(params.get('exclude_dev')).toBe('true')
  finish(Response.json({ ...report, today_hourly: [{ ...day, calls: 99 }] }))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(host.querySelector('output')?.textContent).toBe('7')
})

it('模型筛选只改变趋势图，周月摘要仍按全部场景汇总并加权计算缓存率', async () => {
  const full = {
    ...report,
    by_model: [{ ...day, model: 'model-a', provider: 'provider-a' }],
    month_daily: [{ ...day, calls: 40 }],
    by_scenario_month: [
      { ...day, scenario: 'chat', calls: 30, tokens_in: 3000, cache_read: 1500, cache_ratio: 0.5 },
      { ...day, scenario: 'mcp', calls: 10, tokens_in: 1000, cache_read: 0, cache_ratio: 0 },
    ],
  }
  authFetch.mockResolvedValueOnce(Response.json(full)).mockResolvedValueOnce(Response.json({
    ...full, today_hourly: [{ ...day, calls: 1 }], week_daily: [{ ...day, calls: 2 }], month_daily: [{ ...day, calls: 3 }],
  }))
  const host = document.createElement('div')
  app = createApp(AgentUsage)
  app.use(i18n).mount(host)
  await vi.waitFor(() => expect(host.querySelector('output')?.textContent).toBe('7'))
  const buttons = () => Array.from(host.querySelectorAll('button'))
  buttons().find(button => button.textContent?.includes('model-a'))!.click()
  await vi.waitFor(() => expect(host.querySelector('output')?.textContent).toBe('1'))
  expect(new URLSearchParams(authFetch.mock.calls[1]![0].split('?')[1]).get('model')).toBe('model-a')
  for (const [period, chart, calls, rate] of [['recent7', '2', '10', '25.0%'], ['recent30', '3', '40', '37.5%']] as const) {
    buttons().find(button => button.textContent === i18n.global.t('adminUsageUi.' + period))!.click()
    await nextTick()
    expect(host.querySelector('output')?.textContent).toBe(chart)
    expect(host.textContent).toContain(i18n.global.t('adminUsageUi.calls') + calls)
    expect(host.textContent).toContain(i18n.global.t('adminUsageUi.cacheRate') + rate)
  }
})

it('初次加载明确请求浏览器当天，切换日期后沿用选择', async () => {
  authFetch.mockImplementation(async () => Response.json(report))
  const host = document.createElement('div')
  app = createApp(AgentUsage)
  app.use(i18n).mount(host)
  const dateAt = (index: number) => new URLSearchParams(authFetch.mock.calls[index]![0].split('?')[1]).get('date')
  expect(dateAt(0)).toBe(browserDayKey(new Date()))
  await vi.waitFor(() => expect(host.querySelector('output')?.textContent).toBe('7'))
  host.querySelector<HTMLButtonElement>('button[aria-label="2026-05-30"]')!.click()
  await nextTick()
  expect(dateAt(1)).toBe('2026-05-30')
  includeByok.value = true
  await nextTick()
  expect(dateAt(2)).toBe('2026-05-30')
})
