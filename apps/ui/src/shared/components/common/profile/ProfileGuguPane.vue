<template>
  <div>
    <!-- 咕咕云积分：只在桌面端有 creditBalances 桥时渲染（Web 整块隐藏）。
         三种状态都占同一块高度：骨架 → 卡片 / 失败行，数据到了面板内容不会下移。 -->
    <template v-if="hasCreditBridge && creditState !== 'unavailable'">
      <div class="pm-section">
        <div class="pm-section-label">{{ t('profileGuguUi.credits') }}</div>

        <div v-if="creditState === 'loading' || creditState === 'idle'" class="credit-grid" role="status" :aria-label="t('profileGuguUi.creditsLoading')">
          <div v-for="slot in 2" :key="slot" class="credit-card" aria-hidden="true">
            <span class="credit-label"><SkeletonBlock style="--skeleton-width: 76px; --skeleton-height: 11px" /></span>
            <span class="credit-value"><SkeletonBlock style="--skeleton-width: 104px; --skeleton-height: 26px" /></span>
            <span class="credit-hint"><SkeletonBlock style="--skeleton-width: 132px; --skeleton-height: 10px" /></span>
          </div>
        </div>

        <div v-else-if="creditState === 'error'" class="credit-error">
          <span class="credit-error-text">{{ t('profileGuguUi.creditsLoadFailed') }}</span>
          <ActionButton variant="secondary" fit @click="loadCredits">{{ t('profileGuguUi.creditsRetry') }}</ActionButton>
        </div>

        <div v-else-if="credits" class="credit-grid">
          <div class="credit-card" :class="{ 'is-empty': credits.freeRemaining <= 0 }">
            <span class="credit-label">{{ t('profileGuguUi.monthlyFreeCredits') }}</span>
            <span class="credit-value">
              <strong>{{ formatCredits(credits.freeRemaining) }}</strong>
              <em>{{ t('profileGuguUi.creditsUnit') }}</em>
            </span>
            <span class="credit-hint" :class="{ 'is-warning': credits.freeRemaining <= 0 }">{{ credits.freeRemaining > 0 ? t('profileGuguUi.monthlyFreeCreditsHint') : t('profileGuguUi.freeCreditsExhausted') }}</span>
          </div>
          <div class="credit-card is-paid" :class="{ 'is-empty': credits.paid <= 0 }">
            <span class="credit-label">{{ t('profileGuguUi.paidCredits') }}</span>
            <span class="credit-value">
              <strong>{{ formatCredits(credits.paid) }}</strong>
              <em>{{ t('profileGuguUi.creditsUnit') }}</em>
            </span>
            <span class="credit-hint">{{ credits.paid > 0 ? t('profileGuguUi.paidCreditsHint') : t('profileGuguUi.paidCreditsEmpty') }}</span>
          </div>
        </div>
      </div>
      <div class="pm-sep"></div>
    </template>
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
    </div>
    <div class="pm-sep"></div>
    <div class="pm-section">
      <div class="pm-section-label">{{ t('profileGuguUi.decisionGuard') }}</div>
      <div class="pm-field-row">
        <div class="pm-field-desc">
          <span class="pm-field-name">{{ t('profileGuguUi.decisionGuard') }}</span>
          <span class="pm-field-hint">{{ t('profileGuguUi.decisionGuardHint') }}</span>
        </div>
        <ToggleSwitch
          :model-value="prefsStore.decisionGuardEnabled"
          :aria-label="t('profileGuguUi.toggleDecisionGuard')"
          @update:model-value="prefsStore.saveDecisionGuardEnabled($event)"
        />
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
import { onActivated, onDeactivated, ref } from 'vue'
import { storeToRefs } from 'pinia'
import type { RemoteCreditBalances } from '@gugu/auth/contracts'
import { useI18n } from 'vue-i18n'
import { useLocalPreferencesAccess } from '@/services/localPreferencesAccess'
import { agentApi } from '@/services/api'
import { authApi } from '@/api/auth'
import { usePreferencesStore } from '@/stores/preferences'
import { useProfileUsageStore } from '@/stores/profileUsage'
import { showAppError } from '@/composables/core/useAppToast'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import ProfilePersonalityPane from './ProfilePersonalityPane.vue'
import TokenTrendChart from './TokenTrendChart.vue'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import SkeletonBlock from '@/components/common/feedback/skeleton/SkeletonBlock.vue'

