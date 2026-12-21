import { ref, watch } from 'vue'

/** 官方目录只在当前编辑目标和凭据下有效。切换后丢弃在途请求。 */
export function useModelDirectory(identity: () => unknown[]) {
  const models = ref<string[]>([])
  const loading = ref(false)
  const error = ref('')
  const open = ref(false)
  let revision = 0

  watch(identity, () => {
    revision++
    models.value = []
    loading.value = false
    error.value = ''
    open.value = false
  }, { flush: 'sync' })

  async function load(read: () => Promise<readonly string[]>, empty: string, failed: string) {
    if (loading.value) return
    const current = revision
    loading.value = true
    error.value = ''
    open.value = true
    try {
      const result = await read()
      if (current !== revision) return
      if (result.length) models.value = [...result]
      else error.value = empty
    } catch (e) {
      if (current === revision) error.value = e instanceof Error ? e.message : failed
    } finally {
      if (current === revision) loading.value = false
    }
  }
  return { models, loading, error, open, load }
}
