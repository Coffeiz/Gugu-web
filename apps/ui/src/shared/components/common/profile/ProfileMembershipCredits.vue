<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RemoteCreditBalances } from '@gugu/auth/contracts'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import SkeletonBlock from '@/components/common/feedback/skeleton/SkeletonBlock.vue'

const props = defineProps<{ load: () => Promise<RemoteCreditBalances | null> }>()
const { t, locale } = useI18n()
const balances = shallowRef<RemoteCreditBalances | null>(null)
const state = ref<'loading' | 'ready' | 'error' | 'unavailable'>('loading')
let active = true

async function refresh() {
  state.value = 'loading'
  try {
    const result = await props.load()
    if (!active) return
    balances.value = result
    state.value = result ? 'ready' : 'unavailable'
  } catch {
    if (active) state.value = 'error'
  }
}

function format(amount: number) {
  return new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(amount)
}

onMounted(refresh)
onUnmounted(() => { active = false })
</script>

<template>
  <section v-if="state !== 'unavailable'" class="pm-section membership-credits">
    <div v-if="state === 'error'" class="summary-card summary-error" role="status">
      <span>{{ t('profileGuguUi.creditsLoadFailed') }}</span>
      <ActionButton variant="secondary" fit @click="refresh">{{ t('profileGuguUi.creditsRetry') }}</ActionButton>
    </div>
    <div v-else class="summary-grid" :aria-busy="state === 'loading'">
      <section v-if="state === 'loading' || balances?.plan" class="summary-card">
        <h3>{{ t('auth.membership') }}</h3>
        <SkeletonBlock v-if="state === 'loading'" style="--skeleton-width: 90px; --skeleton-height: 20px" />
        <strong v-else class="membership-level">{{ balances?.plan === 'free' ? t('auth.freeMembership') : balances?.plan?.toUpperCase() }}</strong>
      </section>
      <section class="summary-card">
        <h3>{{ t('auth.creditBalance') }}</h3>
        <SkeletonBlock v-if="state === 'loading'" style="--skeleton-width: 100px; --skeleton-height: 26px" />
        <template v-else-if="balances">
          <div class="credit-total"><strong>{{ format(balances.freeRemaining + balances.paid) }}</strong> {{ t('profileGuguUi.creditsUnit') }}</div>
          <dl class="credit-breakdown">
            <div><dt>{{ t('profileGuguUi.monthlyFreeCredits') }}</dt><dd>{{ format(balances.freeRemaining) }}</dd></div>
            <div><dt>{{ t('profileGuguUi.paidCredits') }}</dt><dd>{{ format(balances.paid) }}</dd></div>
          </dl>
        </template>
      </section>
    </div>
  </section>
</template>

<style scoped>
.membership-credits { padding-block-end: 0; }
.summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: var(--space-sm); }
.summary-card {
  display: grid; align-content: start; gap: var(--space-sm); min-width: 0;
  padding: var(--space-md); border: 1px solid var(--subpanel-border);
  border-radius: var(--radius-sm); background: var(--subpanel-bg);
}
.summary-card h3 { margin: 0; font-size: var(--font-size-xs); color: var(--content-secondary); }
.membership-level { font-size: var(--font-size-lg); }
.credit-total, .credit-breakdown { font-variant-numeric: tabular-nums; }
.credit-total { color: var(--content-secondary); font-size: var(--font-size-xs); }
.credit-total strong { font-size: 26px; line-height: 1; color: var(--content-primary); }
.credit-breakdown { display: flex; flex-wrap: wrap; gap: var(--space-xs) var(--space-md); margin: 0; font-size: var(--font-size-xs); }
.credit-breakdown div { display: flex; gap: var(--space-xs); }
.credit-breakdown dt { color: var(--content-secondary); }
.credit-breakdown dd { margin: 0; }
.summary-error { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; }
</style>
