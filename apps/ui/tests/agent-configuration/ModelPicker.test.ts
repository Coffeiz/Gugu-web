// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import ModelPicker from '@/components/common/models/ModelPicker.vue'

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

let app: ReturnType<typeof createApp>
let host: HTMLDivElement

afterEach(() => { app?.unmount(); host?.remove() })

it('模型列表和错误使用同一个浮层，和输入行保持对齐', async () => {
  host = document.createElement('div')
  document.body.append(host)
  const open = ref(false)
  const error = ref('请先填写 API Key')
  const select = vi.fn()
  app = createApp({
    render: () => h(ModelPicker, {
      open: open.value,
      error: error.value,
      models: ['MiniMax-M3'],
      onSelect: select,
      onClose: () => { open.value = false },
    }),
  })
  app.mount(host)
  const row = host.querySelector<HTMLElement>('.model-picker-row')!
  row.getBoundingClientRect = () => new DOMRect(40, 100, 260, 34)
  open.value = true
  await nextTick()
  await nextTick()

  const list = document.querySelector<HTMLElement>('[role="listbox"]')!
  const popup = list.parentElement!
  await vi.waitFor(() => {
    expect(popup.style.left).toBe('40px')
    expect(popup.style.top).toBe('139px')
    expect(popup.style.width).toBe('260px')
  })
  expect(host.querySelector('input')?.getAttribute('aria-controls')).toBe(list.id)
  expect(list.textContent).toContain('请先填写 API Key')

  error.value = ''
  await nextTick()
  const option = list.querySelector<HTMLElement>('[role="option"]')!
  option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  option.click()
  expect(select).toHaveBeenCalledWith('MiniMax-M3')
  expect(open.value).toBe(true)

  document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  expect(open.value).toBe(false)
})
