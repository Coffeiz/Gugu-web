import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { buildThinkingOptions } from '@/utils/llmThinkingOptions'
import { accountBoundaryEpoch } from '@/utils/accountBoundary'

const storageKey = 'gugu_chat_reasoning'
type Choices = Record<string, string>

function readChoices(): Choices {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || '{}')
    if (data && typeof data === 'object' && !Array.isArray(data)) return data
  } catch { /* 存储不可用时仍可调整当前会话 */ }
  return {}
}

export function useChatReasoning(
  account: () => string | null | undefined,
  session: () => number | null | undefined,
  active: () => { value: string; reasoningEfforts?: string[] } | undefined,
  translate: (key: string) => string,
) {
  const draft = ref<Choices>({})
  const saved = ref(readChoices())
  const options = computed(() => buildThinkingOptions({ reasoning_efforts: active()?.reasoningEfforts }, translate))
  const key = (sid: number, id: string) => JSON.stringify([account(), sid, id])
  watch([account, session, accountBoundaryEpoch], () => {
    draft.value = {}
    saved.value = readChoices()
  })
  function syncWindow(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) saved.value = readChoices()
  }
  onMounted(() => window.addEventListener('storage', syncWindow))
  onUnmounted(() => window.removeEventListener('storage', syncWindow))

  function save(sid: number, values: Choices) {
    const data = readChoices()
    for (const [id, effort] of Object.entries(values)) {
      if (effort === 'default') delete data[key(sid, id)]
      else data[key(sid, id)] = effort
    }
    saved.value = data
    try { localStorage.setItem(storageKey, JSON.stringify(data)) } catch { /* 保留内存选择 */ }
  }
  function effortFor(sid = session(), id = active()?.value) {
    if (!id || !account()) return
    const effort = sid == null ? draft.value[id] : saved.value[key(sid, id)]
    if (effort && effort !== 'default' && (id !== active()?.value || options.value.some(o => o.value === effort))) return effort
  }
  const index = computed({
    get: () => Math.max(0, options.value.findIndex(o => o.value === effortFor())),
    set(value: number) {
      const id = active()?.value
      const effort = options.value[value]?.value
      const sid = session()
      if (!id || !effort || !account()) return
      if (sid == null) draft.value[id] = effort
      else save(sid, { [id]: effort })
    },
  })
  function captureDraft() {
    const choices = { ...draft.value }
    const owner = account()
    const epoch = accountBoundaryEpoch.value
    return (sid: number) => {
      if (owner && owner === account() && epoch === accountBoundaryEpoch.value && Object.keys(choices).length) save(sid, choices)
    }
  }
  return { options, index, effortFor, captureDraft }
}
