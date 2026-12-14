import { onMounted, ref } from 'vue'
import { readAdminUpdateStatus, type UpdateStatus } from '@/services/adminUpdate'

export function useAdminUpdates() {
  const status = ref<UpdateStatus | null>(null)
  const loading = ref(false)
  const failed = ref(false)

  async function loadStatus() {
    if (loading.value) return
    loading.value = true
    failed.value = false
    try {
      status.value = await readAdminUpdateStatus()
    } catch {
      failed.value = true
    } finally {
      loading.value = false
    }
  }

  onMounted(loadStatus)
  return { status, loading, failed, loadStatus }
}
