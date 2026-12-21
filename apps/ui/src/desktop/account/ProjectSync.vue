<script setup lang="ts">
import { computed, watch, type PropType } from 'vue'
import type { ProjectSyncStatus } from '@gugu/auth/contracts'
import ToggleSwitch from '@/components/common/controls/ToggleSwitch.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'

const props = defineProps({
  sync: { type: Object as PropType<ProjectSyncStatus>, required: false },
  busy: Boolean,
  projectsOnly: Boolean,
})
const emit = defineEmits<{ toggle: [enabled: boolean]; refresh: [] }>()
const enabled = computed(() => !props.sync?.membershipRequired && props.sync?.automatic === true)
const unavailable = computed(() => Boolean(props.sync?.unavailable || props.sync?.workspace?.unavailable))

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
    <div v-if="sync?.blocked" class="pm-field-desc">
      <h3 class="pm-section-label">{{ $t('pageUi.projectSyncHeading') }}</h3>
      <p class="pm-field-hint" role="status">{{ $t('pageUi.projectSyncBlocked') }}</p>
    </div>
    <template v-else-if="sync">
      <div class="pm-field-row">
        <div class="pm-field-desc">
          <h3 class="pm-section-label">{{ $t('pageUi.projectSyncHeading') }}</h3>
          <p v-if="sync.membershipRequired" class="pm-field-hint" role="status">{{ $t('pageUi.syncMembershipRequired') }}</p>
          <p v-else-if="unavailable" class="pm-field-hint" role="status">{{ $t('pageUi.projectSyncFailed') }}</p>
          <p v-else class="pm-field-hint">{{ $t(enabled ? 'pageUi.projectSyncEnabled' : projectsOnly ? 'pageUi.enterpriseProjectConsent' : 'pageUi.projectSyncConsent') }}</p>
        </div>
        <ToggleSwitch :model-value="enabled" :disabled="busy || sync.membershipRequired || unavailable" :aria-label="$t('pageUi.projectSyncHeading')"
          @update:model-value="emit('toggle', $event)" />
      </div>
    </template>
    <slot />
    <template v-if="sync && !sync.blocked">
      <ActionButton v-if="enabled" fit variant="secondary" :disabled="busy" @click="emit('refresh')">{{ $t('pageUi.projectSyncNow') }}</ActionButton>
      <div v-if="sync.rejected?.length" role="status">
        <p>{{ $t('pageUi.projectSyncRejected') }}</p>
        <ul><li v-for="project in sync.rejected" :key="project.id">{{ project.name }}</li></ul>
      </div>
      <p class="pm-field-hint" v-if="sync.workspace?.rejectedCount" role="status">{{ $t('pageUi.workspaceSyncRejected', { count: sync.workspace.rejectedCount }) }}</p>
    </template>
  </section>
</template>

<style scoped>
.project-sync .pm-section-label, .project-sync .pm-field-hint { margin: 0; }
.project-sync { display: grid; gap: var(--space-xs); }
</style>
