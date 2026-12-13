<template>
  <section class="ics-import" aria-label="导入 ICS 文件">
    <h3>导入 ICS 文件</h3>
    <p>导入后可编辑。重复日程展开至该系列开始后的 366 天。</p>
    <ActionButton class="ics-import-action" type="button" variant="secondary" :disabled="busy" @click="picker?.click()">
      <Icon name="action.upload" :size="16" />
      选择 .ics 文件
    </ActionButton>
    <input ref="picker" type="file" accept=".ics,text/calendar" hidden @change="selectFile" />
    <p v-if="busy" role="status">正在处理 ICS 文件…</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="result" role="status">已导入 {{ result.imported }} 条，跳过 {{ result.skipped }} 条重复活动。</p>
    <template v-else-if="summary">
      <p v-if="summary.count">预览 {{ summary.count }} 条活动 · {{ summary.from }} 至 {{ summary.to }}</p>
      <p v-else>文件中没有可导入的活动。</p>
      <ActionButton v-if="summary.count" class="ics-import-action" type="button" :disabled="busy" @click="confirmImport">确认导入</ActionButton>
    </template>
  </section>
</template>

<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { calendarSignal } from '@/services/cache'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import Icon from '@/components/common/icons/Icon.vue'
import type { CalendarImportRequest, CalendarImportResult } from '@/api/calendar'

const props = defineProps<{ importIcs: (input: CalendarImportRequest) => Promise<CalendarImportResult> }>()
const picker = ref<HTMLInputElement | null>(null)
const pending = shallowRef<CalendarImportRequest | null>(null)
const summary = shallowRef<CalendarImportResult | null>(null)
const result = shallowRef<CalendarImportResult | null>(null)
const error = ref('')
const busy = ref(false)

async function selectFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  pending.value = null
  summary.value = null
  result.value = null
  error.value = ''
  if (!file.name.toLowerCase().endsWith('.ics') || file.size > 100 * 1024) {
    error.value = '请选择不超过 100 KB 的 .ics 文件。'
    return
  }
  busy.value = true
  try {
    const request = { source: await file.text(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, preview: true }
    if (new TextEncoder().encode(JSON.stringify(request)).byteLength > 120 * 1024) {
      error.value = 'ICS 文件内容过大，请拆分后重新导入。'
      return
    }
    summary.value = await props.importIcs(request)
    pending.value = request
  } catch {
    error.value = '无法预览 ICS 文件，请检查格式。每次最多导入 500 条活动。'
  } finally {
    busy.value = false
  }
}

async function confirmImport() {
  if (!pending.value || !summary.value?.count || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const imported = await props.importIcs({ ...pending.value, preview: false })
    result.value = imported
    pending.value = null
    calendarSignal.value++
  } catch {
    error.value = '导入未能确认。可以重新尝试，已导入的活动会自动跳过。'
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.ics-import {
  display: grid;
  gap: var(--space-sm);
  margin-top: var(--space-md);
  padding-top: var(--space-md);
  border-top: 1px solid var(--content-divider);
}
.ics-import h3, .ics-import p {
  margin: 0;
  font-size: var(--font-size-xs);
}
.ics-import .ics-import-action {
  width: 100%;
  min-height: 40px;
}
.ics-import p { color: var(--text-secondary); }
.ics-import [role='alert'] { color: var(--status-danger); }
</style>
