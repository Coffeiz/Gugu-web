<script setup lang="ts">
import PageLoadingState from '../PageLoadingState.vue'
import { useI18n } from 'vue-i18n'
import MailRouteSkeleton from '@/views/Mail/MailRouteSkeleton.vue'
import TerminalSkeleton from '@/views/Terminals/components/TerminalSkeleton.vue'
import ProjectsSkeleton from '@/views/Projects/components/ProjectsSkeleton.vue'
import ScrollableCardLayout from '@/components/common/layout/ScrollableCardLayout.vue'

defineProps({ routeName: String, desktop: Boolean, delayed: Boolean })
const { t } = useI18n()
</script>

<template>
  <div class="workspace-route-skeleton" :class="{ 'is-desktop': desktop }" role="status" :aria-label="t('common.status.loading')">
    <PageLoadingState class="route-loading-state" :delayed="delayed" />
    <div v-if="routeName === 'Calendar'" class="calendar-route" aria-hidden="true">
      <div class="route-toolbar glass-card" />
      <div class="calendar-route-body">
        <div class="route-panel glass-card" />
        <div class="route-panel glass-card" />
      </div>
    </div>
    <div v-else-if="routeName === 'Projects'" class="projects-route" aria-hidden="true">
      <ProjectsSkeleton :show-content="false" />
    </div>
    <div v-else-if="routeName === 'MindNotes'" class="notes-route" aria-hidden="true">
      <div class="route-toolbar glass-card" />
      <div class="route-panel glass-card" />
      <div class="route-panel glass-card" />
    </div>
    <div v-else-if="routeName === 'MindCanvas'" class="canvas-route" aria-hidden="true">
      <div class="canvas-route-toolbar glass-card" />
      <div class="canvas-route-drawer glass-card" />
    </div>
    <MailRouteSkeleton v-else-if="routeName === 'mail' || routeName === 'contacts'"
      :contacts="routeName === 'contacts'" aria-hidden="true" />
    <TerminalSkeleton v-else-if="routeName === 'Terminals'" :show-content="false" aria-hidden="true" />
    <ScrollableCardLayout v-else-if="['Schedules', 'Skills', 'SkillsHome', 'SkillsMcp', 'Notifications'].includes(routeName ?? '')"
      class="card-route" aria-hidden="true">
      <template #actions><div class="route-action-space" /></template>
    </ScrollableCardLayout>
    <div v-else class="panel-route" aria-hidden="true">
      <div v-if="routeName === 'Files'" class="route-toolbar glass-card" />
      <div class="route-panel glass-card" />
    </div>
  </div>
</template>

<style scoped>
.workspace-route-skeleton { position: relative; height: 100%; }
.route-loading-state { position: absolute; inset: 0; z-index: 9; }
.calendar-route, .panel-route { display: flex; flex-direction: column; gap: var(--space-md); height: 100%; }
.route-toolbar {
  gap: var(--space-xs);
  box-sizing: border-box;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: calc(var(--toolbar-compact-control-height) + 2 * var(--toolbar-inset) + 2px);
  padding: var(--toolbar-inset);
}
.calendar-route-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 260px;
  gap: var(--space-md);
}
.route-panel { flex: 1; min-width: 0; min-height: 0; display: grid; align-content: start; gap: var(--space-lg); padding: var(--page-content-inset); overflow: hidden; }
.projects-route { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-md); height: 100%; }
.notes-route {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: 316px minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  gap: var(--space-md);
  height: 100%;
  padding: 0 var(--space-xl) var(--space-xl);
}
.notes-route > .route-toolbar { grid-column: 1 / -1; }
.canvas-route { position: fixed; inset: 0; z-index: 8; background: var(--mind-canvas-bg, #e8ebf3); }
.canvas-route-toolbar, .canvas-route-drawer {
  position: absolute;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  justify-content: space-evenly;
  border-radius: var(--radius-pill);
}
.canvas-route-toolbar {
  left: calc(50% + var(--sidebar-width) / 2);
  bottom: var(--floating-edge);
  transform: translateX(-50%);
  width: calc(243px + 2 * var(--space-sm) + 2px);
  height: calc(var(--control-md) + 2 * var(--space-sm) + 2px);
}
.canvas-route-drawer {
  right: var(--floating-edge);
  top: 50%;
  transform: translateY(-50%);
  width: var(--canvas-toolbar-height);
  height: calc(var(--canvas-toolbar-height) * 2);
  flex-direction: column;
}
.card-route { height: 100%; }
.route-action-space { height: var(--toolbar-compact-control-height); }
.is-desktop { position: relative; width: 100%; }
.is-desktop .notes-route { padding: 0; }
.is-desktop .canvas-route {
  position: absolute;
  z-index: 1;
  background: var(--glass-card-background);
  overflow: hidden;
}
.is-desktop .canvas-route-toolbar {
  left: 50%;
  bottom: calc(var(--floating-edge) - var(--desktop-workspace-edge) - 1px);
}
.is-desktop .canvas-route-drawer {
  top: calc(50% - (var(--desktop-topbar-height) - var(--desktop-workspace-edge)) / 2);
  right: calc(var(--floating-edge) - var(--desktop-workspace-edge) - 1px);
}
</style>
