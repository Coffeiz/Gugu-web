import { watch } from 'vue'
import { accountBoundaryEpoch } from '@/utils/accountBoundary'
import { fileLibraryStateKeys, readFileLibraryPath, saveFileLibraryState } from '@/utils/fileLibraryState'
import { useFolderNavigation } from './useFolderNavigation'

/** 目录结构由宿主提供，恢复、历史操作和账号隔离由文件库统一处理。 */
export function useRememberedFileLibraryNavigation<Entry extends object>(options: {
  host: 'web' | 'desktop'
  valid: (entry: unknown) => entry is Entry
  restore?: boolean
  onChange?: () => void
}) {
  const key = options.host === 'web' ? fileLibraryStateKeys.webPath : fileLibraryStateKeys.desktopPath
  const nav = useFolderNavigation({
    initial: options.restore === false ? [] : readFileLibraryPath(key, options.valid),
    onChange: options.onChange,
  })
  let epoch = accountBoundaryEpoch.value
  watch(nav.folderStack, path => {
    if (epoch === accountBoundaryEpoch.value) saveFileLibraryState(key, path)
  }, { flush: 'sync' })
  watch(accountBoundaryEpoch, value => {
    nav.reset()
    epoch = value
  }, { flush: 'sync' })
  return nav
}
