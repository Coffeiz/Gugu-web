<template>
    <div v-if="usageLoading && !usage" class="admin-state">{{ t('adminUsageUi.loading') }}</div>
  <template v-else-if="usage">
    <p class="usage-note">{{ usage.usage_basis }} · {{ t('adminUsageUi.timezone') }}: {{ usage.timezone }}</p>
    <div class="usage-summary"><div v-for="item in summary" :key="item.label" class="usage-stat-card"><div class="usc-label">{{ item.label }}</div><div class="usc-num">{{ item.value }}</div><div class="usc-sub">{{ t('adminUsageUi.total') }} {{ item.total }}</div></div></div>
    <div v-if="usage.mcp_summary" class="usage-summary mcp-summary"><div class="usage-stat-card"><div class="usc-label">{{ t('adminUsageUi.mcpEnabledUsers') }}</div><div class="usc-num">{{ usage.mcp_summary.enabled_users }}</div><div class="usc-sub">{{ t('adminUsageUi.mcpAggregateOnly') }}</div></div><div class="usage-stat-card"><div class="usc-label">{{ t('adminUsageUi.mcpEnabledServers') }}</div><div class="usc-num">{{ usage.mcp_summary.enabled_servers }}</div><div class="usc-sub">{{ t('adminUsageUi.mcpAggregateOnly') }}</div></div><div class="usage-stat-card"><div class="usc-label">{{ t('adminUsageUi.mcpCallsTotal') }}</div><div class="usc-num">{{ usage.mcp_summary.calls_total }}</div><div class="usc-sub">{{ t('adminUsageUi.mcpAggregateOnly') }}</div></div></div>
    <div class="config-card chart-card"><div class="chart-header"><div class="metric-tabs"><SegmentedTabs v-model="activeMetric" :tabs="metrics" :aria-label="t('adminUsageUi.model')" size="compact" /><span v-if="activeModel" class="model-filter-tag">{{ activeModel }}</span></div><div class="date-nav" :class="{ 'is-single': props.period === 'day' }"><button class="date-arrow" @click="shiftAnchor(-1)">‹</button><span class="chart-range">{{ chartRangeLabel }}</span><button class="date-arrow" :disabled="!canGoNext" @click="shiftAnchor(1)">›</button></div></div><AdminLineChart :labels="chartData.map((d: any) => formatChartDate(d.date))" :values="chartValues" :unit="metrics.find(m => m.key === activeMetric)?.unit || ''" :y-max="activeMetric === 'cache_ratio' ? 100 : undefined" /></div>
    <UsageScenarioTable v-if="hasScenarioRows" :rows="scenarioRows" :format-number="fmtNum" />
    <div v-if="usage.by_model.length" class="config-card"><div class="card-head"><div class="card-title-block"><h3>{{ t('adminUsageUi.model') }}</h3><p>{{ t('adminUsageUi.modelHint') }}</p></div><button v-if="activeModel" class="clear-model-btn" @click="toggleModel(activeModel)">{{ t('adminUsageUi.clearFilter') }}</button></div><div class="model-table"><div class="mt-row mt-head"><span>{{ t('adminUsageUi.modelName') }}</span><span>{{ t('adminUsageUi.calls') }}</span><span>{{ t('adminUsageUi.input') }}</span><span>{{ t('adminUsageUi.output') }}</span><span>{{ t('adminUsageUi.cacheRead') }}</span></div><div v-for="model in usage.by_model" :key="usageModelKey(model)" class="mt-row mt-clickable" :class="{ 'mt-active': activeModel === model.model, 'mt-dimmed': activeModel && activeModel !== model.model }" @click="toggleModel(model.model)"><span class="mt-model">{{ model.model }}<em>{{ model.provider }}</em></span><span>{{ model.calls }}</span><span>{{ fmtNum(model.tokens_in) }}</span><span>{{ fmtNum(model.tokens_out) }}</span><span>{{ fmtNum(model.cache_read) }}</span></div></div></div>
    <div v-if="!usage.by_model.length && !chartData.some((day: any) => day.calls > 0)" class="admin-state admin-state--compact">{{ t('adminUsageUi.noData') }}</div>
  </template>
