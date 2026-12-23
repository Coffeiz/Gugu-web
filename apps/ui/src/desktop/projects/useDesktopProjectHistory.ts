import { desktopData } from '@desktop/bridge/bridge'
import { DESKTOP_PROJECTS_UNDO_CONTEXT } from '@gugu/core/desktop'
import { showAppError, showAppNotice } from '@/composables/core/useAppToast'
import { i18n } from '@/i18n'
import { useProjectStore } from '@/stores/projects'

type HistoryEntry = { operation_id?: unknown; can_undo?: boolean; can_redo?: boolean }

/** 桌面项目看板的撤销：删除项目后可用 Cmd+Z 撤回或重做，不需要额外的按钮。 */
export function useDesktopProjectHistory() {
  const projectStore = useProjectStore()
  const t = i18n.global.t
  return async (mode: 'undo' | 'redo') => {
    const history = await desktopData.undoPreview(DESKTOP_PROJECTS_UNDO_CONTEXT) as Record<typeof mode, HistoryEntry | null> | null
    const entry = history?.[mode]
    const available = mode === 'undo' ? entry?.can_undo : entry?.can_redo
    if (!available || typeof entry?.operation_id !== 'string') {
      showAppNotice(t(mode === 'undo' ? 'errors.undoUnavailable' : 'errors.redoUnavailable'))
      return
    }
    const requestId = crypto.randomUUID()
    const apply = mode === 'undo' ? desktopData.undoApply : desktopData.undoRedo
    await apply(DESKTOP_PROJECTS_UNDO_CONTEXT, entry.operation_id, requestId)
    const refreshed = await projectStore.fetchProjects()
    if (projectStore.deletedLoaded) await projectStore.fetchDeletedProjects()
    if (!refreshed) {
      showAppError(t(mode === 'undo' ? 'errors.undoCompletedRefreshFailed' : 'errors.redoCompletedRefreshFailed'))
      return
    }
    showAppNotice(t(mode === 'undo' ? 'errors.undoCompleted' : 'errors.redoCompleted'))
  }
}
