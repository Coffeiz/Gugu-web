import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import type { DesktopAgentUsage } from '@gugu/core/desktop'
import { accountBoundaryEpoch } from '@/utils/accountBoundary'

const USAGE_FRESH_MS = 30_000

export const useProfileUsageStore = defineStore('profileUsage', () => {
  const trends = shallowRef<DesktopAgentUsage | null>(null)
  const loading = ref(false)
  let fetchedAt: number | null = null

  watch(accountBoundaryEpoch, () => {
    trends.value = null
    loading.value = false
    fetchedAt = null
  }, { flush: 'sync' })

  async function refresh(load: () => Promise<DesktopAgentUsage | null>) {
    if (loading.value || (fetchedAt !== null && Date.now() - fetchedAt < USAGE_FRESH_MS)) return
    const epoch = accountBoundaryEpoch.value
    loading.value = true
    try {
      const result = await load()
      if (epoch !== accountBoundaryEpoch.value) return
      trends.value = result
      fetchedAt = Date.now()
    } catch (error) {
      if (epoch === accountBoundaryEpoch.value) throw error
    } finally {
      if (epoch === accountBoundaryEpoch.value) loading.value = false
    }
  }

  return { trends, loading, refresh }
})
