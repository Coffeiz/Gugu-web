<template>
  <div>
    <div class="pm-section">
      <div class="pm-section-label">{{ desktop ? t('profileGuguUi.customModelUsage') : t('profileGuguUi.tokenUsage') }}</div>
      <TokenTrendChart
        v-if="trends || !usageLoading"
        :labels="trends?.labels ?? emptyLabels"
        :tokens-in="trends?.tokens_in ?? emptySeries"
        :cache-read="trends?.cache_read ?? emptySeries"
        :cache-write="trends?.cache_write ?? emptySeries"
        :tokens-out="trends?.tokens_out ?? emptySeries"
      />
      <div v-else class="ttc-skeleton" aria-busy="true" :aria-label="t('profileGuguUi.tokenTrend')">
        <div class="ttc-skeleton-header" :class="{ 'is-visible': skeletonVisible }">
          <span class="ttc-skeleton-bar is-title"></span>
          <span class="ttc-skeleton-stats">
            <span class="ttc-skeleton-bar is-stat"></span>
            <span class="ttc-skeleton-bar is-stat"></span>
            <span class="ttc-skeleton-bar is-stat"></span>
            <span class="ttc-skeleton-bar is-stat"></span>
          </span>
        </div>
        <div class="ttc-skeleton-chart" :class="{ 'is-visible': skeletonVisible }">
          <div class="ttc-skeleton-yaxis">
            <span class="ttc-skeleton-bar is-tick"></span>
            <span class="ttc-skeleton-bar is-tick"></span>
            <span class="ttc-skeleton-bar is-tick"></span>
            <span class="ttc-skeleton-bar is-tick"></span>
          </div>
          <div class="ttc-skeleton-plot"></div>
        </div>
        <div class="ttc-skeleton-xaxis" :class="{ 'is-visible': skeletonVisible }">
          <span v-for="i in 6" :key="i" class="ttc-skeleton-bar is-date"></span>
        </div>
      </div>
    </div>
    <div class="pm-sep"></div>
    <ProfilePersonalityPane />
    <div class="pm-sep"></div>
    <div v-if="!desktop" class="pm-section"><div class="pm-section-label">{{ t('profileGuguUi.conversation') }}</div><div class="pm-field-row"><div class="pm-field-desc"><span class="pm-field-name">{{ t('profileGuguUi.reopen') }}</span><span class="pm-field-hint">{{ t('profileGuguUi.reopenHint') }}</span></div><div class="pm-style-group"><button class="pm-style-chip" :class="{ active: reopenResume }" @click="setReopenResume(true)">{{ t('profileGuguUi.resume') }}</button><button class="pm-style-chip" :class="{ active: !reopenResume }" @click="setReopenResume(false)">{{ t('profileGuguUi.newConversation') }}</button></div></div></div>
    <div class="pm-sep"></div>
    <div class="pm-section">
      <div class="pm-section-label">{{ t('profileGuguUi.memory') }}</div>
      <div class="pm-field-row"><div class="pm-field-desc"><span class="pm-field-name">{{ t('profileGuguUi.deleteAllMemory') }}</span><span class="pm-field-hint">{{ t('profileGuguUi.memoryHint') }}</span></div><button class="pm-danger-btn" :disabled="memoryClearing" @click="clearMemory">{{ memoryClearing ? t('profileGuguUi.clearing') : t('profileGuguUi.deleteMemory') }}</button></div>
      <div v-if="memoryMsg" class="pm-msg" :class="memoryMsgType">{{ memoryMsg }}</div>
      <div class="pm-field-row"><div class="pm-field-desc"><span class="pm-field-name">{{ t('profileGuguUi.deleteAttachments') }}</span><span class="pm-field-hint">{{ t('profileGuguUi.attachmentsHint') }}</span></div><button class="pm-danger-btn" :disabled="attachClearing" @click="clearAttachments">{{ attachClearing ? t('profileGuguUi.clearing') : t('profileGuguUi.deleteAttachments') }}</button></div>
      <div v-if="attachMsg" class="pm-msg" :class="attachMsgType">{{ attachMsg }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onActivated, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useI18n } from 'vue-i18n'
import { useLocalPreferencesAccess } from '@/services/localPreferencesAccess'
import { agentApi } from '@/services/api'
import { authApi } from '@/api/auth'
import { useProfileUsageStore } from '@/stores/profileUsage'
import { useDelayedSkeleton } from '@/composables/core/useDelayedSkeleton'
import { showAppError } from '@/composables/core/useAppToast'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import ProfilePersonalityPane from './ProfilePersonalityPane.vue'
import TokenTrendChart from './TokenTrendChart.vue'

const { t } = useI18n()
const desktop = useLocalPreferencesAccess()

