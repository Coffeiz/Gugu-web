<template>
  <div class="updates-page">
    <header class="page-header page-header--inset">
      <div>
        <h2 class="page-title">{{ t('adminUpdateUi.title') }}</h2>
        <p class="page-desc">{{ t('adminUpdateUi.description') }}</p>
      </div>
      <button class="icon-refresh" :disabled="loading" :title="t('adminUpdateUi.refresh')" @click="loadStatus()">
        <Icon name="action.refresh" size="sm" />
      </button>
    </header>

    <PageLoadingState v-if="loading && !status" />
    <div v-if="release && status?.mode !== 'unknown'" class="scope-note deployment-note" role="status">
      <strong>{{ t('pageUi.currentVersion') }} {{ release.current }} <span v-if="release.platform">· {{ release.platform }}</span></strong>
      <span v-if="release.state === 'disabled'">{{ t('pageUi.updateDisabled') }}</span>
      <span v-else-if="release.state === 'failed'">{{ t('pageUi.updateFailed') }}</span>
      <span v-else-if="release.state === 'current'">{{ t('pageUi.upToDate') }}</span>
      <template v-else-if="release.candidate">
        <template v-if="release.candidate.image">
          <strong>Web Host · {{ release.candidate.version }}</strong>
          <code v-for="repo in [release.candidate.image.ghcr, release.candidate.image.dockerhub]" :key="repo"
            style="overflow-wrap: anywhere">docker pull {{ repo }}@{{ release.candidate.image.digest }}</code>
        </template>
        <a v-else :href="release.candidate.download_url" rel="noreferrer" target="_blank">
          {{ t('pageUi.downloadUpdate') }} · {{ release.candidate.version }} ({{ (release.candidate.size / 1048576).toFixed(1) }} MiB)
        </a>
        <span v-if="!release.candidate.image">SHA-256 · {{ release.candidate.sha256 }}</span>
        <details v-if="release.candidate.release_notes">
          <summary>{{ t('pageUi.releaseNotes') }}</summary>
          <div class="release-notes">{{ release.candidate.release_notes }}</div>
        </details>
      </template>
    </div>
    <div v-else-if="!loading && status?.mode === 'standalone'" class="error-note">{{ t('pageUi.updateFailed') }}</div>
    <div v-if="status" class="scope-note deployment-note" role="status">
      <strong>{{ t(`adminUpdateUi.modes.${status.mode}`) }}</strong>
      <template v-if="'task' in status">
        <span>{{ t(`adminUpdateUi.phase.${status.task.phase}`) }}</span>
        <span>{{ t('adminUpdateUi.size', { patch: (status.task.bytes / 1024).toFixed(1), full: (status.task.size / 1048576).toFixed(1) }) }}</span>
        <button v-if="status.task.phase === 'ready'" class="btn-primary" :disabled="loading || failed" @click="start">{{ t('adminUpdateUi.apply') }}</button>
      </template>
      <span v-else>{{ t(`adminUpdateUi.reasons.${status.reason_code}`) }}</span>
    </div>
    <div v-if="failed" class="error-note" role="alert">{{ t('adminUpdateUi.updateUnavailable') }}</div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import Icon from '@/components/common/icons/Icon.vue'
import PageLoadingState from '@/components/common/feedback/PageLoadingState.vue'
import { useAdminUpdates } from './useAdminUpdates'

const { t } = useI18n()
const { status, release, failed, loading, loadStatus, start } = useAdminUpdates()
</script>

<style scoped>
.updates-page > .page-header { margin-bottom: calc(var(--admin-page-header-gap) - var(--admin-page-panel-gap)); }
.updates-page { display: flex; flex-direction: column; gap: var(--admin-page-panel-gap); padding: var(--admin-page-top) var(--admin-page-inset) var(--admin-page-bottom); color: var(--content-primary); }
.icon-refresh { display: grid; width: 32px; height: 32px; flex: 0 0 32px; place-items: center; border: 1px solid var(--border-subtle); border-radius: var(--radius-xs); background: var(--surface-glass); color: var(--content-secondary); cursor: pointer; }
.icon-refresh:disabled { opacity: .5; cursor: default; }
.scope-note, .error-note { padding: 11px 14px; border: 1px solid var(--panel-glass-border); border-radius: var(--radius-sm); background: var(--panel-glass-bg); color: var(--content-secondary); font-size: 12px; line-height: 1.55; }
.deployment-note { overflow-wrap: anywhere; display: flex; flex-direction: column; gap: var(--space-xs); }
.release-notes { white-space: pre-wrap; }
.deployment-note strong { color: var(--content-primary); }
.error-note { display: flex; flex-direction: column; gap: var(--space-xs); border-color: color-mix(in srgb, var(--status-danger) 32%, transparent); background: color-mix(in srgb, var(--status-danger) 8%, var(--panel-glass-bg)); color: var(--status-danger); }
@media (max-width: 720px) { .updates-page { padding: calc(var(--space-lg) + var(--space-xs)) var(--space-lg); } }
</style>
