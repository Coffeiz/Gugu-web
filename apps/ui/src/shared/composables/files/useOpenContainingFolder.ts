import { useRouter } from 'vue-router'
import type { PathFileRef } from '@/services/api'
import { useUiStore } from '@/stores/ui'
import { useFileOpenAccess } from '@/services/fileOpenAccess'
import { errorMessage, showAppError } from '@/composables/core/useAppToast'

export function useOpenContainingFolder() {
  const router = useRouter()
  const uiStore = useUiStore()
  const native = useFileOpenAccess()?.revealLocalEntry

  return async (file: PathFileRef, preferNative = true) => {
    try {
      if (preferNative && native && typeof file.directoryId === 'string') {
        await native(file.directoryId, file.relativePath)
        return
      }
      uiStore.pendingFileTarget = { kind: 'file', pathFile: { ...file, directoryName: '' } }
      await router.push('/files')
    } catch (error) {
      showAppError(errorMessage(error))
    }
  }
}
