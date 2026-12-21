<template>
  <div v-if="loading && !loaded" class="workspace-state">{{ t('workspaceUi.loadingWorkspaces') }}</div>
  <div v-else-if="error && !loaded" class="workspace-state is-error">
    <span>{{ t('workspaceUi.workspaceLoadFailed') }}</span>
    <ActionButton variant="secondary" fit @click="refresh">{{ t('common.actions.retry') }}</ActionButton>
  </div>
  <template v-else v-for="item in rootItems" :key="item.id">
    <FileLibraryFolderItem :item="folderItem(item)" :mode="mode"
      :layout-key="`workspace:${item.id}`" @open="$emit('open', item)">
      <template #name>
        <RenameInput v-if="renameTarget?.id === item.id" v-model="renameName" @commit="commitRename" @cancel="closeRename" />
        <span v-else :title="item.name">{{ item.name }}</span>
      </template>
      <template v-if="bindings.get(item.id)?.enabled === false" #status>
        <span class="workspace-disabled" :class="{ 'is-grid': mode === 'grid' }">
          {{ t('workspaceUi.disabled') }}
        </span>
      </template>
      <template v-if="!item.isDefault && !item.isSystem" #actions>
        <button v-if="bindings.has(item.id)" type="button"
          :class="mode === 'grid' ? 'file-card-btn' : 'file-list-btn'"
          :title="toggleLabel(item.id)" :aria-label="toggleLabel(item.id) + ' · ' + item.name"
          :disabled="pendingChanges.has(item.id)" @pointerdown.stop @click.stop="toggleWorkspace(item)">
          <Icon :name="bindings.get(item.id)?.enabled ? 'action.pause' : 'action.play'" :size="11" />
        </button>
        <button type="button" :class="mode === 'grid' ? 'file-card-btn' : 'file-list-btn'" :title="t('workspaceUi.renameWorkspace')" @mousedown.prevent @click.stop="startRename(item)">
          <Icon name="action.edit" :size="11" />
        </button>
        <button type="button" :class="[mode === 'grid' ? 'file-card-btn' : 'file-list-btn', 'del']" :title="t('workspaceUi.deleteWorkspace')" @click.stop="removeWorkspace(item)">
          <Icon name="action.delete" :size="11" />
        </button>
      </template>
    </FileLibraryFolderItem>
  </template>

  <WorkspaceCreateDialog v-model:name="createName" :show="showCreate" :busy="submitting"
    :error="formError" @close="closeCreate" @submit="createWorkspace" />
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { getAccountBoundaryEpoch, accountBoundaryEpoch } from '@/utils/accountBoundary'
import { showAppError, errorMessage } from '@/composables/core/useAppToast'
import { workspaceDirectoriesApi, workspacesApi } from '@/services/api'
import { useWorkspaceDirectories } from '@/composables/files/useWorkspaceDirectories'
import type { WorkspaceDirectory } from '@/services/api'
import WorkspaceCreateDialog from './WorkspaceCreateDialog.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Icon from '@/components/common/icons/Icon.vue'
import FileLibraryFolderItem from './FileLibraryFolderItem.vue'
import RenameInput from '@/components/common/file-browser/RenameInput.vue'

defineProps<{ mode: 'grid' | 'list' }>()
defineEmits<{ open: [item: WorkspaceDirectory] }>()
const { t } = useI18n()
const { items, loading, loaded, error, defaultCount, refresh, create, rename, remove } = useWorkspaceDirectories()
const rootItems = computed(() => [...items.value].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.id - b.id))
const showCreate = ref(false)
const createName = ref('')
const renameTarget = ref<WorkspaceDirectory | null>(null)
const renameName = ref('')
const submitting = ref(false)
const formError = ref('')

function openCreate() {
  if (!loading.value || loaded.value) showCreate.value = true
}

defineExpose({ openCreate })

function folderItem(item: WorkspaceDirectory) {
  const count = item.isDefault ? defaultCount.value : { id: item.id, files: item.fileCount, folders: item.folderCount }
  return {
    id: String(item.id), type: 'workspace', displayName: item.name, count: null,
    fileCount: count?.id === item.id ? count.files : null,
    folderCount: count?.id === item.id ? count.folders : null,
  }
}

const bindings = ref(new Map<number, { id: number; enabled: boolean }>())
const pendingChanges = ref(new Set<number>())
watch(accountBoundaryEpoch, () => {
  bindings.value.clear()
  pendingChanges.value.clear()
}, { flush: 'sync' })

