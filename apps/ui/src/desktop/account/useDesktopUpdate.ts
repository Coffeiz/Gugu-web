import { useI18n } from 'vue-i18n'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { DesktopUpdateBridge, DesktopUpdateCommand, DesktopUpdateStatus } from '@gugu/desktop-contracts'

export function useDesktopUpdate() {
  const { t } = useI18n()

  const status = ref<DesktopUpdateStatus>()
  const busy = ref(false)
  const feedback = ref('')
  const bridge = (window as Window & { guguDesktopUpdate?: DesktopUpdateBridge }).guguDesktopUpdate
  let unsubscribe: (() => void) | undefined
  const messages: Partial<Record<DesktopUpdateStatus['state'], string>> = {
    disabled: 'pageUi.updateDisabled',
    checking: 'pageUi.checkingUpdate',
    downloading: 'pageUi.downloadingUpdate',
    downloaded: 'pageUi.updateReady',
    installing: 'pageUi.closingWorkbench',
    failed: 'pageUi.updateFailed',
  }
  const verified = computed(() => status.value?.downloadOnly && status.value.state === 'downloaded')
  const message = computed(() => verified.value ? 'pageUi.testUpdateVerified' : status.value && messages[status.value.state])
  const actions: Partial<Record<DesktopUpdateStatus['state'], { label: string; command: DesktopUpdateCommand }>> = {
    idle: { label: 'pageUi.checkUpdate', command: 'check' },
    failed: { label: 'pageUi.recheckUpdate', command: 'check' },
    available: { label: 'pageUi.downloadUpdate', command: 'download' },
    downloaded: { label: 'pageUi.installRestart', command: 'install' },
  }
  const action = computed(() => verified.value
    ? { label: 'pageUi.repeatUpdateTest', command: 'download' as const }
    : status.value && actions[status.value.state])

  async function run(command: DesktopUpdateCommand) {
    if (!bridge || busy.value) return
    busy.value = true
    feedback.value = ''
    try {
      const result = await bridge.command(command)
      if (result.ok === false) {
        feedback.value = result.error.message
        return
      }
      status.value = result.result
      if (command === 'check' && status.value.state === 'idle') feedback.value = t('pageUi.upToDate')
    } catch {
      feedback.value = t('pageUi.updateStatusFailed')
    } finally {
      busy.value = false
    }
  }

  onMounted(() => {
    unsubscribe = bridge?.onStatusChanged(next => { feedback.value = ''; status.value = next })
    void run('status')
  })
  onBeforeUnmount(() => unsubscribe?.())
  return { status, busy, feedback, message, action, run, verified }
}
