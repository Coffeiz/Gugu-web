import { computed, onMounted, reactive, ref } from 'vue'

type AdminStore = { authFetch: (url: string, options?: RequestInit) => Promise<Response> }
type ConfigStore = { cfg: any; fetchConfig: () => Promise<unknown>; saveConfig: (value: Record<string, Record<string, unknown>>) => Promise<unknown> }

export function useQuotaAdmin(adminStore: AdminStore, configStore: ConfigStore) {
  const globalDraft = reactive<{ searchDaily: number | null }>({ searchDaily: null })
  const globalSaving = ref(false); const globalSaved = ref(false)
  function loadGlobalDraft() {
    const q = configStore.cfg?.quota || {}
    globalDraft.searchDaily = q.default_search_limit_daily ?? null
  }
  async function saveGlobal() {
    globalSaving.value = true; globalSaved.value = false
    try {
      await configStore.saveConfig({ quota: {
        default_search_limit_daily: globalDraft.searchDaily != null ? Number(globalDraft.searchDaily) : null,
      } }); globalSaved.value = true; setTimeout(() => { globalSaved.value = false }, 3000)
    } finally { globalSaving.value = false }
  }
  const allItems = ref<any[]>([]); const loading = ref(false); const refreshing = ref(false); const search = ref('')
  const overrideUsers = computed(() => allItems.value.filter(u => u.search_limit_daily != null))
  const allUsers = computed(() => { const q = search.value.toLowerCase(); return q ? allItems.value.filter(u => (u.username || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q)) : allItems.value })
  async function loadUsers(manual = false) {
    if (manual) { refreshing.value = true; setTimeout(() => { refreshing.value = false }, 550) }
    loading.value = true
    try { const res = await adminStore.authFetch('/api/v1/admin/users'); const data = await res.json(); allItems.value = data.items ?? [] }
    finally { loading.value = false }
  }
  function onSearch() { /* 过滤由 allUsers computed 同步完成 */ }
  const editTarget = ref<any | null>(null); const editSaving = ref(false)
  function openEdit(user: any) { editTarget.value = user }
  async function saveEdit(body: Record<string, number | null>) {
    if (!editTarget.value) return; editSaving.value = true
    try {
      const res = await adminStore.authFetch(`/api/v1/admin/users/${editTarget.value.id}/quota`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const data = await res.json()
      editTarget.value.search_limit_daily = data.search_limit_daily; editTarget.value = null
    } finally { editSaving.value = false }
  }
  async function clearQuota(user: any) {
    await adminStore.authFetch(`/api/v1/admin/users/${user.id}/quota`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ search_limit_daily: null }) })
    user.search_limit_daily = null
  }
  const colors = [['#5a6b9e', '#8490c4'], ['#5a8e7e', '#7cbfad'], ['#8e6a5a', '#c49078'], ['#6a5a8e', '#9878c4'], ['#5a7e8e', '#78b0bf']]
  const avatarChar = (u: any) => (u.display_name || u.username || '?').charAt(0).toUpperCase()
  const avatarStyle = (u: any) => { const [c1, c2] = colors[(u.username || '?').charCodeAt(0) % colors.length]; return { background: `linear-gradient(135deg, ${c1}, ${c2})` } }
  onMounted(async () => { await configStore.fetchConfig(); loadGlobalDraft(); void loadUsers() })
  return { globalDraft, globalSaving, globalSaved, saveGlobal, allItems, loading, refreshing, search, onSearch, overrideUsers, allUsers, loadUsers, editTarget, editSaving, openEdit, saveEdit, clearQuota, avatarChar, avatarStyle }
}
