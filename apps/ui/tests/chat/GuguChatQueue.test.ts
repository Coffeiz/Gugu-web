// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { i18n } from '@/i18n'
import GuguChatQueue from '@/components/common/gugu-chat/queue/GuguChatQueue.vue'
import type { QueuedMessage } from '@/components/common/gugu-chat/queue/useChatQueue'

it('从第二条的把手拖到第一条旁的空白处时，以整条气泡为预览并完成排序', async () => {
  const items = ref<QueuedMessage[]>([1, 2].map(key => ({
    key, text: String(key), attachments: [], references: [], viewGeneration: 1,
    queueId: 'session-1', queue_id: 'session-1', sessionId: 1,
  })))
  let finishSave!: () => void
  const pendingSave = new Promise<void>(resolve => { finishSave = resolve })
  const move = vi.fn(async (_queueId: string, change: unknown) => {
    structuredClone(change) // Electron 的 IPC 要求排序参数是普通数据。
    await pendingSave
    items.value = [items.value[1]!, items.value[0]!]
    return true
  })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({
    render: () => h(GuguChatQueue, {
      pendingQueue: items.value, sessionId: 1, messages: [], editing: false,
      editable: true, expanded: false, streaming: true, onChangeQueued: move,
      onOpenFile: () => {},
    }),
  }).use(i18n)
  app.mount(host)
  try {
    const list = host.querySelector<HTMLElement>('[role=list]')!
    const rows = [...list.querySelectorAll<HTMLElement>('[role=listitem]')]
    rows.forEach((row, index) => {
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, index * 40, 130, 32))
    })
    const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: '', dropEffect: '' }
    function drag(target: Element, type: string, clientX: number, clientY: number) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY })
      Object.defineProperty(event, 'dataTransfer', { value: dataTransfer })
      target.dispatchEvent(event)
      return event
    }

    drag(rows[1]!.querySelector('.chat-pending-grip')!, 'dragstart', 110, 48)
    expect(dataTransfer.setDragImage).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 0, 0)
    const preview = document.querySelector<HTMLElement>('.chat-pending-drag-preview')
    expect(preview?.querySelector('.chat-pending-text')?.textContent).toBe('2')
    expect(preview?.style.left).toBe('100px')
    expect(preview?.style.top).toBe('40px')
    expect(drag(list, 'dragover', 80, 16).defaultPrevented).toBe(true)
    expect(preview?.style.top).toBe('8px')
    await nextTick()
    expect(list.querySelector('.chat-pending-text')?.textContent).toBe('2')
    expect(list.querySelector('.is-queue-dragging .chat-pending-text')?.textContent).toBe('2')
    drag(list, 'drop', 80, 16)
    expect(document.querySelector('.chat-pending-drag-preview')).toBeNull()
    drag(rows[1]!.querySelector('.chat-pending-grip')!, 'dragend', 80, 16)
    await nextTick()
    expect(items.value.map(item => item.key)).toEqual([1, 2])
    expect([...list.querySelectorAll('.chat-pending-text')].map(row => row.textContent)).toEqual(['2', '1'])
    expect(list.querySelector('.is-queue-dragging')).toBeNull()
    expect(list.classList.contains('is-reordering')).toBe(false)
    finishSave()
    expect(move).toHaveBeenCalledWith('session-1', { kind: 'move', key: 2, target: 1, expectedOrder: [1, 2] })
    await vi.waitFor(() => expect([...list.querySelectorAll('.chat-pending-text')].map(row => row.textContent)).toEqual(['2', '1']))
  } finally {
    app.unmount()
    host.remove()
  }
})
