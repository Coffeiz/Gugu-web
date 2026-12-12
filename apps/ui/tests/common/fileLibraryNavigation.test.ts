// @vitest-environment jsdom
import { effectScope, nextTick } from 'vue'
import { expect, it } from 'vitest'
import { useFilesNav } from '@/composables/files/useFilesNav'
import { fileLibraryStateKeys } from '@/utils/fileLibraryState'
import { useRememberedFileLibraryNavigation } from '@/composables/files/useRememberedFileLibraryNavigation'
import { beginAccountBoundary } from '@/utils/accountBoundary'

it('返回上一个目录后重新进入文件库，恢复返回时的位置', async () => {
  const scope = effectScope()
  const deps = { clearSelection() {}, loadContents() {} }
  try {
    const nav = scope.run(() => useFilesNav(deps))!
    nav.enterFolder({ id: 'personal', type: 'personal', displayName: '个人文件', count: null })
    await nextTick()
    nav.enterFolder({ id: 'docs', type: 'disk-personal', displayName: '资料', relativePath: '资料', count: null })
    await nextTick()
    nav.goBack()
    await nextTick()
    const restored = scope.run(() => useFilesNav(deps))!
    expect(restored.navPath.value.map(segment => segment.type)).toEqual(['personal'])
    nav.goForward()
    await nextTick()
    expect(scope.run(() => useFilesNav(deps))!.currentSeg.value?.relativePath).toBe('资料')
  } finally {
    scope.stop()
    sessionStorage.removeItem(fileLibraryStateKeys.webPath)
  }
})

it.each(['web', 'desktop'] as const)('%s 共用目录恢复、目标优先及账号清理规则', host => {
  const scope = effectScope()
  try {
    const open = (restore = true) => scope.run(() => useRememberedFileLibraryNavigation({
      host, restore,
      valid: (entry): entry is { name: string } => !!entry && typeof entry === 'object'
        && 'name' in entry && typeof entry.name === 'string',
    }))!
    const nav = open()
    nav.setPath([{ name: '资料' }, { name: '子目录' }])
    expect(open().folderStack.value).toEqual(nav.folderStack.value)
    expect(open(false).folderStack.value).toEqual([])
    beginAccountBoundary()
    expect(nav.folderStack.value).toEqual([])
    expect(open().folderStack.value).toEqual([])
  } finally { scope.stop() }
})
