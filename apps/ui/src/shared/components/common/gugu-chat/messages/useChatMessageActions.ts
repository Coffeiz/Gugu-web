import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePreviewStore } from '@/stores/preview'
import { pathFilesApi } from '@/services/api'
import { usePathFileAccess } from '@/services/pathFileAccess'
import { isUnauthorizedResponse } from '@/services/authSession'
import { showAppError } from '@/composables/core/useAppToast'
import { selectionMessageText } from '../../selection/selectionDraft'
import { API_BASE } from '../chatConstants'
import { isImageFile, canPreview, fmtSize } from './messageDisplay'
import { copyTextToClipboard } from './copyTextToClipboard'
import type { ChatFile, ChatMessage } from '../chatTypes'

export function useChatMessageActions(props: { readAttachment?: (id: string) => Promise<Blob> }, messages: () => ChatMessage[] = () => []) {
  const { t } = useI18n()
  const files = usePathFileAccess()
  const copiedId = ref<number | null>(null)

  async function downloadFile(f: ChatFile) {
    if (f.attach_id) {
      let blob: Blob
      if (props.readAttachment) {
        try {
          blob = await props.readAttachment(f.attach_id)
        } catch {
          showAppError(t('filesUi.downloadFailed'))
          return
        }
      } else {
        const res = await fetch(`${API_BASE}/agent/attachment/${f.attach_id}/download`, { credentials: 'include' })
        if (isUnauthorizedResponse(res)) return
        if (!res.ok) { console.error('附件下载失败', res.status); return }
        blob = await res.blob()
      }
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `${f.qq_face ? 'QQ表情' : f.name}.${f.ext}`
      document.body.appendChild(a); a.click()
      setTimeout(() => { URL.revokeObjectURL(url); a.remove() }, 1000)
      return
    }
    if (!f.file_path) return
    try {
      const filename = `${f.qq_face ? 'QQ表情' : f.name}.${f.ext}`
      const localUrl = files.sandboxContentUrl?.(f.file_path, true)
      if (!localUrl) {
        pathFilesApi.downloadSandboxPath(f.file_path, filename)
        return
      }
      const link = document.createElement('a')
      link.href = localUrl
      link.download = filename
      link.click()
    }
    catch (e) { console.error('下载失败', e) }
  }

  const previewStore = usePreviewStore()
  function openFileFromChat(f: ChatFile) {
    if (canPreview(f)) {
      const toPreview = (f: ChatFile) => ({
        contentUrl: f.file_path ? files.sandboxContentUrl?.(f.file_path) ?? pathFilesApi.sandboxContentUrl(f.file_path) : undefined,
        chatLibraryPath: f.file_path,
        mimeType: f.mime,
        sizeBytes: f.size_bytes ?? f.size,
        attach_id: f.attach_id ?? null,
        ...(f.attach_id && props.readAttachment ? { readContent: () => props.readAttachment!(f.attach_id!) } : {}),
        ext: (f.ext || '').toUpperCase(),
        displayName: f.qq_face ? 'QQ表情' : f.name,
        size: fmtSize(f.size_bytes),
        // 真实像素尺寸（有的话）：预览窗口直接按此定尺，不用再靠缩略图猜大小
        imgWidth: f.img_width ?? null,
        imgHeight: f.img_height ?? null,
      })
      const images = new Map<string, ChatFile>()
      if (isImageFile(f)) {
        for (const message of messages()) {
          for (const image of message.files ?? []) {
            const key = image.attach_id || image.file_path
            if (key && isImageFile(image) && canPreview(image)) images.set(key, image)
          }
        }
      }
      const siblings = images.has(f.attach_id || f.file_path || '') ? Array.from(images.values(), toPreview) : []
      previewStore.open(toPreview(f), siblings, true)
      return
    }
    downloadFile(f)
  }

  async function copyMsg(msg: ChatMessage) {
    // 复制消息源 Markdown，保留标题、列表、围栏代码块等语法；渲染后的纯文本会把这些结构压平。
    const copied = await copyTextToClipboard(selectionMessageText(msg.text, msg.references))
    if (!copied) {
      showAppError(t('chatUi.copyFailed'))
      return
    }
    copiedId.value = msg.id
    setTimeout(() => { if (copiedId.value === msg.id) copiedId.value = null }, 1500)
  }

  return { copiedId, downloadFile, openFileFromChat, copyMsg }
}
