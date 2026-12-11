import { computed } from 'vue'
import { navPathFor, type NavSeg, type FolderCard } from '@/utils/filesNav'
import { useRememberedFileLibraryNavigation } from './useRememberedFileLibraryNavigation'

export interface FilesNavDeps {
  loadContents: () => void
  clearSelection: () => void
  restore?: boolean
}

export function useFilesNav(deps: FilesNavDeps) {
  const nav = useRememberedFileLibraryNavigation({
    host: 'web', restore: deps.restore, onChange: deps.loadContents,
    valid: (entry): entry is NavSeg => !!entry && typeof entry === 'object' && 'type' in entry
      && typeof entry.type === 'string' && entry.type !== 'folder' && 'name' in entry && typeof entry.name === 'string',
  })
  const navPath = nav.folderStack
  const currentSeg = computed(() => navPath.value.at(-1) ?? null)
  const currentType = computed(() => currentSeg.value?.type ?? 'root')
  const projectSeg = computed(() => navPath.value.find(segment => segment.type === 'project') ?? null)
  const canUpload = computed(() => ['personal', 'project', 'folder', 'workspace'].includes(currentType.value))

  function enterFolder(folder: FolderCard) {
    deps.clearSelection()
    nav.setPath(navPathFor(folder, navPath.value))
  }

  function navigateTo(index: number) {
    if (index < 0 && !navPath.value.length) return
    deps.clearSelection()
    nav.navigateTo(index)
  }

  return {
    navPath, canGoBack: nav.canGoBack, canGoForward: nav.canGoForward,
    goBack: nav.goBack, goForward: nav.goForward,
    currentType, currentSeg, projectSeg, canUpload,
    setPath: nav.setPath, enterFolder, navigateTo,
  }
}
