<script setup lang="ts">
import { type PropType } from 'vue'
import type { ProjectSyncStatus } from '@gugu/auth/contracts'
import ActionButton from '@/components/common/controls/ActionButton.vue'

defineProps({
  sync: { type: Object as PropType<ProjectSyncStatus>, required: true },
  busy: Boolean,
})
const emit = defineEmits<{ enable: []; refresh: [] }>()
</script>

<template>
  <section class="project-sync">
    <h4>{{ $t('pageUi.projectSyncHeading') }}</h4>
    <p v-if="sync.blocked" role="status">{{ $t('pageUi.projectSyncBlocked') }}</p>
    <template v-else-if="!sync.automatic">
      <p>{{ $t('pageUi.projectSyncConsent') }}</p>
      <ActionButton fit variant="secondary" :disabled="busy" @click="emit('enable')">
        {{ $t('pageUi.projectSyncBind') }}
      </ActionButton>
    </template>
    <template v-else>
      <p v-if="sync.unavailable" role="status">{{ $t('pageUi.projectSyncFailed') }}</p>
      <p v-else-if="sync.initialized" role="status">{{ $t('pageUi.projectSyncEnabled') }}</p>
      <ActionButton fit variant="secondary" :disabled="busy" @click="emit('refresh')">
        {{ $t('pageUi.projectSyncNow') }}
      </ActionButton>
      <div v-if="sync.rejected?.length" role="status">
        <p>{{ $t('pageUi.projectSyncRejected') }}</p>
        <ul><li v-for="project in sync.rejected" :key="project.id">{{ project.name }}</li></ul>
      </div>
      <div v-if="sync.conflicts?.length" role="status">
        <p>{{ $t('pageUi.projectSyncConflict') }}</p>
        <ul>
          <li v-for="project in sync.conflicts" :key="project.id">
            {{ project.name }} <span v-if="project.deleted">{{ $t('pageUi.projectSyncTrash') }}</span>
          </li>
        </ul>
      </div>
    </template>
  </section>
</template>

<style scoped>
.project-sync { display: grid; justify-items: start; gap: var(--space-xs); }
</style>
