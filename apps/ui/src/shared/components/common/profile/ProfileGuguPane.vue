<template>
  <div>
    <template v-if="saasConnected">
      <div class="pm-section">
        <div class="pm-section-label">{{ t('profileGuguUi.cloudEnergy') }}</div>
        <div class="pm-field-row">
          <span class="pm-field-hint">{{ t('profileGuguUi.cloudEnergyPlaceholder') }}</span>
        </div>
      </div>
      <div class="pm-sep"></div>
    </template>
    <div class="pm-section">
      <div class="pm-section-label">{{ desktop ? t('profileGuguUi.customModelUsage') : t('profileGuguUi.tokenUsage') }}</div>
      <TokenTrendChart
        v-if="!usageLoading"
        :labels="trends?.labels ?? []"
        :tokens-in="trends?.tokens_in ?? []"
        :cache-read="trends?.cache_read ?? []"
        :cache-write="trends?.cache_write ?? []"
        :tokens-out="trends?.tokens_out ?? []"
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
import { onActivated, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocalPreferencesAccess } from '@/services/localPreferencesAccess'
import { agentApi } from '@/services/api'
import { authApi } from '@/api/auth'
import { usePreferencesStore } from '@/stores/preferences'
import { showAppError } from '@/composables/core/useAppToast'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import ProfilePersonalityPane from './ProfilePersonalityPane.vue'
import TokenTrendChart from './TokenTrendChart.vue'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'

const { t } = useI18n()
const desktop = useLocalPreferencesAccess()

const prefsStore = usePreferencesStore()
const reopenResume = ref(localStorage.getItem('gugu_reopen_resume') !== '0')
function setReopenResume(value: boolean) { reopenResume.value = value; localStorage.setItem('gugu_reopen_resume', value ? '1' : '0') }

const usageLoading = ref(false)
const saasConnected = ref(false)
const trends = ref<{ labels: string[]; tokens_in: number[]; cache_read: number[]; cache_write: number[]; tokens_out: number[] } | null>(null)
async function loadUsage() {
  usageLoading.value = true
  try {
    trends.value = await (desktop ? desktop.agentUsage() : authApi.getUsageTrends())
  } catch (error) {
    if (desktop) showAppError(error instanceof Error ? error.message : t('desktopSettings.loadUsageFailed'))
  } finally {
    usageLoading.value = false
  }
}

const memoryClearing = ref(false); const memoryMsg = ref(''); const memoryMsgType = ref('ok')
async function clearMemory() { if (!await confirmDialog({ title: t('profileGuguUi.deleteMemoryTitle'), message: t('profileGuguUi.deleteMemoryMessage'), tone: 'danger', confirmText: t('profileGuguUi.deleteMemory') })) return; memoryClearing.value = true; memoryMsg.value = ''; try { await (desktop ? desktop.clearAgentMemory() : agentApi.clearMemory()); memoryMsg.value = t('profileGuguUi.cleared'); memoryMsgType.value = 'ok' } catch (error) { memoryMsg.value = desktop?.isMemoryBusy(error) ? t('profileGuguUi.memoryBusy') : (error instanceof Error ? error.message : '') || t('profileGuguUi.deleteFailed'); memoryMsgType.value = 'err' } finally { memoryClearing.value = false } }
const attachClearing = ref(false); const attachMsg = ref(''); const attachMsgType = ref('ok')
async function clearAttachments() { if (!await confirmDialog({ title: t('profileGuguUi.deleteAttachments'), message: t('profileGuguUi.deleteAttachmentsConfirm'), tone: 'danger', confirmText: t('profileGuguUi.deleteFiles') })) return; attachClearing.value = true; attachMsg.value = ''; try { const result = await (desktop ? desktop.clearAgentAttachments() : agentApi.clearAttachments()); attachMsg.value = result.deleted > 0 ? t('profileGuguUi.attachmentsDeleted', { count: result.deleted }) : t('profileGuguUi.noAttachments'); attachMsgType.value = 'ok' } catch (error) { attachMsg.value = (error instanceof Error ? error.message : '') || t('profileGuguUi.deleteFailed'); attachMsgType.value = 'err' } finally { attachClearing.value = false } }

onActivated(() => {
  void loadUsage()
  saasConnected.value = false
  void desktop?.isSaasConnected?.().then(connected => { saasConnected.value = connected }).catch(() => {})
})
</script>

<style scoped>
</style>