onMounted(async () => {
  void refresh()
  const epoch = getAccountBoundaryEpoch()
  try {
    const { items } = await workspacesApi.status()
    if (epoch !== getAccountBoundaryEpoch()) return
    for (const row of items) {
      if (row.kind === 'directory' && row.directoryId != null && (!bindings.value.has(row.directoryId) || row.enabled))
        bindings.value.set(row.directoryId, { id: row.id, enabled: row.enabled })
    }
  } catch (cause) {
    if (epoch === getAccountBoundaryEpoch()) showAppError(errorMessage(cause))
  }
})

function toggleLabel(id: number) {
  return bindings.value.get(id)?.enabled ? t('workspaceUi.disable') : t('workspaceUi.enable')
}

async function toggleWorkspace(item: WorkspaceDirectory) {
  const directoryId = item.id
  const binding = bindings.value.get(directoryId)
  if (!binding || pendingChanges.value.has(directoryId)) return
  const epoch = getAccountBoundaryEpoch()
  pendingChanges.value.add(directoryId)
  try {
    const enabled = !binding.enabled
    if (!enabled && !await confirmDialog({
      title: t('workspaceUi.disable'),
      message: t('workspaceUi.disableMessage', { name: item.name }),
      confirmText: t('workspaceUi.disable'),
      tone: 'danger',
    })) return
    if (epoch !== getAccountBoundaryEpoch()) return
    await workspacesApi.update(binding.id, { enabled })
    if (epoch === getAccountBoundaryEpoch()) binding.enabled = enabled
  } catch (cause) {
    if (epoch === getAccountBoundaryEpoch()) showAppError(errorMessage(cause))
  } finally {
    if (epoch === getAccountBoundaryEpoch()) pendingChanges.value.delete(directoryId)
  }
}

function closeCreate() { showCreate.value = false; createName.value = ''; formError.value = '' }
function closeRename() { renameTarget.value = null; renameName.value = ''; formError.value = '' }
function startRename(item: WorkspaceDirectory) {
  if (item.isDefault || item.isSystem) return
  renameTarget.value = item
  renameName.value = item.name
  formError.value = ''
}

async function createWorkspace() {
  const name = createName.value.trim()
  if (!name) return
  submitting.value = true; formError.value = ''
  try { await create(name); closeCreate() } catch (cause) { formError.value = cause instanceof Error ? cause.message : t('workspaceUi.workspaceCreateFailed') } finally { submitting.value = false }
}

async function commitRename() {
  const target = renameTarget.value
  const name = renameName.value.trim()
  if (!target || !name) return
  submitting.value = true; formError.value = ''
  try { await rename(target, name); closeRename() } catch (cause) { formError.value = cause instanceof Error ? cause.message : t('workspaceUi.workspaceRenameFailed') } finally { submitting.value = false }
}

async function removeWorkspace(item: WorkspaceDirectory) {
  let preview: WorkspaceDirectory
  try {
    preview = await workspaceDirectoriesApi.previewDelete(item.id)
  } catch (cause) {
    formError.value = cause instanceof Error ? cause.message : t('workspaceUi.workspaceDeleteFailed')
    return
  }
  const confirmed = await confirmDialog({
    title: t('workspaceUi.deleteWorkspaceTitle'),
    message: t('workspaceUi.deleteWorkspaceMessage', { name: item.name, files: preview.fileCount, folders: preview.folderCount, sessions: preview.boundSessionCount, tasks: preview.boundTaskCount }),
    tone: 'danger',
    confirmText: t('workspaceUi.deleteWorkspace'),
  })
  if (!confirmed) return
  try { await remove(item) } catch (cause) { formError.value = cause instanceof Error ? cause.message : t('workspaceUi.workspaceDeleteFailed') }
}
</script>

<style scoped>
.workspace-state { display:flex; align-items:center; gap:10px; grid-column:1 / -1; padding:8px 0; color:var(--text-secondary); font:var(--font-weight-regular) var(--font-size-sm)/var(--line-height-body) var(--font-sans); }
.workspace-state.is-error { color:var(--danger-button-fg); }
.workspace-disabled {
  display: inline-flex; flex: none; align-items: center;
  padding: 2px var(--space-xs); border-radius: var(--radius-pill);
  background: var(--surface-soft); color: var(--content-secondary);
  font-size: var(--font-size-xs); white-space: nowrap;
}
.workspace-disabled.is-grid { position: absolute; top: 8px; left: 8px; z-index: 3; }
</style>
