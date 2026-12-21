<template>
  <div class="agent-memory-page">
    <header class="page-header">
      <div class="page-title-block">
        <h2 class="page-title">{{ t('adminExtraUi.memoryTitle') }}</h2>
        <p class="page-desc">{{ t('adminExtraUi.memoryDescription') }}</p>
      </div>
    </header>
    <SegmentedTabs v-model="activeTab" :tabs="tabs" :aria-label="t('adminExtraUi.memoryCategory')" class="admin-page-tabs" />
    <div class="admin-page-panels admin-page-panel-stack">
      <template v-if="activeTab === 'maintenance'">
        <MemoryMaintenanceSettings />
        <MemoryMaintenancePanel />
      </template>
      <MemoryRecallPanel v-else />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import SegmentedTabs from '@/components/common/controls/SegmentedTabs.vue'
import MemoryMaintenancePanel from '../Agent/memory/components/MemoryMaintenancePanel.vue'
import MemoryRecallPanel from '../Agent/memory/components/MemoryRecallPanel.vue'
import MemoryMaintenanceSettings from '../Agent/memory/components/MemoryMaintenanceSettings.vue'
const activeTab = ref('maintenance')
const { t } = useI18n()
const tabs = computed(() => [{ key: 'maintenance', label: t('adminExtraUi.maintenance') }, { key: 'retrieval', label: t('adminExtraUi.retrieval') }])
</script>

<style scoped>
.agent-memory-page { min-height: 100%; display: flex; flex-direction: column; }
</style>
