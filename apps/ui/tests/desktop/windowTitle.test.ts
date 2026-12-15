// @vitest-environment jsdom
import { effectScope, nextTick, ref } from 'vue'
import { afterEach, expect, it } from 'vitest'
import { getLocale, setLocale } from '@/i18n'
import { useWindowTitle } from '@desktop/useWindowTitle'

const initialLocale = getLocale()
const initialTitle = document.title
afterEach(() => {
  setLocale(initialLocale)
  document.title = initialTitle
})

it.each(['zh-CN', 'ja-JP', 'en-US'] as const)('%s 下系统窗口列表能区分五类窗口', locale => {
  setLocale(locale)
  const titles = new Set<string>()
  for (const kind of ['Workbench', 'Ball', 'Chat', 'Preview', 'Project'] as const) {
    const scope = effectScope()
    scope.run(() => useWindowTitle(kind))
    titles.add(document.title)
    scope.stop()
  }
  expect(titles.size).toBe(5)
  for (const title of titles) expect(title).not.toMatch(/^pageUi\.|^$/)
})

it('窗口标题随内容加载、改名及语言切换更新', async () => {
  const scope = effectScope()
  const name = ref<string>()
  try {
    setLocale('zh-CN')
    scope.run(() => useWindowTitle('Project', () => name.value))
    const label = document.title
    name.value = '春日计划'
    await nextTick()
    expect(document.title).toBe(label + ' · 春日计划')
    name.value = '周末计划'
    setLocale('en-US')
    await nextTick()
    expect(document.title).toContain('周末计划')
    expect(document.title).not.toContain(label)
  } finally { scope.stop() }
})
