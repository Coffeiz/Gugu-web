import { computed, ref, shallowRef } from 'vue'

export interface FolderNavigationOptions<Entry extends object> {
  initial?: Entry[]
  onChange?: () => void
}

/** 路径浏览器共享的导航栈与前进/后退历史，不负责加载内容或权限判断。 */
export function useFolderNavigation<Entry extends object>(options: FolderNavigationOptions<Entry>) {
  const folderStack = shallowRef<Entry[]>([...(options.initial ?? [])])
  const history = shallowRef<Entry[][]>([[...folderStack.value]])
  const cursor = ref(0)

  const canGoBack = computed(() => cursor.value > 0)
  const canGoForward = computed(() => cursor.value < history.value.length - 1)

  function setPath(path: Entry[]) {
    folderStack.value = path
    history.value = history.value.slice(0, cursor.value + 1)
    history.value.push([...folderStack.value])
    cursor.value = history.value.length - 1
    options.onChange?.()
  }

  function enterFolder(folder: Entry) {
    setPath([...folderStack.value, folder])
  }

  function navigateTo(index: number) {
    setPath(index < 0 ? [] : folderStack.value.slice(0, index + 1))
  }

  function goBack() {
    if (!canGoBack.value) return
    cursor.value--
    folderStack.value = [...history.value[cursor.value]]
    options.onChange?.()
  }

  function goForward() {
    if (!canGoForward.value) return
    cursor.value++
    folderStack.value = [...history.value[cursor.value]]
    options.onChange?.()
  }

  function reset() {
    folderStack.value = []
    history.value = [[]]
    cursor.value = 0
  }

  return { folderStack, canGoBack, canGoForward, setPath, enterFolder, navigateTo, goBack, goForward, reset }
}