const reopenResume = ref(localStorage.getItem('gugu_reopen_resume') !== '0')
function setReopenResume(value: boolean) { reopenResume.value = value; localStorage.setItem('gugu_reopen_resume', value ? '1' : '0') }

const usageStore = useProfileUsageStore()
const { trends, loading: usageLoading } = storeToRefs(usageStore)
const skeletonVisible = useDelayedSkeleton(() => !trends.value && usageLoading.value)
const emptyLabels: string[] = []
const emptySeries: number[] = []
async function loadUsage() {
  try {
    await usageStore.refresh(() => desktop ? desktop.agentUsage() : authApi.getUsageTrends())
  } catch (error) {
    if (desktop && !trends.value) showAppError(error instanceof Error ? error.message : t('desktopSettings.loadUsageFailed'))
  }
}

const memoryClearing = ref(false); const memoryMsg = ref(''); const memoryMsgType = ref('ok')
async function clearMemory() { if (!await confirmDialog({ title: t('profileGuguUi.deleteMemoryTitle'), message: t('profileGuguUi.deleteMemoryMessage'), tone: 'danger', confirmText: t('profileGuguUi.deleteMemory') })) return; memoryClearing.value = true; memoryMsg.value = ''; try { await (desktop ? desktop.clearAgentMemory() : agentApi.clearMemory()); memoryMsg.value = t('profileGuguUi.cleared'); memoryMsgType.value = 'ok' } catch (error) { memoryMsg.value = desktop?.isMemoryBusy(error) ? t('profileGuguUi.memoryBusy') : (error instanceof Error ? error.message : '') || t('profileGuguUi.deleteFailed'); memoryMsgType.value = 'err' } finally { memoryClearing.value = false } }
const attachClearing = ref(false); const attachMsg = ref(''); const attachMsgType = ref('ok')
async function clearAttachments() { if (!await confirmDialog({ title: t('profileGuguUi.deleteAttachments'), message: t('profileGuguUi.deleteAttachmentsConfirm'), tone: 'danger', confirmText: t('profileGuguUi.deleteFiles') })) return; attachClearing.value = true; attachMsg.value = ''; try { const result = await (desktop ? desktop.clearAgentAttachments() : agentApi.clearAttachments()); attachMsg.value = result.deleted > 0 ? t('profileGuguUi.attachmentsDeleted', { count: result.deleted }) : t('profileGuguUi.noAttachments'); attachMsgType.value = 'ok' } catch (error) { attachMsg.value = (error instanceof Error ? error.message : '') || t('profileGuguUi.deleteFailed'); attachMsgType.value = 'err' } finally { attachClearing.value = false } }

onActivated(() => {
  void loadUsage()
})
</script>

<style scoped>
.ttc-skeleton {
  border: 1px solid var(--subpanel-border);
  border-radius: var(--radius-xs);
  background: var(--subpanel-bg);
  padding: var(--space-sm) var(--space-md) var(--space-sm);
}
.ttc-skeleton-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
  margin-bottom: var(--space-sm);
  opacity: 0;
  transition: opacity 0.16s ease;
}
.ttc-skeleton-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-md);
}
.ttc-skeleton-chart {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  gap: var(--space-sm);
  align-items: stretch;
  height: 158px;
  opacity: 0;
  transition: opacity 0.16s ease;
}
.ttc-skeleton-yaxis {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-end;
  padding: 2px 0;
}
.ttc-skeleton-plot {
  border-radius: var(--radius-xs);
  background: color-mix(in srgb, var(--content-primary) 5%, transparent);
  animation: ttc-skeleton-pulse 1.5s ease-in-out infinite;
}
.ttc-skeleton-xaxis {
  display: flex;
  justify-content: space-between;
  gap: var(--space-sm);
  padding: var(--space-xs) 0 0 52px;
  opacity: 0;
  transition: opacity 0.16s ease;
}
.ttc-skeleton-header.is-visible,
.ttc-skeleton-chart.is-visible,
.ttc-skeleton-xaxis.is-visible {
  opacity: 1;
}
.ttc-skeleton-bar {
  display: inline-block;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--content-primary) 8%, transparent);
  animation: ttc-skeleton-pulse 1.5s ease-in-out infinite;
}
.ttc-skeleton-bar.is-title { width: 84px; height: 14px; }
.ttc-skeleton-bar.is-stat { width: 72px; height: 12px; }
.ttc-skeleton-bar.is-tick { width: 34px; height: 10px; }
.ttc-skeleton-bar.is-date { width: 36px; height: 10px; }

@keyframes ttc-skeleton-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .ttc-skeleton-plot,
  .ttc-skeleton-bar {
    animation: none;
    opacity: 0.75;
  }
}
</style>
