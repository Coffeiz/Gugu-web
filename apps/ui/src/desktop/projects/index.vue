<script setup lang="ts">
import ProjectBoardToolbar from '@/views/Projects/components/ProjectBoardToolbar.vue'
import { useUiStore } from '@/stores/ui'
import ProjectsPage from '@/views/Projects/index.vue'

const uiStore = useUiStore()
</script>

<template>
  <section class="desktop-projects-page" :aria-label="$t('pageUi.projectBoard')">
    <ProjectsPage>
      <template #toolbar="{ openArchived, openDeleted }">
        <ProjectBoardToolbar @create="uiStore.openNewProject = true" @archived="openArchived" @deleted="openDeleted" />
      </template>
    </ProjectsPage>
  </section>
</template>

<style scoped>
.desktop-projects-page { min-width: 0; min-height: 0; height: 100%; }
.desktop-projects-page :deep(.projects-page) {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: var(--space-md);
  height: 100%;
}
.desktop-projects-page :deep(.kanban) { height: 100%; gap: var(--space-md); }
@media (max-width: 760px) {
  .desktop-projects-page { height: auto; }
  .desktop-projects-page :deep(.projects-page) { grid-template-rows: auto auto; height: auto; }
  .desktop-projects-page :deep(.kanban) { height: auto; grid-template-columns: 1fr; }
  .desktop-projects-page :deep(.column),
  .desktop-projects-page :deep(.projects-loading-column),
  .desktop-projects-page :deep(.done-col) { min-height: 240px; }
}
</style>
