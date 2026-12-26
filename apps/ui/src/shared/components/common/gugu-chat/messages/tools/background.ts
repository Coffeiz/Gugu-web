import { computed, inject, onScopeDispose, provide, ref, watch, type InjectionKey, type Ref } from 'vue'
import { agentApi } from '@/services/api'
import type { ChatMessage } from '../../chatTypes'

type Request = (id: number, query: Record<string, unknown>) => Promise<unknown>
export const backgroundRequest: InjectionKey<Request> = Symbol('backgroundRequest')
export interface Task {
  run_id: string
  task_id: string
  tool_call_id: string
  description: string
  status: string
  elapsed_ms: number
  progress: number | null
  sampling_limited: boolean
  truncated: boolean
  exit_code: number | null
}
export const active = (task: Task) => ['queued', 'running'].includes(task.status)
export const duration = (ms: number) =>
  [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map((n) => String(n).padStart(2, '0')).join(':')
export const shellTasks: InjectionKey<{
  elapsed: (task: Task) => number
  items: Ref<Task[]>
  request: Request
  refresh: () => Promise<void>
}> = Symbol('shellTasks')

export async function readShellOutput(request: Request, sessionId: number, task: Task, disposed: () => boolean) {
  const live = active(task)
  const pages: string[] = []
  let offset = 0
  let truncated = task.truncated
  // 右上角只读最新一页。历史结果拼好后一次渲染，避免分页导致消息高度反复变化。
  while (!disposed()) {
    const result = await request(sessionId, {
      action: 'logs', task_id: task.task_id, tail_chars: live ? 20000 : 256 * 1024,
      ...(live ? {} : { offset }),
    })
    if (disposed()) return
    if (!result || typeof result !== 'object' || !('content' in result) || typeof result.content !== 'string')
      throw new Error()
    pages.push(result.content)
    if (live && 'offset' in result && Number(result.offset) > 0) truncated = true
    if (live || !('has_more' in result && result.has_more)) break
    if (!('next_offset' in result) || typeof result.next_offset !== 'number'
      || !Number.isSafeInteger(result.next_offset) || result.next_offset <= offset) throw new Error()
    offset = result.next_offset
  }
  return { truncated, content: pages.join('') }
}

export function provideShellTasks(props: {
  sessionId: number | null
  messages: readonly ChatMessage[]
  previewOnly?: boolean
  streaming: boolean
  pinAccountKey?: unknown
}) {
  const request = inject(backgroundRequest, agentApi.backgroundTask)
  const items = ref<Task[]>([])
  let timer: ReturnType<typeof setTimeout> | undefined
  let epoch = 0
  let failures = 0
  const live = computed(() => items.value.some(active))
  const tick = ref(0)
  let received = 0
  const elapsed = (task: Task) => task.elapsed_ms + (task.status === 'running' ? Math.max(0, tick.value - received) : 0)
  watch(live, (running, _, cleanup) => {
    if (!running) return
    const interval = setInterval(() => (tick.value = performance.now()), 1000)
    cleanup(() => clearInterval(interval))
  })
  async function refresh() {
    clearTimeout(timer)
    const revision = ++epoch
    const id = props.sessionId
    if (!id || props.previewOnly) return
    try {
      const rows = new Map<string, Task>()
      // 活跃任务排在首页。已缓存的终态不可逆，轮询时不重复下载整段历史。
      const previous = items.value
      let offset = 0
      do {
        const response = await request(id, { action: 'list', offset })
        if (
          revision !== epoch ||
          !response ||
          typeof response !== 'object' ||
          !('items' in response) ||
          !Array.isArray(response.items)
        )
          return
        for (const row of response.items) rows.set(row.task_id, row)
        if (!('has_more' in response && response.has_more && response.items.length)) break
        if (previous.length && previous.every((row) => !active(row) || rows.has(row.task_id))) {
          for (const row of previous) if (!rows.has(row.task_id)) rows.set(row.task_id, row)
          break
        }
        offset += response.items.length
      } while (true)
      received = tick.value = performance.now()
      items.value = [...rows.values()]
      failures = 0
    } catch (error) {
      if (revision === epoch) failures++
      throw error
    } finally {
      if (revision === epoch && (failures || live.value || props.streaming)) {
        const retry = 1000 * 2 ** Math.min(failures - 1, 5)
        timer = setTimeout(update, failures ? retry : live.value ? 1500 : 5000)
      }
    }
  }
  function update() {
    void refresh().catch(() => {})
  }
  watch(
    () => [props.sessionId, props.pinAccountKey, props.previewOnly],
    () => {
      failures = 0
      items.value = []
      update()
    },
    { immediate: true },
  )
  watch([() => props.streaming, () => props.messages.at(-1)?.toolStatus], update)
  onScopeDispose(() => {
    epoch++
    clearTimeout(timer)
  })
  provide(shellTasks, { elapsed, items, request, refresh })
}
