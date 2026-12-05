<script setup lang="ts">
import { computed, watch, type PropType } from 'vue'
import type { ProjectSyncStatus } from '@gugu/auth/contracts'
import ActionButton from '@/components/common/controls/ActionButton.vue'

const props = defineProps({
  sync: { type: Object as PropType<ProjectSyncStatus>, required: true },
  busy: Boolean,
  taskNoticesEnabled: Boolean,
  projectsOnly: Boolean,
  withoutTaskNotices: Boolean,
})
const emit = defineEmits<{ enable: []; refresh: [] }>()
const unavailable = computed(() => Boolean(props.sync.unavailable || props.sync.workspace?.unavailable))

watch(() => unavailable.value && !props.busy, (shouldRefresh, _, onCleanup) => {
  if (!shouldRefresh) return
  const timer = window.setTimeout(() => {
    if (document.visibilityState === 'visible') emit('refresh')
  }, 15_000)
  const refreshOnReturn = () => {
    if (document.visibilityState === 'visible') emit('refresh')
  }
  document.addEventListener('visibilitychange', refreshOnReturn)
  onCleanup(() => {
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', refreshOnReturn)
  })
}, { immediate: true })
</script>

<template>
  <section class="project-sync">
    <h3 class="pm-section-label">{{ $t('pageUi.projectSyncHeading') }}</h3>
    <p class="pm-field-hint" v-if="sync.blocked" role="status">{{ $t('pageUi.projectSyncBlocked') }}</p>
    <template v-else>
      <template v-if="!sync.automatic || (!projectsOnly && (!sync.workspace?.canvasEnabled || (!withoutTaskNotices && !taskNoticesEnabled)))">
        <p>{{ $t(projectsOnly ? 'pageUi.enterpriseProjectConsent' : 'pageUi.projectSyncConsent') }}</p>
        <ActionButton fit variant="secondary" :disabled="busy" @click="emit('enable')">{{ $t('pageUi.projectSyncBind') }}</ActionButton>
      </template>
      <template v-else>
        <p class="pm-field-hint" v-if="unavailable" role="status">{{ $t('pageUi.projectSyncFailed') }}</p>
        <p class="pm-field-hint" v-else-if="sync.initialized && (projectsOnly || sync.workspace?.initialized)" role="status">{{ $t('pageUi.projectSyncEnabled') }}</p>
        <ActionButton fit variant="secondary" :disabled="busy" @click="emit('refresh')">{{ $t('pageUi.projectSyncNow') }}</ActionButton>
      </template>
      <div v-if="sync.rejected?.length" role="status">
        <p>{{ $t('pageUi.projectSyncRejected') }}</p>
        <ul><li v-for="project in sync.rejected" :key="project.id">{{ project.name }}</li></ul>
      </div>
      <p class="pm-field-hint" v-if="sync.workspace?.rejectedCount" role="status">{{ $t('pageUi.workspaceSyncRejected', { count: sync.workspace.rejectedCount }) }}</p>
    </template>
  </section>
</template>

<style scoped>
.project-sync { display: grid; justify-items: start; gap: var(--space-xs); }
</style>
