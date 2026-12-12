import { readAdminModelDirectory } from './modelDirectory'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAdminStore } from '@/stores/admin'

export interface ImagePreset {
  id: string
  provider: 'minimax' | 'volcengine'
  base_url: string
  model: string
  has_api_key: boolean
  price_cny?: string
}

export type ImagePresetDraft = Omit<ImagePreset, 'id' | 'has_api_key' | 'price_cny'> & { id?: string; api_key: string; price_cny?: string | null }

export function useImagePresets() {
  const { t } = useI18n()
  const admin = useAdminStore()
  const items = ref<ImagePreset[]>([])
  const activeId = ref<string | null>(null)
  const loading = ref(true)
  const busy = ref(false)
  const notice = ref('')
  const error = ref('')
  const loadError = ref('')
  const route = '/api/v1/admin/agent/image-presets'

  async function request<T>(path = '', method = 'GET', body?: object): Promise<T> {
    const response = await admin.authFetch(route + path, {
      method,
      ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(result.detail || t('adminAgentUi.operationFailed'))
    return result as T
  }

  function resetFeedback() {
    notice.value = ''
    error.value = ''
  }

  function update(result: { items: ImagePreset[]; active_id: string | null }) {
    items.value = result.items
    activeId.value = result.active_id
  }

  async function run(work: () => Promise<void>) {
    if (busy.value) return false
    resetFeedback()
    busy.value = true
    try {
      await work()
      return true
    } catch (reason) {
      error.value = reason instanceof Error ? reason.message : t('adminAgentUi.operationFailed')
      return false
    } finally { busy.value = false }
  }

  async function load() {
    loading.value = true
    loadError.value = ''
    const loaded = await run(async () => update(await request()))
    if (!loaded) loadError.value = t('profileByokUi.imageGenerationLoadFailed')
    resetFeedback()
    loading.value = false
  }

  function mutate(path: string, method: string, payload?: object) {
    return run(async () => {
      update(await request(path, method, payload))
      loadError.value = ''
    })
  }

  function save({ id, ...fields }: ImagePresetDraft) {
    return mutate(id ? `/${encodeURIComponent(id)}` : '', id ? 'PUT' : 'POST', fields)
  }

  function test({ id, provider, base_url, model, api_key }: ImagePresetDraft) {
    return run(async () => {
      const result = await request<{ ok: boolean; message: string }>('/test', 'POST', {
        preset_id: id, provider, base_url, model, api_key,
      })
      if (!result.ok) throw new Error(result.message)
      notice.value = result.message
    })
  }

  async function fetchModels({ id, provider, base_url, api_key }: ImagePresetDraft) {
    return readAdminModelDirectory(admin, { preset_id: id, provider, base_url, api_format: 'ark-image', api_key },
      t('adminAgentUi.modelsLoadFailed'))
  }

  return {
    items, activeId, loading, busy, notice, error, loadError, load, resetFeedback, save, test, fetchModels,
    activate: (id: string) => mutate(`/${encodeURIComponent(id)}/activate`, 'POST'),
    deactivate: () => mutate('/deactivate', 'POST'),
    remove: (id: string) => mutate(`/${encodeURIComponent(id)}`, 'DELETE'),
  }
}
