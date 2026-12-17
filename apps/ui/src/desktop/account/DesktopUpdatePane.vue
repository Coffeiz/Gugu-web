<template>
  <div v-if="status" class="pm-sep" aria-hidden="true" />
  <section v-if="status" class="pm-section" :aria-labelledby="headingId">
    <h3 :id="headingId" class="pm-section-label">{{ $t('pageUi.appUpdate') }}</h3>
    <div class="pm-field-row update-card">
      <div class="pm-field-desc">
        <div class="pm-field-hint update-versions">
          <span>{{ $t('pageUi.currentVersion') }} {{ status.currentVersion }}</span>
          <span v-if="status.version">{{ $t('pageUi.availableVersion') }} {{ status.version }}</span>
        </div>
        <details v-if="status.releaseNotes" class="pm-field-hint">
          <summary>{{ $t('pageUi.releaseNotes') }}</summary>
          <div class="update-notes">{{ status.releaseNotes }}</div>
        </details>
        <p v-if="status.downloadOnly" class="pm-field-hint">{{ $t('pageUi.testUpdateHint') }}</p>
        <p v-if="feedback || (message && !downloading)" class="pm-field-hint" role="status">{{ feedback || (message ? $t(message) : '') }}</p>
      </div>
      <ActionButton v-if="action || downloading" fit variant="secondary" :disabled="busy || downloading"
        :progress="downloading ? percent : undefined" @click="action && run(action.command)">
        <span role="status">{{ downloading ? $t('pageUi.updatePercent', { percent }) : action && $t(action.label) }}</span>
      </ActionButton>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import { useDesktopUpdate } from './useDesktopUpdate'

const headingId = useId()
const { status, busy, feedback, message, action, run } = useDesktopUpdate()
const downloading = computed(() => status.value?.state === 'downloading')
const percent = computed(() => Math.round(status.value?.progress ?? 0))
</script>

<style scoped>
.update-notes { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 12em; overflow: auto; }
.update-card {
  flex-wrap: wrap;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--control-border);
  border-radius: var(--radius-sm);
  background: var(--glass-card-background);
}
.update-card p { margin: 0; }
.update-card .pm-field-desc { flex: 1 1 12rem; min-width: 0; }
.update-versions span { overflow-wrap: anywhere; }

.update-versions { display: flex; flex-wrap: wrap; gap: var(--space-xs) var(--space-md); }
</style>