const { t, locale } = useI18n()
const desktop = useLocalPreferencesAccess()

const prefsStore = usePreferencesStore()
const reopenResume = ref(localStorage.getItem('gugu_reopen_resume') !== '0')
function setReopenResume(value: boolean) { reopenResume.value = value; localStorage.setItem('gugu_reopen_resume', value ? '1' : '0') }

const usageStore = useProfileUsageStore()
const { trends, loading: usageLoading } = storeToRefs(usageStore)
const emptyLabels: string[] = []
const emptySeries: number[] = []
const credits = ref<RemoteCreditBalances | null>(null)
/** idle → loading → ready / error / unavailable（桥返回 null 时按旧行为整块隐藏）。 */
const creditState = ref<'idle' | 'loading' | 'ready' | 'error' | 'unavailable'>('idle')
const hasCreditBridge = !!desktop?.creditBalances
let creditRequest = 0

function formatCredits(amount: number) {
  return new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(amount)
}

async function loadCredits() {
  if (!desktop?.creditBalances) return
  const request = ++creditRequest
  creditState.value = 'loading'
  try {
    const result = await desktop.creditBalances()
    if (request !== creditRequest) return
    credits.value = result
    creditState.value = result ? 'ready' : 'unavailable'
  } catch {
    // 失败不再静默成「无数据」：给一行错误 + 重试按钮，余额本身保持上一次的值不显示。
    if (request !== creditRequest) return
    credits.value = null
    creditState.value = 'error'
  }
}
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
  void loadCredits()
})
onDeactivated(() => { creditRequest++ })
</script>

<style scoped>
/* 积分卡片与下方 TokenTrendChart 的 ttc-card 同一套表面：--subpanel-bg + 1px --subpanel-border。
   两列网格，窄面板退回单列；卡片本身不设最小宽度，数字长到四位也不会撑破网格。 */
.credit-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-sm); }
.credit-card {
  display: flex; flex-direction: column; gap: var(--space-xs);
  min-width: 0; padding: var(--space-md) var(--space-md) var(--space-sm);
  border: 1px solid var(--subpanel-border); border-radius: var(--radius-xs); background: var(--subpanel-bg);
}
/* 三行都锁 min-height：骨架块本身比文字矮，行盒高度与真实态一致，
   数据到达时面板内容不会上下跳（骨架卡 81px → 真实卡 93px 会跳 12px）。 */
.credit-label { display: flex; align-items: center; min-height: 15px; font-size: 12px; font-weight: var(--font-weight-semibold); color: var(--content-secondary); }
/* 余额是这块唯一的主角：26px 粗体 + tabular-nums，数字位数变化时宽度不抖。 */
.credit-value { display: flex; align-items: baseline; gap: 6px; min-height: 30px; }
.credit-value strong { font-size: 26px; line-height: 1.15; font-weight: 700; letter-spacing: -0.01em; color: var(--action-primary); font-variant-numeric: tabular-nums; }
.credit-value em { font-style: normal; font-size: 12px; color: var(--content-tertiary); }
.credit-hint { display: flex; align-items: center; min-height: 18px; font-size: 12px; line-height: 1.5; color: var(--content-tertiary); }
.credit-hint.is-warning { color: var(--status-warning); }
/* 额度包是次级信息：数字回到正文色，不跟免费积分抢主色。 */
.credit-card.is-paid .credit-value strong { color: var(--content-primary); }
/* 余额为 0：整卡弱化，免费卡改用警告色说明「正在扣额度包」。 */
.credit-card.is-empty .credit-value strong { color: var(--content-tertiary); }
.credit-card.is-empty .credit-label { color: var(--content-tertiary); }

.credit-error {
  display: flex; align-items: center; justify-content: space-between; gap: var(--space-sm);
  min-height: 93px; padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--subpanel-border); border-radius: var(--radius-xs); background: var(--subpanel-bg);
}
.credit-error-text { font-size: 12px; color: var(--content-secondary); }

@media (max-width: 620px) { .credit-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
