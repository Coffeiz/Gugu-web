<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Icon from '@/components/common/icons/Icon.vue'
import PageToolbar from '@/components/common/layout/PageToolbar.vue'

const { t } = useI18n()
const emit = defineEmits<{ create: []; archived: []; deleted: [] }>()
</script>

<template>
  <PageToolbar role="group" :aria-label="$t('pageUi.projectToolbar')">
    <ActionButton class="page-toolbar__action" fit @click="emit('create')">
      <Icon name="action.add" :size="14" />{{ t('common.actions.createProject') }}
    </ActionButton>
    <div class="project-collection-actions">
      <ActionButton fit variant="secondary" :title="t('projects.archivedView')" @click="emit('archived')">
        {{ t('projects.archivedShort') }}
      </ActionButton>
      <ActionButton fit variant="danger" :title="t('projectsDeleted.deletedView')" @click="emit('deleted')">
        {{ t('projectsDeleted.deletedShort') }}
      </ActionButton>
    </div>
  </PageToolbar>
</template>

<style scoped>
.project-collection-actions { display: flex; gap: var(--space-xs); }
</style>
