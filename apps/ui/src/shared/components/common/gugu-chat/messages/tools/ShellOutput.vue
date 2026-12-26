<template>
  <pre ref="output" class="scroll-surface">{{ text }}</pre>
</template>
<script setup lang="ts">
import { inject, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { active, readShellOutput, shellTasks, type Task } from './background'
const props = defineProps<{ sessionId: number; task: Task }>()
const { request } = inject(shellTasks)!
const { t } = useI18n()
const text = ref('')
const output = ref<HTMLElement>()
watch(
  [() => props.sessionId, () => props.task.task_id, () => props.task.status],
  (_, __, cleanup) => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    text.value = ''
    cleanup(() => {
      disposed = true
      clearTimeout(timer)
    })
    async function load() {
      try {
        const live = active(props.task)
        const result = await readShellOutput(request, props.sessionId, props.task, () => disposed)
        if (!result || disposed) return
        const el = output.value
        const follow = live && el && el.scrollHeight - el.scrollTop - el.clientHeight < 12
        text.value = (result.truncated ? t('bg.truncated') + '\n' : '') + result.content
        await nextTick()
        if (!disposed && el && follow) el.scrollTop = el.scrollHeight
      } catch {
        if (!disposed) text.value = t('bg.error')
      }
      if (!disposed && active(props.task)) timer = setTimeout(load, 2000)
    }
    void load()
  },
  { immediate: true },
)
</script>
