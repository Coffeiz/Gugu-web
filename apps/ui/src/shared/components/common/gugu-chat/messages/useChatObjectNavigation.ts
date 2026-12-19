import { useI18n } from 'vue-i18n'
import type { Router } from 'vue-router'
import { useMindRefActions } from '@/composables/mind/useMindRefActions'
import { isWorkspaceFileReference } from '@/composables/mind/fileReference'
import type { ChatReference } from '../chatTypes'

export function useChatObjectNavigation(props: {
  openPlatformObject?: (type: string, id: number) => Promise<boolean>
  openPlatformReference?: (reference: Pick<ChatReference, 'type' | 'id'>) => Promise<boolean>
}, router: Router, _chatTip: (text: string) => void) {
  const { t } = useI18n()
  const { openMindRef } = useMindRefActions()

  async function onReferenceClick(reference: Pick<ChatReference, 'type' | 'id' | 'selection'>) {
    if (reference.type === 'folder' && !isWorkspaceFileReference(reference.id)) {
      _chatTip(t('mindUi.referenceMissing'))
      return
    }
    try {
      if (await props.openPlatformReference?.(reference)) return
      if (!await openMindRef(reference.type, reference.id, { preferPreview: !!reference.selection, revealUnsupportedFile: !!reference.selection }) && reference.type === 'folder')
        _chatTip(t('mindUi.referenceMissing'))
    } catch (error) {
      _chatTip(error instanceof Error ? error.message : t('mindUi.referenceMissing'))
    }
  }

  async function openChatObject(type: string, id: number) {
    if (type === 'project' || type === 'event' || type === 'client') {
      await onReferenceClick({ type, id })
      return
    }
    const paths: Record<string, string> = {
      canvas: '/canvases', note: '/notes', 'scheduled-task': '/schedules',
    }
    const path = paths[type]
    if (path) {
      try {
        if (await props.openPlatformObject?.(type, id)) return
      } catch (error) {
        _chatTip(error instanceof Error ? error.message : t('mindUi.referenceMissing'))
        return
      }
      // 已在目标页且 query 完全相同时，router.push 是 no-op，页面收不到任何变化；
      // 派发自定义事件让已挂载的页面直接响应（页面侧三种入口都接了同一处理函数）。
      if (router.currentRoute.value.path === path
        && router.currentRoute.value.query.object_id === String(id)) {
        window.dispatchEvent(new CustomEvent('gugu:open-object', { detail: { type, id } }))
        return
      }
      await router.push({ path, query: { object_id: String(id) } })
    }
  }

  return { onReferenceClick, openChatObject }
}
