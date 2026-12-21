import { watchEffect } from 'vue'
import { i18n } from '@/i18n'

type WindowKind = 'Workbench' | 'Chat' | 'Ball' | 'Preview' | 'Project'

/** Dock 和系统窗口列表使用页面标题。只展示文件或项目名称，不拼接路径。 */
export function useWindowTitle(kind: WindowKind, detail?: () => string | undefined) {
  watchEffect(() => {
    const label = i18n.global.t(`pageUi.window${kind}`)
    const name = detail?.()?.trim()
    document.title = name ? `${label} · ${name}` : label
  })
}