</template>
<script setup lang="ts">
import { computed, ref, toRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useUsage } from '../useUsage'
import { usageModelKey } from '../usageModelKey'
import AdminLineChart from '@/components/admin/AdminLineChart.vue'
import UsageScenarioTable from './UsageScenarioTable.vue'
const props = defineProps<{
  period: 'day' | 'week' | 'month'
  excludeDev: boolean
  includeByok: boolean
}>()
const selectedDate = ref('')
const { usage, usageLoading, activeModel, activeMetric, metrics, toggleModel, fmtNum } = useUsage({
  excludeDev: toRef(props, 'excludeDev'),
  includeByok: toRef(props, 'includeByok'),
  date: selectedDate,
})
const { t } = useI18n()
const chartData = computed(() => props.period === 'day'
  ? (usage.value?.today_hourly || [])
  : (usage.value?.[props.period === 'week' ? 'week_daily' : 'month_daily'] || []))
const chartValues = computed(() => chartData.value.map((day: any) => {
  if (activeMetric.value !== 'cache_ratio') return Number(day[activeMetric.value] || 0)
  return day.tokens_in > 0 && day.cache_ratio != null ? Number(day.cache_ratio) * 100 : null
}))
const chartRangeLabel = computed(() => props.period === 'day' ? usage.value?.today?.date || '' : `${chartData.value[0]?.date || ''} – ${chartData.value.at(-1)?.date || ''}`)
function shiftedAnchor(base: string, offset: number) {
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
const canGoNext = computed(() => {
  const base = selectedDate.value || usage.value?.anchor_date
  const current = usage.value?.current_date
  return Boolean(base && current && shiftedAnchor(base, 1) <= current)
})
function shiftAnchor(offset: number) {
  const base = selectedDate.value || usage.value?.anchor_date
  if (!base) return
  const nextDate = shiftedAnchor(base, offset)
  if (usage.value?.current_date && nextDate > usage.value.current_date) return
  selectedDate.value = nextDate
}
function formatChartDate(date: string) {
  return props.period === 'day' ? date : date.slice(5)
}
// 场景表跟随右上角的日 / 周 / 月视图。
const scenarioRows = computed(() => props.period === 'day' ? (usage.value?.by_scenario || []) : (usage.value?.[props.period === 'week' ? 'by_scenario_week' : 'by_scenario_month'] || []))
const hasScenarioRows = computed(() => scenarioRows.value.length > 0)
const summary = computed(() => {
  if (!usage.value) return []
  const source = props.period === 'day' ? usage.value.today : chartData.value.reduce((total: any, day: any) => ({
    calls: total.calls + Number(day.calls || 0),
    tokens_in: total.tokens_in + Number(day.tokens_in || 0),
    tokens_out: total.tokens_out + Number(day.tokens_out || 0),
    cache_read: total.cache_read + Number(day.cache_read || 0),
    cache_write: total.cache_write + Number(day.cache_write || 0),
  }), { calls: 0, tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0 })
  const ratio = source.tokens_in ? source.cache_read / source.tokens_in : 0
  const periodLabel = props.period === 'day' ? t('adminUsageUi.today') : props.period === 'week' ? t('adminUsageUi.recent7') : t('adminUsageUi.recent30')
  return [{ label: `${periodLabel}${t('adminUsageUi.calls')}`, value: source.calls, total: usage.value.total.calls }, { label: t('adminUsageUi.input'), value: fmtNum(source.tokens_in), total: fmtNum(usage.value.total.tokens_in) }, { label: t('adminUsageUi.output'), value: fmtNum(source.tokens_out), total: fmtNum(usage.value.total.tokens_out) }, { label: t('adminUsageUi.cacheRead'), value: fmtNum(source.cache_read), total: fmtNum(usage.value.total.cache_read) }, { label: t('adminUsageUi.cacheRate'), value: `${(ratio * 100).toFixed(1)}%`, total: `${((usage.value.total.cache_ratio || 0) * 100).toFixed(1)}%` }]
})
</script>
<style scoped>
.date-nav{display:flex;align-items:center;gap:var(--space-sm)}.date-nav.is-single{gap:var(--space-xs)}.date-arrow{width:24px;height:24px;padding:0;border:1px solid rgba(255,255,255,.09);border-radius:6px;background:rgba(255,255,255,.04);color:rgba(255,255,255,.6);cursor:pointer}.date-arrow:disabled{opacity:.3;cursor:default}.chart-range{min-width:118px;text-align:center}.date-nav.is-single .chart-range{min-width:0}
.usage-note{margin:0 0 var(--space-md);color:rgba(255,255,255,.34);font-size:11px;line-height:1.5}
.mt-row { border-bottom-color: var(--panel-divider); }
.metric-tabs { align-items: center; }
.model-filter-tag { height: 26px; box-sizing: border-box; align-items: center; line-height: 1.2; }
</style>
