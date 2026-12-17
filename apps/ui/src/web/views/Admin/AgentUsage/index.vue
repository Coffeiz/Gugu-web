<template>
  <section>
    <header class="page-header">
      <div class="page-title-block">
        <h2 class="page-title">{{ t('agent.usageTitle') }}</h2>
        <p class="page-desc">{{ t('agent.standaloneDescription') }}</p>
      </div>
      <div class="page-header-actions">
        <UsageFilters />
        <SegmentedTabs :model-value="period" :tabs="periods" size="compact" :aria-label="t('adminAnalyticsUi.range')"
          @update:model-value="setPeriod" />
      </div>
    </header>
    <UsagePanel :period="period" />
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import SegmentedTabs from '@/components/common/controls/SegmentedTabs.vue'
import UsageFilters from '../Analytics/components/UsageFilters.vue'
import UsagePanel from '../Agent/observability/components/UsagePanel.vue'

const { t } = useI18n()
const period = ref<'day' | 'week' | 'month'>('day')
const periods = computed(() => [
  { key: 'day', label: t('adminUsageUi.today') },
  { key: 'week', label: t('adminUsageUi.recent7') },
  { key: 'month', label: t('adminUsageUi.recent30') },
])
function setPeriod(value: string) {
  if (value === 'day' || value === 'week' || value === 'month') period.value = value
}
</script>
