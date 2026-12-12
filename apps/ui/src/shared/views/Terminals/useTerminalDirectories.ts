import { computed, inject, ref, watch, type Ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { projectAccessKey } from '@/api/projects'
import { terminalsApi, workspacesApi, type TerminalItem } from '@/services/api'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { showAppError } from '@/composables/core/useAppToast'
import { localDirectoriesKey } from './localPtyAccess'

export function useTerminalDirectories(desktop: boolean, terminals: Ref<TerminalItem[]>, selectedId: Ref<string | null>, restart: (id: string) => void) {
  const projects = inject(projectAccessKey, null)
  const local = inject(localDirectoriesKey, null)
  const { t } = useI18n()
  const choices = ref<{ value: string; label: string }[]>([])
  const options = computed(() => [{ value: 'personal', label: t('filesUi.personalFiles') }, ...choices.value])
  const groups = computed(() => [
    { key: 'personal', title: '', items: options.value.filter(o => o.value === 'personal') },
    { key: 'projects', title: t('terminalUi.activeProjects'), items: choices.value.filter(o => o.value.startsWith('project:')) },
    { key: 'workspaces', title: t('terminalUi.workspaces'), items: choices.value.filter(o => !o.value.startsWith('project:')) },
  ].filter(group => group.items.length))
  const webProjects = ref(new Map<number, number>())
  const saving = ref(false)
  let storageKey = ''
  let revision = 0
  function value(item: TerminalItem) {
    if (desktop) return item.directoryId ?? 'personal'
    if (item.workspaceId == null) return 'personal'
    const project = webProjects.value.get(item.workspaceId)
    return project ? 'project:' + project : 'workspace:' + item.workspaceId
  }
  function label(item: TerminalItem) {
    return options.value.find(o => o.value === value(item))?.label ?? t('terminalUi.unavailableDirectory')
  }
  function restore(scope: string) {
    if (storageKey) return
    const key = 'gugu.terminals.v1.' + scope
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (Array.isArray(saved)) {
      terminals.value = saved.filter(row => row && typeof row.id === 'string' && /^[a-f0-9-]{36}$/.test(row.id)
        && typeof row.name === 'string' && typeof row.directoryId === 'string').map(row => ({
          id: row.id, name: row.name, directoryId: row.directoryId, source: 'user', mode: 'interactive-pty',
          status: 'terminated', shellMode: 'system', networkProfile: 'system', sessionId: null, workspaceId: null,
          runId: null, lastSequence: 0, outputChars: 0, createdAt: '', updatedAt: '', closedAt: null,
        }))
    }
    storageKey = key
  }
  watch(() => terminals.value.map(({ id, name, directoryId = 'personal' }) => ({ id, name, directoryId })), rows => {
    if (storageKey) localStorage.setItem(storageKey, JSON.stringify(rows))
  }, { flush: 'sync' })

  async function refresh() {
    if (!projects || (desktop && !local)) return
    const token = ++revision
    try {
      const [board, native, web] = await Promise.all([projects.list(), desktop ? local!() : null, desktop ? null : workspacesApi.status()])
      if (token !== revision) return
      const directories = native?.workspaces ?? (web?.items ?? []).filter(w => w.enabled && w.kind === 'directory')
        .map(w => ({ id: 'workspace:' + w.id, name: w.name }))
      webProjects.value = new Map(web?.items.flatMap(w => w.kind === 'project' && w.projectId ? [[w.id, w.projectId] as const] : []))
      const active = board.filter(p => p.status === 'active' && !p.archived)
      const entries = [
        ...active.map(p => ({ value: 'project:' + p.id, label: p.name })),
        ...directories.map(d => ({ value: d.id, label: d.name })),
      ]
      const counts = new Map<string, number>()
      for (const { label } of entries) counts.set(label, (counts.get(label) ?? 0) + 1)
      choices.value = entries.map(entry => counts.get(entry.label)! > 1
        ? { ...entry, label: entry.label + ' · ' + entry.value.split(':')[1]!.slice(0, 8) }
        : entry)
      if (!native) return
      restore(native.scope)
      const retained = new Set(board.filter(p => p.status !== 'done' && !p.archived).map(p => 'project:' + p.id))
      const available = new Set(options.value.map(o => o.value))
      const kept = terminals.value.filter(item => !value(item).startsWith('project:') || retained.has(value(item)))
      for (const item of kept) if (!available.has(value(item))) item.status = 'terminated'
      if (kept.length !== terminals.value.length) terminals.value = kept
      if (!kept.some(item => item.id === selectedId.value)) selectedId.value = kept[0]?.id ?? null
    } catch { showAppError(t('terminalUi.directoryError')) }
  }

  async function change(item: TerminalItem, next: string) {
    if (saving.value || value(item) === next) return
    const running = !['terminated', 'exited'].includes(item.status)
    const project = next.startsWith('project:')
    saving.value = true
    try {
      if ((running || project) && !await confirmDialog({
        title: t('terminalUi.directory'),
        message: [running && t('terminalUi.restartWarning'), project && t('terminalUi.projectWarning')].filter(Boolean).join(' '),
        confirmText: t('terminalUi.switch'), tone: 'danger',
      })) return
      if (!terminals.value.some(row => row.id === item.id) || !options.value.some(o => o.value === next)) return
      const result = desktop ? { ...item, directoryId: next } : await terminalsApi.bindDirectory(item.id, next)
      const index = terminals.value.findIndex(row => row.id === item.id)
      if (index < 0) return
      terminals.value[index] = result
      if (running) restart(item.id)
      if (!desktop) await refresh()
    } catch { showAppError(t('terminalUi.directoryError')) }
    finally { saving.value = false }
  }
  return { options, groups, value, label, refresh, change, saving }
}
