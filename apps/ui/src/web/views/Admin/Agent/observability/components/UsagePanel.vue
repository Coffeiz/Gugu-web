<template>
  <div class="usage-content" :aria-busy="usageLoading">
    <div v-if="error" class="admin-state" role="alert">
      {{ error }}
      <RefreshButton :title="t('adminAnalyticsUi.refresh')" @click="refresh" />
    </div>
    <div v-else-if="!usage" class="admin-state" role="status">{{ t('adminUsageUi.loading') }}</div>
    <template v-else>
      <p class="usage-note">{{ usage.usage_basis }} · {{ t('adminUsageUi.timezone') }}: {{ usage.timezone }}</p>
      <div v-for="group in summaries" :key="group.key" class="usage-summary">
        <div v-for="item in group.items" :key="item.label" class="usage-stat-card">
          <div>{{ item.label }}</div>
          <strong>{{ item.value }}</strong>
          <div>{{ item.caption }}</div>
        </div>
      </div>
      <section class="config-card">
        <header>
          <SegmentedTabs :model-value="activeMetric" :tabs="metrics" :aria-label="t('adminUsageUi.trends')"
            size="compact" @update:model-value="setMetric" />
          <button v-if="activeModel" class="filter" :title="t('adminUsageUi.clearFilter')" @click="toggleModel(activeModel)">
            {{ activeModel }} ×
          </button>
          <div class="date-nav">
            <button :aria-label="shiftedAnchor(-1)" @click="shiftAnchor(-1)">‹</button>
            <span>{{ chartRangeLabel }}</span>
            <button :aria-label="shiftedAnchor(1)" :disabled="shiftedAnchor(1) > usage.current_date" @click="shiftAnchor(1)">›</button>
          </div>
        </header>
        <AdminLineChart :labels="chartData.map(day => formatChartDate(day.date))" :values="chartValues"
          :unit="activeMetric === 'cache_ratio' ? '%' : ''" :y-max="activeMetric === 'cache_ratio' ? 100 : undefined" />
      </section>
      <UsageScenarioTable v-if="scenarioRows.length" :rows="scenarioRows" :format-number="fmtTok" />
      <section v-if="usage.by_model.length" class="config-card">
        <header>
          <div>
            <h3>{{ t('adminUsageUi.model') }}</h3>
            <p>{{ t('adminUsageUi.modelHint') }}</p>
          </div>
          <button v-if="activeModel" class="filter" @click="toggleModel(activeModel)">{{ t('adminUsageUi.clearFilter') }}</button>
        </header>
        <div class="table-scroll">
          <table>
            <thead><tr>
              <th v-for="key in ['modelName', 'calls', 'input', 'output', 'cacheRead']" :key="key" scope="col">{{ t('adminUsageUi.' + key) }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="model in usage.by_model" :key="usageModelKey(model)" :class="{ selected: activeModel === model.model }"
                @click="toggleModel(model.model)">
                <th scope="row">
                  <button :aria-pressed="activeModel === model.model">{{ model.model }} <small>{{ model.provider }}</small></button>
                </th>
                <td>{{ model.calls }}</td>
                <td>{{ fmtTok(model.tokens_in) }}</td>
                <td>{{ fmtTok(model.tokens_out) }}</td>
                <td>{{ fmtTok(model.cache_read) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <div v-else-if="!chartData.some(day => day.calls > 0)" class="admin-state admin-state--compact">{{ t('adminUsageUi.noData') }}</div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import AdminLineChart from '@/components/admin/AdminLineChart.vue'
import SegmentedTabs from '@/components/common/controls/SegmentedTabs.vue'
import RefreshButton from '@/components/common/controls/RefreshButton.vue'
import { fmtTok } from '@/utils/chartKit'
import { useUsage } from '../useUsage'
import { usageModelKey } from '../usageModelKey'
import UsageScenarioTable from './UsageScenarioTable.vue'

const props = defineProps<{ period: 'day' | 'week' | 'month' }>()
const { t } = useI18n()
const { usage, usageLoading, error, selectedDate, activeModel, toggleModel, refresh } = useUsage()
const metrics = computed(() => [
  { key: 'calls', label: t('adminUsageUi.calls') },
  { key: 'tokens_in', label: t('adminUsageUi.input') },
  { key: 'tokens_out', label: t('adminUsageUi.output') },
  { key: 'cache_ratio', label: t('adminUsageUi.cacheRate') },
  { key: 'cache_write', label: t('adminUsageUi.cacheWrite') },
] as const satisfies { key: string; label: string }[])
const activeMetric = ref<typeof metrics.value[number]['key']>('calls')
function setMetric(key: string) {
  const metric = metrics.value.find(item => item.key === key)
  if (metric) activeMetric.value = metric.key
}
const chartData = computed(() => props.period === 'day'
  ? (usage.value?.today_hourly || [])
  : (usage.value?.[props.period === 'week' ? 'week_daily' : 'month_daily'] || []))
const chartValues = computed(() => chartData.value.map(day => {
  if (activeMetric.value !== 'cache_ratio') return day[activeMetric.value]
  return day.tokens_in > 0 && day.cache_ratio != null ? day.cache_ratio * 100 : null
}))
const chartRangeLabel = computed(() => props.period === 'day' ? usage.value?.today?.date || '' : `${chartData.value[0]?.date || ''} – ${chartData.value.at(-1)?.date || ''}`)
function shiftedAnchor(offset: number) {
  const base = selectedDate.value || usage.value?.anchor_date
  if (!base) return ''
  const next = new Date(`${base}T00:00:00Z`)
  if (props.period === 'week') next.setUTCDate(next.getUTCDate() + offset * 7)
  else if (props.period === 'month') {
    // 先归一到月初，避免 5 月 31 日加一个月溢出到 7 月。
    next.setUTCDate(1)
    next.setUTCMonth(next.getUTCMonth() + offset)
  }
  else next.setUTCDate(next.getUTCDate() + offset)
  return next.toISOString().slice(0, 10)
}
function shiftAnchor(offset: number) {
  const date = shiftedAnchor(offset)
  if (usage.value && date <= usage.value.current_date) selectedDate.value = date
}
function formatChartDate(date: string) {
  return props.period === 'day' ? date : date.slice(5)
}
// 场景表跟随右上角的日 / 周 / 月视图。
const scenarioRows = computed(() => props.period === 'day' ? (usage.value?.by_scenario || []) : (usage.value?.[props.period === 'week' ? 'by_scenario_week' : 'by_scenario_month'] || []))

const summaries = computed(() => {
  const report = usage.value
  if (!report) return []
  const { total, mcp_summary: mcp } = report
  // 趋势按选中模型过滤，摘要与全量场景表共用同一统计范围。
  const source = props.period === 'day' ? report.today : scenarioRows.value.reduce((sum, row) => ({
    calls: sum.calls + row.calls,
    tokens_in: sum.tokens_in + row.tokens_in,
    tokens_out: sum.tokens_out + row.tokens_out,
    cache_read: sum.cache_read + row.cache_read,
  }), { calls: 0, tokens_in: 0, tokens_out: 0, cache_read: 0 })
  const percent = (ratio: number) => (ratio * 100).toFixed(1) + '%'
  const stat = (label: string, value: string | number, all: string | number) =>
    ({ label, value, caption: t('adminUsageUi.total') + ' ' + all })
  const groups = [{ key: 'usage', items: [
    stat(t('adminUsageUi.calls'), source.calls, total.calls),
    stat(t('adminUsageUi.input'), fmtTok(source.tokens_in), fmtTok(total.tokens_in)),
    stat(t('adminUsageUi.output'), fmtTok(source.tokens_out), fmtTok(total.tokens_out)),
    stat(t('adminUsageUi.cacheRead'), fmtTok(source.cache_read), fmtTok(total.cache_read)),
    stat(t('adminUsageUi.cacheRate'), percent(source.tokens_in ? source.cache_read / source.tokens_in : 0), percent(total.cache_ratio || 0)),
  ] }]
  if (mcp) {
    const caption = t('adminUsageUi.mcpAggregateOnly')
    groups.push({ key: 'mcp', items: [
      { label: t('adminUsageUi.mcpEnabledUsers'), value: mcp.enabled_users, caption },
      { label: t('adminUsageUi.mcpEnabledServers'), value: mcp.enabled_servers, caption },
      { label: t('adminUsageUi.mcpCallsTotal'), value: mcp.calls_total, caption },
    ] })
  }
  return groups
})
</script>

<style scoped>
.usage-content {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-md);
  padding: var(--admin-page-header-gap) var(--admin-page-inset) var(--admin-page-bottom);
  color: var(--content-primary);
}
.usage-summary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-md);
}
.usage-stat-card { flex: 1 1 136px; box-sizing: border-box; }
.usage-stat-card, .config-card {
  min-width: 0;
  padding: var(--space-lg);
  border: 1px solid var(--panel-glass-border);
  border-radius: var(--card-radius);
  background: var(--panel-glass-bg);
  box-shadow: var(--elevation-card);
}
.usage-stat-card, .usage-note, .date-nav, .usage-content :deep(header p), small {
  color: var(--content-secondary);
  font-size: var(--font-size-sm);
  overflow-wrap: anywhere;
}
.usage-stat-card strong {
  display: block;
  margin: var(--space-sm) 0;
  font-size: 26px;
  line-height: 1.2;
  color: var(--content-primary);
  font-variant-numeric: tabular-nums;
}
.usage-note, .usage-content :deep(header p) { margin: 0; line-height: 1.6; }
.usage-content :deep(header h3) { font-size: 14px; margin: 0 0 var(--space-xs); }
.usage-content :deep(header) { margin-bottom: var(--space-md); }
header, .date-nav { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-sm); }
header { justify-content: space-between; }
.date-nav { margin-left: auto; font-variant-numeric: tabular-nums; }
.date-nav button, .filter {
  min-width: 26px;
  min-height: 26px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  background: var(--surface-glass);
  color: var(--content-primary);
  cursor: pointer;
}
.filter { padding: 0 var(--space-sm); overflow-wrap: anywhere; font-size: var(--font-size-sm); }
.date-nav button:disabled { opacity: .35; cursor: default; }
.usage-content :deep(.table-scroll) { overflow-x: auto; }
.usage-content :deep(table) { width: 100%; border-collapse: collapse; font-size: 13px; }
.usage-content :deep(:is(th, td)) {
  padding: 10px var(--space-sm);
  text-align: right;
  white-space: nowrap;
  border-bottom: 1px solid var(--panel-divider);
  font-variant-numeric: tabular-nums;
  color: var(--content-secondary);
}
.usage-content :deep(th:first-child) { text-align: left; }
.usage-content :deep(thead th) { font-size: 11px; font-weight: 500; }
.usage-content :deep(tbody th) { font-weight: 400; color: var(--content-primary); }
tbody tr, tbody button { cursor: pointer; }
tbody button { padding: 0; border: 0; background: none; font: inherit; color: inherit; }
tbody tr:hover, .date-nav button:enabled:hover, .filter:hover { background: var(--surface-glass-hover); }
tbody tr.selected { background: var(--action-soft-hover); }
</style>
