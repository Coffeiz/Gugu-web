<template>
  <div class="feedback-page">
    <div class="page-header">
      <div class="page-title-block">
        <h2 class="page-title">{{ t('adminFeedback.title') }}</h2>
        <p class="page-desc">{{ t('adminFeedback.description') }}</p>
      </div>
      <RefreshButton :loading="refreshing" @click="load" :title="t('adminFeedback.refresh')" />
    </div>

    <SegmentedTabs
      :model-value="filter"
      :tabs="categoryTabs"
      :aria-label="t('adminFeedback.category')"
      class="feedback-tabs"
      @update:model-value="changeFilter"
    />

    <div class="feedback-list">
      <div v-if="loading && !items.length" class="empty-hint">{{ t('adminFeedback.loading') }}</div>
      <div v-else-if="!items.length" class="empty-hint">{{ t('adminFeedback.empty') }}</div>
      <div v-for="item in items" :key="item.id" class="feedback-item">
        <div class="item-meta">
          <span class="cat-badge" :class="item.category">{{ categoryLabel(item.category) }}</span>
          <span class="item-user">{{ item.username }}</span>
          <span class="item-time">{{ fmtLocalDateTime(item.createdAt) }}</span>
        </div>
        <div class="item-content">{{ item.content }}</div>
      </div>
    </div>

    <div v-if="total > pageSize" class="pagination">
      <button class="page-btn" :disabled="page === 1" @click="page--; load()">{{ t('adminFeedback.previous') }}</button>
      <span class="page-info">{{ page }} / {{ Math.ceil(total / pageSize) }}</span>
      <button class="page-btn" :disabled="page >= Math.ceil(total / pageSize)" @click="page++; load()">{{ t('adminFeedback.next') }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import SegmentedTabs from '@/components/common/controls/SegmentedTabs.vue'
import { fmtLocalDateTime } from '@/utils/dateAttribution'
import RefreshButton from '@/components/common/controls/RefreshButton.vue'
import { isUnauthorizedResponse } from '@/services/authSession'
const { t } = useI18n()

const categoryTabs = computed(() => [
  { key: '', label: t('adminFeedback.all') },
  { key: 'bug', label: 'Bug' },
  { key: 'suggestion', label: t('adminFeedback.suggestion') },
  { key: 'other', label: t('adminFeedback.other') },
])

const items    = ref<any[]>([])
const total    = ref(0)
const page     = ref(1)
const pageSize = 30
const filter   = ref('')
const loading  = ref(false)
const refreshing = ref(false)

function changeFilter(value: string) {
  filter.value = value
  page.value = 1
  load()
}

function categoryLabel(cat: string) {
  return { bug: 'Bug', suggestion: t('adminFeedback.suggestion'), other: t('adminFeedback.other') }[cat] ?? cat
}

async function load() {
  loading.value = true
  refreshing.value = true
  setTimeout(() => { refreshing.value = false }, 550)
  try {
    const params = new URLSearchParams({ page: String(page.value), page_size: String(pageSize) })
    if (filter.value) params.set('category', filter.value)
    const res = await fetch(`/api/v1/admin/feedback?${params}`, {
      credentials: 'include',
    })
    if (isUnauthorizedResponse(res, 'admin')) return
    const data = await res.json()
    items.value = data.items ?? []
    total.value = data.total ?? 0
  } catch {
    items.value = []
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.feedback-page {
  min-height: 100%;
  padding: calc(var(--space-xl) + var(--space-sm)) calc(var(--space-xl) + var(--space-md));
  display: flex;
  flex-direction: column;
  gap: 0;
}

/* ── 页头 ── */
.page-header {
  display: flex; align-items: flex-start; justify-content: space-between;
  margin-bottom: calc(var(--space-lg) + var(--space-xs));
}
.page-title { font-size: 22px; font-weight: 700; color: rgba(255,255,255,0.92); line-height: 1; }
.page-desc  { font-size: 12px; color: rgba(255,255,255,0.35); margin-top: 6px; }

/* 刷新按钮 .icon-btn 用 Admin 全局样式（AdminApp.vue） */

/* ── 分类过滤 ── */
.feedback-tabs { margin-bottom: var(--space-lg); }

/* ── 反馈列表 ── */
.feedback-list { display: flex; flex-direction: column; gap: 10px; flex: 1; }
.empty-hint {
  color: rgba(255,255,255,0.25); font-size: 13px;
  padding: 48px 0; text-align: center;
}

.feedback-item {
  background: rgba(255,255,255,0.05);
  backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px);
  border: 1px solid rgba(255,255,255,0.09); border-radius: 12px;
  padding: 14px 18px;
  box-shadow: 0 2px 12px rgba(0,0,0,0.18), inset 0 1px 0 rgba(255,255,255,0.05);
  transition: border-color 0.15s;
}
.feedback-item:hover { border-color: rgba(255,255,255,0.14); }

.item-meta {
  display: flex; align-items: center; gap: 10px;
  margin-bottom: 9px;
}
.cat-badge {
  font-size: 11px; padding: 2px 9px; border-radius: 6px;
  font-weight: 600; white-space: nowrap;
}
.cat-badge.bug        { background: rgba(224,120,120,0.15); color: #e07878; border: 1px solid rgba(224,120,120,0.2); }
.cat-badge.suggestion { background: rgba(245,193,79,0.12);  color: #f5c14f; border: 1px solid rgba(245,193,79,0.2); }
.cat-badge.other      { background: color-mix(in srgb, var(--action-primary) 15%, transparent); color: color-mix(in srgb, var(--action-primary-hover) 90%, transparent); border: 1px solid color-mix(in srgb, var(--action-primary) 25%, transparent); }

.item-user {
  font-size: 12px; font-weight: 600;
  color: rgba(255,255,255,0.65);
}
.item-time {
  font-size: 11px; color: rgba(255,255,255,0.25);
  margin-left: auto;
}
.item-content {
  font-size: 13px; color: rgba(255,255,255,0.72);
  line-height: 1.65; white-space: pre-wrap;
}

/* ── 分页 ── */
.pagination {
  display: flex; align-items: center; gap: var(--space-md);
  justify-content: center; margin-top: calc(var(--space-lg) + var(--space-xs));
}
.page-btn {
  font-size: 12px; font-weight: 500; padding: 6px var(--space-lg); border-radius: 8px;
  border: 1px solid rgba(255,255,255,0.1); background: rgba(255,255,255,0.06);
  color: rgba(255,255,255,0.45); cursor: pointer; transition: all 0.15s;
  font-family: var(--font-sans, sans-serif);
}
.page-btn:hover:not(:disabled) { background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.7); }
.page-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.page-info { font-size: 12px; color: rgba(255,255,255,0.3); min-width: 60px; text-align: center; }
</style>
