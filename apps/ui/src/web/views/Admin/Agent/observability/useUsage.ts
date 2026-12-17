import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAdminStore } from '@/stores/admin'
import { browserDayKey, browserTz } from '@/utils/dateAttribution'
import { excludeDev, includeByok, usageQuery } from '../../Analytics/_shared'

type Counts = { calls: number; tokens_in: number; tokens_out: number; cache_read: number }
type Bucket = Counts & { date: string; cache_write: number; cache_ratio: number }
type Scenario = Counts & { scenario: string; cache_ratio: number; cold_calls?: number; warm_cache_ratio?: number | null }
type Usage = {
  usage_basis: string
  timezone: string
  anchor_date: string
  current_date: string
  today: Bucket
  total: Counts & { cache_ratio: number }
  today_hourly: Bucket[]
  week_daily: Bucket[]
  month_daily: Bucket[]
  by_model: (Counts & { model: string; provider: string | null })[]
  by_scenario: Scenario[]
  by_scenario_week: Scenario[]
  by_scenario_month: Scenario[]
  mcp_summary?: { enabled_users: number; enabled_servers: number; calls_total: number }
}

export function useUsage() {
  const { t } = useI18n()
  const adminStore = useAdminStore()
  const usage = ref<Usage | null>(null)
  const usageLoading = ref(false)
  const error = ref('')
  const activeModel = ref<string | null>(null)
  const selectedDate = ref('')
  const refreshKey = ref(0)
  function refresh() { refreshKey.value++ }
  function toggleModel(model: string) { activeModel.value = activeModel.value === model ? null : model }

  watch([excludeDev, includeByok, selectedDate, activeModel, refreshKey], async (_, __, onCleanup) => {
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => controller.abort())
    usageLoading.value = true
    error.value = ''
    try {
      const params = new URLSearchParams({ timezone: browserTz() })
      if (activeModel.value) params.set('model', activeModel.value)
      // 不传日期时服务端可能返回最近有数据的月份，导致趋势和场景月份错位。
      params.set('date', selectedDate.value || browserDayKey(new Date()))
      const res = await adminStore.authFetch(`/api/v1/admin/agent/usage?${params}${usageQuery('&')}`, { signal })
      if (signal.aborted) return
      if (!res.ok) {
        error.value = t('adminAgentUi.loadFailedStatus', { status: res.status })
        return
      }
      const report = await res.json()
      if (!signal.aborted) usage.value = report
    } catch {
      if (!signal.aborted) error.value = t('chatUi.networkError')
    } finally {
      if (!signal.aborted) usageLoading.value = false
    }
  }, { immediate: true })
  return { usage, usageLoading, error, selectedDate, activeModel, toggleModel, refresh }
}
