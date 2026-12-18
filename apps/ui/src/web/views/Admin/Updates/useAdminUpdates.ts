import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { readReleaseStatus, type ReleaseStatus, startAdminUpdate, readAdminUpdateStatus, type UpdateStatus } from '@/services/adminUpdate'

export function useAdminUpdates() {
  const { t } = useI18n()
  const status = ref<UpdateStatus | null>(null)
  const release = ref<ReleaseStatus>()
  const loading = ref(false)
  const failed = ref(false)

  async function loadStatus(refresh = true) {
    if (loading.value) return
    loading.value = true
    failed.value = false
    try {
      const [deployment, discovery] = await Promise.allSettled([readAdminUpdateStatus(), readReleaseStatus(refresh)])
      if (deployment.status === 'fulfilled') status.value = deployment.value
      else failed.value = true
      release.value = discovery.status === 'fulfilled' ? discovery.value : undefined
    } finally {
      loading.value = false
    }
  }

  async function start() {
    const current = status.value
    if (loading.value || !current || !('task' in current) || current.task.phase !== 'ready') return
    loading.value = true
    try {
      if (!await confirmDialog({ title: t('adminUpdateUi.apply'), message: t('adminUpdateUi.confirm'),
        confirmText: t('adminUpdateUi.apply'), tone: 'danger' })) return
      await startAdminUpdate(current.task.id)
      current.task.phase = 'running'
    } catch { failed.value = true }
    finally { loading.value = false }
  }

  onMounted(() => loadStatus(false))
  return { status, release, loading, failed, loadStatus, start }
}
