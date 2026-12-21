import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { showAppError } from '@/composables/core/useAppToast'
import { splitMindTitleBody } from '@/composables/mind/useMindEditor'
import type { MindNoteCreate } from '@/services/api'

export function useNoteMarkdownTransfer(createNote: (data: MindNoteCreate) => Promise<void>) {
  const { t } = useI18n()
  const markdownInput = ref<HTMLInputElement | null>(null)
  const importing = ref(false)

  async function importMarkdown(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file || importing.value) return
    importing.value = true
    try {
      let contentMd = ''
      if (/\.(md|markdown)$/i.test(file.name)) {
        try {
          contentMd = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
        } catch {
          showAppError(t('mindThreePane.invalidMarkdownFile'))
          return
        }
      }
      if (!contentMd.trim() || contentMd.includes('\0')) {
        showAppError(t('mindThreePane.invalidMarkdownFile'))
        return
      }
      await createNote({ contentMd, title: splitMindTitleBody(contentMd).titleRaw.trim() || null })
    } catch {
      showAppError(t('mindThreePane.importFailed'))
    } finally {
      importing.value = false
    }
  }

  function downloadMarkdown(contentMd: string, title: string) {
    const name = title.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim().replace(/\.+$/, '')
    const url = URL.createObjectURL(new Blob([contentMd], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${Array.from(name).slice(0, 60).join('') || t('mindThreePane.markdownFileName')}.md`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return { markdownInput, importing, importMarkdown, downloadMarkdown }
}
